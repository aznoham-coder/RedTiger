import { ChatBarButton, ChatBarButtonFactory } from "@api/ChatButtons";
import { sendMessage } from "@utils/discord";
import { ModalCloseButton as VcModalCloseButton, ModalContent as VcModalContent, ModalHeader as VcModalHeader, ModalRoot as VcModalRoot, ModalSize, openModal } from "@utils/modal";
import definePlugin from "@utils/types";
import { ChannelStore, RestAPI, UserStore, useEffect, useRef, useState } from "@webpack/common";

// Composants legacy de @utils/modal : exportes par Vencord mais types `never`.
// Cast local uniquement pour le typage, le runtime est inchange.
const ModalRoot: any = VcModalRoot;
const ModalHeader: any = VcModalHeader;
const ModalContent: any = VcModalContent;
const ModalCloseButton: any = VcModalCloseButton;

const C = {
    bg: "#313338",
    panel: "#2b2d31",
    input: "#1e1f22",
    text: "#ffffff",
    muted: "#b5bac1",
    brand: "#5865f2",
    danger: "#f23f42",
    ok: "#23a55a",
    chip: "#4e5058"
};

// Types de messages supprimables (0 = normal, 19 = réponse, 20 = commande)
const DELETABLE = [0, 19, 20];

// Réglages demandés
const MANUAL_MAX = 100;
const MANUAL_BATCH = 7;
const MANUAL_INTERVAL = 3000;
const ALL_BATCH = 10;
const ALL_INTERVAL = 5000;
const SEND_MAX = 20;
const SEND_BATCH = 7;
const SEND_INTERVAL = 1000;

interface Job { cancelled: boolean; }
interface Progress {
    phase: "idle" | "delete" | "verify" | "send" | "done" | "cancelled" | "error";
    done: number;
    total: number;
    failed: number;
    text: string;
}

const IDLE: Progress = { phase: "idle", done: 0, total: 0, failed: 0, text: "" };
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

// Attend `ms` en vérifiant régulièrement l'annulation
async function wait(ms: number, job: Job) {
    const end = Date.now() + ms;
    while (!job.cancelled && Date.now() < end) await sleep(Math.min(250, end - Date.now()));
}

const CELL: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "center" };

// Logo = 5 mm x 5 mm (même taille pour tous les boutons)
function ShovelIcon({ width = "5mm", height = "5mm", className }: { width?: number | string; height?: number | string; className?: string; }) {
    return (
        <svg viewBox="0 0 24 24" width={width} height={height} className={className}>
            {/* manche + poignée */}
            <path fill="currentColor" d="M19.6 2.4a1.5 1.5 0 0 0-2.1 0l-.9.9-1 1 2.1 2.1 1-1 .9-.9a1.5 1.5 0 0 0 0-2.1Z" />
            <path fill="currentColor" d="m15.2 5.8 2.1 2.1-6.4 6.4-2.1-2.1 6.4-6.4Z" />
            {/* pelle */}
            <path fill="currentColor" d="M9.6 12.6 11.4 14.4 7.6 20.5a1.6 1.6 0 0 1-2.5.3l-.9-.9a1.6 1.6 0 0 1 .3-2.5l5.1-4.8Z" />
            {/* flocons */}
            <circle fill="currentColor" cx="19" cy="15" r="1.2" />
            <circle fill="currentColor" cx="15" cy="19.5" r="1" />
            <circle fill="currentColor" cx="20.5" cy="20" r="0.9" />
        </svg>
    );
}

// ---------- moteur de suppression ----------

async function searchOwn(channelId: string, scope: "channel" | "guild", offset: number, job: Job) {
    const me = UserStore.getCurrentUser().id;
    const guildId = ChannelStore.getChannel(channelId)?.guild_id;
    const url = guildId ? `/guilds/${guildId}/messages/search` : `/channels/${channelId}/messages/search`;
    const query: Record<string, any> = {
        author_id: me,
        sort_by: "timestamp",
        sort_order: "desc",
        offset
    };
    if (guildId) {
        query.include_nsfw = true;
        if (scope === "channel") query.channel_id = channelId;
    }

    for (let i = 0; i < 12; i++) {
        if (job.cancelled) throw new Error("cancelled");
        try {
            const res: any = await RestAPI.get({ url, query });
            if (res.status === 202) { // index pas prêt
                await wait((res.body?.retry_after ?? 2) * 1000, job);
                continue;
            }
            return res.body;
        } catch (e: any) {
            if (e?.status === 429) {
                await wait(((e.body?.retry_after ?? 2) * 1000) + 200, job);
                continue;
            }
            throw e;
        }
    }
    throw new Error("Recherche indisponible");
}

async function deleteOne(channelId: string, id: string, job: Job): Promise<boolean> {
    for (let i = 0; i < 4; i++) {
        if (job.cancelled) return false;
        try {
            await RestAPI.del({ url: `/channels/${channelId}/messages/${id}` });
            return true;
        } catch (e: any) {
            if (e?.status === 404) return true; // déjà supprimé
            if (e?.status === 429) {
                await wait(((e.body?.retry_after ?? 2) * 1000) + 200, job);
                continue;
            }
            return false;
        }
    }
    return false;
}

async function runDelete(opts: {
    channelId: string;
    scope: "channel" | "guild";
    limit: number; // Infinity = tout
    batch: number;
    interval: number;
    job: Job;
    onProgress: (p: Progress) => void;
}) {
    const { channelId, scope, limit, batch, interval, job, onProgress } = opts;
    const me = UserStore.getCurrentUser().id;
    const skipped = new Set<string>();
    let done = 0;
    let total = 0;
    let first = true;
    let verified = false;

    try {
        while (!job.cancelled && done < limit) {
            const body = await searchOwn(channelId, scope, skipped.size, job);
            if (first) {
                total = Math.min(body.total_results ?? 0, limit);
                first = false;
            }

            const hits: any[] = (body.messages as any[][])
                .map(g => g.find(m => m.hit))
                .filter(m => m && m.author?.id === me && DELETABLE.includes(m.type) && !skipped.has(m.id));

            if (!hits.length) {
                // Vérification finale : on attend et on revérifie une fois
                if (verified) break;
                verified = true;
                onProgress({ phase: "verify", done, total, failed: skipped.size, text: "Vérification finale…" });
                await wait(3000, job);
                continue;
            }
            verified = false;

            const slice = hits.slice(0, Math.min(batch, limit - done));
            const results = await Promise.all(slice.map(m => deleteOne(m.channel_id, m.id, job)));
            results.forEach((ok, i) => {
                if (ok) done++;
                else skipped.add(slice[i].id);
            });
            if (done > total) total = done;

            onProgress({
                phase: "delete",
                done,
                total,
                failed: skipped.size,
                text: `${done} / ${total} supprimés`
            });

            if (done < limit) await wait(interval, job);
        }

        if (job.cancelled) {
            onProgress({ phase: "cancelled", done, total, failed: skipped.size, text: `Arrêté : ${done} supprimés.` });
        } else {
            onProgress({
                phase: "done",
                done,
                total: Math.max(total, done),
                failed: skipped.size,
                text: skipped.size
                    ? `Terminé : ${done} supprimés, ${skipped.size} impossibles à supprimer.`
                    : `Terminé ✅ ${done} supprimés, plus rien de trouvé à la vérification.`
            });
        }
    } catch (e: any) {
        if (job.cancelled) {
            onProgress({ phase: "cancelled", done, total, failed: skipped.size, text: `Arrêté : ${done} supprimés.` });
        } else {
            onProgress({ phase: "error", done, total, failed: skipped.size, text: `Erreur : ${e?.message ?? e}` });
        }
    }
}

// Récupère tes N derniers messages du salon, du plus récent au plus ancien (historique en direct, pas la recherche)
async function collectLastOwn(channelId: string, n: number, job: Job): Promise<any[]> {
    const me = UserStore.getCurrentUser().id;
    const found: any[] = [];
    let before: string | undefined;

    for (let page = 0; page < 100 && found.length < n && !job.cancelled; page++) {
        let msgs: any[] | null = null;
        for (let i = 0; i < 5 && !msgs; i++) {
            try {
                const query: Record<string, any> = { limit: 100 };
                if (before) query.before = before;
                const res: any = await RestAPI.get({ url: `/channels/${channelId}/messages`, query });
                msgs = res.body;
            } catch (e: any) {
                if (e?.status === 429) await wait(((e.body?.retry_after ?? 2) * 1000) + 200, job);
                else throw e;
            }
        }
        if (!msgs || !msgs.length) break;

        for (const m of msgs) { // déjà trié du plus récent au plus ancien
            if (m.author?.id === me && DELETABLE.includes(m.type)) {
                found.push(m);
                if (found.length >= n) break;
            }
        }
        before = msgs[msgs.length - 1].id;
        if (msgs.length < 100) break;
    }
    return found;
}

async function runDeleteLast(opts: {
    channelId: string;
    count: number;
    batch: number;
    interval: number;
    job: Job;
    onProgress: (p: Progress) => void;
}) {
    const { channelId, count, batch, interval, job, onProgress } = opts;
    let done = 0;
    let failed = 0;
    let total = count;

    try {
        onProgress({ phase: "delete", done, total, failed, text: "Recherche de tes derniers messages…" });
        const targets = await collectLastOwn(channelId, count, job);
        total = targets.length;

        if (!total) {
            return onProgress({ phase: "done", done: 0, total: 0, failed: 0, text: "Aucun message de toi trouvé ici." });
        }

        for (let i = 0; i < targets.length && !job.cancelled; i += batch) {
            const slice = targets.slice(i, i + batch);
            const results = await Promise.all(slice.map(m => deleteOne(channelId, m.id, job)));
            results.forEach(ok => ok ? done++ : failed++);
            onProgress({ phase: "delete", done, total, failed, text: `${done} / ${total} supprimés` });
            if (i + batch < targets.length) await wait(interval, job);
        }

        onProgress({
            phase: job.cancelled ? "cancelled" : "done",
            done,
            total,
            failed,
            text: job.cancelled
                ? `Arrêté : ${done} supprimés.`
                : `Terminé ✅ ${done} de tes derniers messages supprimés${total < count ? ` (il n'y en avait que ${total})` : ""}.`
        });
    } catch (e: any) {
        if (job.cancelled) {
            onProgress({ phase: "cancelled", done, total, failed, text: `Arrêté : ${done} supprimés.` });
        } else {
            onProgress({ phase: "error", done, total, failed, text: `Erreur : ${e?.message ?? e}` });
        }
    }
}

async function runSend(channelId: string, content: string, count: number, job: Job, onProgress: (p: Progress) => void) {
    let done = 0;
    try {
        while (!job.cancelled && done < count) {
            const n = Math.min(SEND_BATCH, count - done);
            await Promise.all(Array.from({ length: n }, () => sendMessage(channelId, { content })));
            done += n;
            onProgress({ phase: "send", done, total: count, failed: 0, text: `${done} / ${count} envoyés` });
            if (done < count) await wait(SEND_INTERVAL, job);
        }
        onProgress({
            phase: job.cancelled ? "cancelled" : "done",
            done,
            total: count,
            failed: 0,
            text: job.cancelled ? `Arrêté : ${done} envoyés.` : `Terminé ✅ ${done} envoyés.`
        });
    } catch (e: any) {
        onProgress({ phase: "error", done, total: count, failed: 0, text: `Erreur : ${e?.message ?? e}` });
    }
}

// ---------- styles ----------

const field: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    padding: "10px 12px",
    borderRadius: 6,
    border: `1px solid ${C.chip}`,
    outline: "none",
    background: C.input,
    color: C.text,
    caretColor: C.text,
    colorScheme: "dark",
    fontFamily: "inherit",
    fontSize: 15
};

const btn: React.CSSProperties = {
    padding: "10px 16px",
    borderRadius: 6,
    border: "none",
    cursor: "pointer",
    background: C.chip,
    color: C.text,
    fontSize: 14,
    fontWeight: 600
};

const label: React.CSSProperties = {
    color: C.text,
    fontSize: 12,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: 0.4
};

// ---------- UI ----------

function ProgressBar({ p }: { p: Progress; }) {
    if (p.phase === "idle") return null;
    const pct = p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : p.phase === "done" ? 100 : 0;
    const color = p.phase === "error" ? C.danger : p.phase === "done" ? C.ok : C.brand;
    return (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ height: 12, borderRadius: 6, background: C.input, overflow: "hidden" }}>
                <div style={{ width: `${pct}%`, height: "100%", background: color, transition: "width .4s" }} />
            </div>
            <div style={{ color: C.muted, fontSize: 13 }}>
                {pct}% — {p.text}
            </div>
        </div>
    );
}

function ShovelModal({ modalProps, channelId }: { modalProps: any; channelId: string; }) {
    const channel = ChannelStore.getChannel(channelId);
    const inGuild = !!channel?.guild_id;

    const [tab, setTab] = useState<"delete" | "send">("delete");
    const [mode, setMode] = useState<"manual" | "all">("manual");
    const [count, setCount] = useState(10);
    const [scope, setScope] = useState<"channel" | "guild">("channel");
    const [confirm, setConfirm] = useState(false);

    const [text, setText] = useState("");
    const [times, setTimes] = useState(5);

    const [progress, setProgress] = useState<Progress>(IDLE);
    const [running, setRunning] = useState(false);
    const job = useRef<Job>({ cancelled: false });

    // fermer la fenêtre = arrêter l'opération en cours
    useEffect(() => () => { job.current.cancelled = true; }, []);

    const channelName = channel?.name ? `#${channel.name}` : "cette conversation";

    async function start(fn: (j: Job) => Promise<void>) {
        job.current = { cancelled: false };
        setRunning(true);
        await fn(job.current);
        setRunning(false);
    }

    const startDelete = () => {
        if (mode === "all" && !confirm) return setProgress({ ...IDLE, phase: "error", text: "Coche la case de confirmation." });
        const n = Math.max(1, Math.min(MANUAL_MAX, Math.floor(count) || 1));
        if (mode === "manual") {
            // les N derniers messages que tu as envoyés dans ce salon
            return start(j => runDeleteLast({
                channelId,
                count: n,
                batch: MANUAL_BATCH,
                interval: MANUAL_INTERVAL,
                job: j,
                onProgress: setProgress
            }));
        }
        start(j => runDelete({
            channelId,
            scope,
            limit: Infinity,
            batch: ALL_BATCH,
            interval: ALL_INTERVAL,
            job: j,
            onProgress: setProgress
        }));
    };

    const startSend = () => {
        if (!text.trim()) return setProgress({ ...IDLE, phase: "error", text: "Écris un message." });
        const n = Math.max(1, Math.min(SEND_MAX, Math.floor(times) || 1));
        start(j => runSend(channelId, text, n, j, setProgress));
    };

    const tabBtn = (id: "delete" | "send", txt: string) => (
        <button
            style={{ ...btn, flex: 1, background: tab === id ? C.brand : C.chip }}
            disabled={running}
            onClick={() => { setTab(id); setProgress(IDLE); }}
        >
            {txt}
        </button>
    );

    return (
        <ModalRoot {...modalProps} size={ModalSize.MEDIUM} style={{ background: C.bg }}>
            <ModalHeader>
                <div style={{ flex: 1, fontSize: 20, fontWeight: 700, color: C.text }}>❄️ Pelle à neige</div>
                <ModalCloseButton onClick={modalProps.onClose} />
            </ModalHeader>

            <ModalContent>
                <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "12px 0 20px", color: C.text }}>
                    <div style={{ display: "flex", gap: 8 }}>
                        {tabBtn("delete", "🧹 Supprimer mes messages")}
                        {tabBtn("send", "📨 Envoyer en rafale")}
                    </div>

                    {tab === "delete" && (
                        <>
                            <div style={{ color: C.muted, fontSize: 13 }}>
                                Seuls <b style={{ color: C.text }}>tes propres messages</b> sont supprimés.
                            </div>

                            <div style={{ display: "flex", gap: 8 }}>
                                <button
                                    style={{ ...btn, flex: 1, background: mode === "manual" ? C.brand : C.chip }}
                                    disabled={running}
                                    onClick={() => setMode("manual")}
                                >
                                    Choisir le nombre
                                </button>
                                <button
                                    style={{ ...btn, flex: 1, background: mode === "all" ? C.danger : C.chip }}
                                    disabled={running}
                                    onClick={() => setMode("all")}
                                >
                                    Tout supprimer
                                </button>
                            </div>

                            {mode === "manual" ? (
                                <>
                                    <div style={label}>Nombre de messages (max {MANUAL_MAX})</div>
                                    <input
                                        type="number"
                                        min={1}
                                        max={MANUAL_MAX}
                                        style={field}
                                        value={count}
                                        disabled={running}
                                        onChange={e => setCount(Math.min(MANUAL_MAX, Number(e.target.value)))}
                                    />
                                    <div style={{ color: C.muted, fontSize: 12 }}>
                                        Supprime tes {count || 0} <b style={{ color: C.text }}>derniers messages envoyés</b> dans {channelName} (du plus récent au plus ancien) — {MANUAL_BATCH} messages toutes les {MANUAL_INTERVAL / 1000} s.
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div style={label}>Zone à nettoyer</div>
                                    <select
                                        style={field}
                                        value={scope}
                                        disabled={running}
                                        onChange={e => setScope(e.target.value as any)}
                                    >
                                        <option value="channel">{inGuild ? `Ce salon (${channelName})` : "Toute cette conversation"}</option>
                                        {inGuild && <option value="guild">Tout le serveur</option>}
                                    </select>
                                    <div style={{ color: C.muted, fontSize: 12 }}>
                                        {ALL_BATCH} messages toutes les {ALL_INTERVAL / 1000} s, puis vérification finale.
                                    </div>
                                    <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
                                        <input type="checkbox" checked={confirm} disabled={running} onChange={e => setConfirm(e.target.checked)} />
                                        Je confirme, c'est définitif.
                                    </label>
                                </>
                            )}

                            <button
                                style={{ ...btn, background: mode === "all" ? C.danger : C.brand }}
                                onClick={running ? () => { job.current.cancelled = true; } : startDelete}
                            >
                                {running ? "⏹ Arrêter" : "Lancer la suppression"}
                            </button>
                        </>
                    )}

                    {tab === "send" && (
                        <>
                            <div style={label}>Message</div>
                            <textarea
                                style={{ ...field, minHeight: 80, resize: "vertical" }}
                                placeholder="Bonjour ça va ?"
                                value={text}
                                disabled={running}
                                onChange={e => setText(e.target.value)}
                            />
                            <div style={label}>Nombre d'envois (max {SEND_MAX})</div>
                            <input
                                type="number"
                                min={1}
                                max={SEND_MAX}
                                style={field}
                                value={times}
                                disabled={running}
                                onChange={e => setTimes(Math.min(SEND_MAX, Number(e.target.value)))}
                            />
                            <div style={{ color: C.muted, fontSize: 12 }}>
                                Envoi dans {channelName} — {SEND_BATCH} messages par seconde.
                            </div>
                            <button
                                style={{ ...btn, background: C.brand }}
                                onClick={running ? () => { job.current.cancelled = true; } : startSend}
                            >
                                {running ? "⏹ Arrêter" : "Envoyer"}
                            </button>
                        </>
                    )}

                    <ProgressBar p={progress} />

                    <div style={{ color: C.muted, fontSize: 12 }}>
                        ⚠ Garde Discord ouvert et cette fenêtre ouverte pendant l'opération.
                    </div>
                </div>
            </ModalContent>
        </ModalRoot>
    );
}

const ShovelButton: ChatBarButtonFactory = ({ channel, isMainChat }) => {
    if (!isMainChat) return null;

    return (
        <div style={{ ...CELL, order: -1 }}>
            <ChatBarButton
                tooltip="Pelle à neige (supprimer / rafale)"
                onClick={() => openModal(props => <ShovelModal modalProps={props} channelId={channel.id} />)}
            >
                <ShovelIcon />
            </ChatBarButton>
        </div>
    );
};

export default definePlugin({
    name: "SnowShovel",
    description: "Bouton pelle à neige : supprime tes messages (nombre choisi ou tout) et envoie un message en rafale (développé par i1l1i)",
    authors: [{ name: "i1l1i", id: 0n }],

    chatBarButton: {
        icon: ShovelIcon,
        render: ShovelButton
    }
});
