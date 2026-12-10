/*
 * Vencord, a Discord client mod
 * DeleteFast — nettoyage rapide : amis, demandes d'amis, messages privés, serveurs.
 * Un bouton dans la barre du haut (à gauche du bouton fakeProfileButton) ouvre un gestionnaire :
 * pour chaque élément tu choisis « Garder » ou « Supprimer », puis tu appliques en une fois.
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { definePluginSettings } from "@api/Settings";
import { getIntlMessage } from "@utils/discord";
import definePlugin, { OptionType } from "@utils/types";
import {
    ChannelStore,
    createRoot,
    GuildStore,
    Modal,
    openModal,
    React,
    RelationshipStore,
    RestAPI,
    showToast,
    TextInput,
    UserStore,
    useState,
} from "@webpack/common";

const HOST_ID = "vc-df-host";
const DOMAINE_ID = "domaine-toolbar-button"; // bouton Domaine (🌍) : on se place à sa gauche
const FPB_HOST_ID = "vc-fpb-host"; // bouton fakeProfileButton : on se place à sa gauche

// ───────────────────────── Réglages ─────────────────────────

const settings = definePluginSettings({
    delay: {
        type: OptionType.NUMBER,
        description: "Délai entre deux suppressions (ms). Plus c'est haut, moins tu risques une limite de débit Discord. (développé par X4trz)",
        default: 700,
    },
    confirm: {
        type: OptionType.BOOLEAN,
        description: "Demander une confirmation avant d'appliquer les suppressions",
        default: true,
    },
});

// ───────────────────────── Données ─────────────────────────

type Tab = "friends" | "requests" | "dms" | "guilds";

interface Item {
    id: string;
    name: string;
    sub?: string;
    icon?: string;
    locked?: string; // raison pour laquelle on ne peut pas le supprimer
}

const TABS: { id: Tab; label: string; hint: string; }[] = [
    { id: "friends", label: "Amis", hint: "Les amis marqués « Supprimer » seront retirés de ta liste d'amis." },
    { id: "requests", label: "Demandes", hint: "Demandes reçues : refusées. Demandes envoyées : annulées." },
    { id: "dms", label: "Messages", hint: "Messages privés : la conversation est fermée (les groupes sont quittés). L'historique n'est pas effacé." },
    { id: "guilds", label: "Serveurs", hint: "Les serveurs marqués « Supprimer » seront quittés (impossible si tu en es le propriétaire)." },
];

const keyOf = (tab: Tab, id: string) => `${tab}:${id}`;
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

function displayName(u: any, fallback: string): string {
    return u?.globalName || u?.username || fallback;
}

function avatarOf(u: any): string | undefined {
    try { return u?.getAvatarURL?.(void 0, 40, false); } catch { return undefined; }
}

function byName(a: Item, b: Item) {
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

function collect(tab: Tab): Item[] {
    try {
        const me = UserStore.getCurrentUser()?.id;
        const rs: any = RelationshipStore;

        if (tab === "friends") {
            const ids: string[] = rs.getFriendIDs?.() ?? [];
            return ids.map(id => {
                const u: any = UserStore.getUser(id);
                return { id, name: displayName(u, id), sub: u?.username ? `@${u.username}` : undefined, icon: avatarOf(u) };
            }).sort(byName);
        }

        if (tab === "requests") {
            const rels = rs.getRelationships?.() ?? {};
            const entries: [string, number][] = rels instanceof Map ? [...rels.entries()] : Object.entries(rels) as any;
            const out: Item[] = [];
            for (const [id, type] of entries) {
                if (type !== 3 && type !== 4) continue;
                const u: any = UserStore.getUser(id);
                out.push({
                    id,
                    name: displayName(u, id),
                    sub: type === 3 ? "Demande reçue (sera refusée)" : "Demande envoyée (sera annulée)",
                    icon: avatarOf(u),
                });
            }
            return out.sort(byName);
        }

        if (tab === "dms") {
            const chans: any[] = (ChannelStore as any).getSortedPrivateChannels?.() ?? [];
            const out: Item[] = [];
            for (const ch of chans) {
                if (ch.type === 1) {
                    const uid = ch.recipients?.[0];
                    const u: any = uid ? UserStore.getUser(uid) : null;
                    out.push({ id: ch.id, name: displayName(u, uid ?? ch.id), sub: "Message privé", icon: avatarOf(u) });
                } else if (ch.type === 3) {
                    const members: string[] = (ch.recipients ?? []).map((uid: string) => displayName(UserStore.getUser(uid), uid));
                    out.push({
                        id: ch.id,
                        name: ch.name || members.join(", ") || "Groupe",
                        sub: `Groupe · ${members.length + 1} membres (sera quitté)`,
                    });
                }
            }
            return out.sort(byName);
        }

        // guilds
        const guilds: any[] = Object.values((GuildStore as any).getGuilds?.() ?? {});
        return guilds.map(g => ({
            id: g.id,
            name: g.name ?? g.id,
            icon: (() => { try { return g.getIconURL?.(64, false) ?? undefined; } catch { return undefined; } })(),
            locked: g.ownerId && g.ownerId === me ? "Tu en es le propriétaire" : undefined,
            sub: g.ownerId && g.ownerId === me ? "Propriétaire — impossible de quitter" : undefined,
        })).sort(byName);
    } catch (e) {
        console.error("[DeleteFast] collect failed", e);
        return [];
    }
}

// ───────────────────────── Actions ─────────────────────────

async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
    for (let i = 0; ; i++) {
        try {
            return await fn();
        } catch (e: any) {
            const retryAfter = e?.status === 429 ? (e?.body?.retry_after ?? 2) : null;
            if (retryAfter == null || i >= tries) throw e;
            await sleep(Math.ceil(retryAfter * 1000) + 250);
        }
    }
}

async function deleteOne(tab: Tab, item: Item) {
    const args: any = {
        url:
            tab === "friends" || tab === "requests" ? `/users/@me/relationships/${item.id}` :
                tab === "dms" ? `/channels/${item.id}` :
                    `/users/@me/guilds/${item.id}`,
    };
    if (tab === "guilds") args.body = { lurking: false };
    await withRetry(() => RestAPI.del(args));
}

// ───────────────────────── Panneau ─────────────────────────

function Avatar({ src, name }: { src?: string; name: string; }) {
    if (src) return <img className="vc-df-avatar" src={src} alt="" />;
    return <div className="vc-df-avatar vc-df-avatar-fallback">{(Array.from(name)[0] ?? "?").toUpperCase()}</div>;
}

function Row({ item, del, onSet }: { item: Item; del: boolean; onSet(del: boolean): void; }) {
    return (
        <div className={"vc-df-row" + (del ? " vc-df-row-del" : "")}>
            <Avatar src={item.icon} name={item.name} />
            <div className="vc-df-row-text">
                <span className="vc-df-row-name" title={item.name}>{item.name}</span>
                {item.sub && <span className="vc-df-row-sub">{item.sub}</span>}
            </div>
            {item.locked ? (
                <span className="vc-df-locked">🔒</span>
            ) : (
                <div className="vc-df-seg" role="group">
                    <button className={"vc-df-seg-btn" + (!del ? " vc-df-keep-on" : "")} onClick={() => onSet(false)}>Garder</button>
                    <button className={"vc-df-seg-btn" + (del ? " vc-df-del-on" : "")} onClick={() => onSet(true)}>Supprimer</button>
                </div>
            )}
        </div>
    );
}

function DeleteFastPanel() {
    const [tab, setTab] = useState<Tab>("friends");
    const [search, setSearch] = useState("");
    const [marks, setMarks] = useState<Set<string>>(() => new Set());
    const [phase, setPhase] = useState<"idle" | "confirm" | "running">("idle");
    const [progress, setProgress] = useState({ done: 0, total: 0, failed: 0 });
    const [, refresh] = React.useReducer((x: number) => x + 1, 0);
    const abort = React.useRef(false);

    React.useEffect(() => () => { abort.current = true; }, []);

    const items = collect(tab);
    const q = search.trim().toLowerCase();
    const shown = q ? items.filter(i => `${i.name} ${i.sub ?? ""}`.toLowerCase().includes(q)) : items;

    const countFor = (t: Tab) => [...marks].filter(k => k.startsWith(t + ":")).length;
    const total = TABS.reduce((n, t) => n + countFor(t.id), 0);

    function setMark(t: Tab, id: string, del: boolean) {
        setMarks(prev => {
            const next = new Set(prev);
            if (del) next.add(keyOf(t, id)); else next.delete(keyOf(t, id));
            return next;
        });
        if (phase === "confirm") setPhase("idle");
    }

    function markAllShown(del: boolean) {
        setMarks(prev => {
            const next = new Set(prev);
            for (const i of shown) {
                if (i.locked) continue;
                if (del) next.add(keyOf(tab, i.id)); else next.delete(keyOf(tab, i.id));
            }
            return next;
        });
        if (phase === "confirm") setPhase("idle");
    }

    async function run() {
        const jobs: { tab: Tab; item: Item; }[] = [];
        for (const t of TABS)
            for (const item of collect(t.id))
                if (!item.locked && marks.has(keyOf(t.id, item.id))) jobs.push({ tab: t.id, item });

        if (!jobs.length) { setPhase("idle"); return; }

        abort.current = false;
        setPhase("running");
        setProgress({ done: 0, total: jobs.length, failed: 0 });

        const delay = Math.max(200, Number(settings.store.delay) || 700);
        const doneKeys: string[] = [];
        let failed = 0;

        for (let i = 0; i < jobs.length; i++) {
            if (abort.current) break;
            const { tab: t, item } = jobs[i];
            try {
                await deleteOne(t, item);
                doneKeys.push(keyOf(t, item.id));
            } catch (e) {
                failed++;
                console.error("[DeleteFast] échec", t, item.id, e);
            }
            setProgress({ done: i + 1, total: jobs.length, failed });
            if (i < jobs.length - 1) await sleep(delay);
        }

        setMarks(prev => {
            const next = new Set(prev);
            doneKeys.forEach(k => next.delete(k));
            return next;
        });
        setPhase("idle");
        refresh();
        setTimeout(refresh, 1200);

        showToast({
            text: failed
                ? `${doneKeys.length} supprimé(s), ${failed} échec(s)`
                : `${doneKeys.length} élément(s) supprimé(s)`,
            variant: failed ? "failure" : "success",
        } as any);
    }

    function onApply() {
        if (!total) return;
        if (settings.store.confirm) setPhase("confirm"); else run();
    }

    const hint = TABS.find(t => t.id === tab)!.hint;

    return (
        <div className="vc-df-panel">
            <div className="vc-df-tabs">
                {TABS.map(t => {
                    const c = countFor(t.id);
                    return (
                        <button
                            key={t.id}
                            className={"vc-df-tab" + (tab === t.id ? " vc-df-tab-on" : "")}
                            onClick={() => setTab(t.id)}
                            disabled={phase === "running"}
                        >
                            {t.label}{c > 0 && <span className="vc-df-badge">{c}</span>}
                        </button>
                    );
                })}
            </div>

            <p className="vc-df-hint">{hint}</p>

            <div className="vc-df-toolbar">
                <div className="vc-df-search">
                    <TextInput value={search} onChange={setSearch} placeholder={`Rechercher (${items.length})`} />
                </div>
                <button className="vc-df-btn" onClick={() => markAllShown(false)} disabled={phase === "running"}>Tout garder</button>
                <button className="vc-df-btn vc-df-btn-danger-soft" onClick={() => markAllShown(true)} disabled={phase === "running"}>Tout supprimer</button>
            </div>

            <div className="vc-df-list">
                {shown.length === 0 && <p className="vc-df-empty">Rien à afficher ici.</p>}
                {shown.map(item => (
                    <Row
                        key={item.id}
                        item={item}
                        del={marks.has(keyOf(tab, item.id))}
                        onSet={d => setMark(tab, item.id, d)}
                    />
                ))}
            </div>

            <div className="vc-df-footer">
                {phase === "idle" && (
                    <>
                        <span className="vc-df-summary">
                            {total
                                ? `À supprimer : ${TABS.map(t => [t.label, countFor(t.id)] as const).filter(([, c]) => c).map(([l, c]) => `${l} ${c}`).join(" · ")}`
                                : "Rien n'est marqué : tout est gardé."}
                        </span>
                        <button className="vc-df-btn vc-df-btn-danger" disabled={!total} onClick={onApply}>
                            Appliquer ({total})
                        </button>
                    </>
                )}
                {phase === "confirm" && (
                    <>
                        <span className="vc-df-summary vc-df-warn">
                            Irréversible : supprimer {total} élément(s) ?
                        </span>
                        <button className="vc-df-btn" onClick={() => setPhase("idle")}>Annuler</button>
                        <button className="vc-df-btn vc-df-btn-danger" onClick={run}>Oui, supprimer</button>
                    </>
                )}
                {phase === "running" && (
                    <>
                        <span className="vc-df-summary">
                            Suppression {progress.done}/{progress.total}
                            {progress.failed ? ` · ${progress.failed} échec(s)` : ""}…
                        </span>
                        <button className="vc-df-btn" onClick={() => { abort.current = true; }}>Arrêter</button>
                    </>
                )}
            </div>
        </div>
    );
}

function openPanel() {
    openModal((props: any) => (
        <Modal {...props} title="DeleteFast">
            <DeleteFastPanel />
        </Modal>
    ));
}

// ───────────────────────── Bouton dans la barre du haut ─────────────────────────

function DfButton() {
    return (
        <div
            className="vc-df-top"
            role="button"
            tabIndex={0}
            title="DeleteFast"
            aria-label="DeleteFast"
            onClick={openPanel}
        >
            <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 7h16" />
                <path d="M10 11v6M14 11v6" />
                <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
                <path d="M9 7V4h6v3" />
            </svg>
        </div>
    );
}

let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;
let observer: MutationObserver | null = null;
let raf = 0;

function findInbox(bar: Element): Element | null {
    let label = "";
    try {
        label = String(getIntlMessage("INBOX") ?? "").trim().toLowerCase();
    } catch { /* ignore */ }
    if (!label) return null;

    for (const el of Array.from(bar.querySelectorAll("[aria-label]"))) {
        if (el.getAttribute("aria-label")?.trim().toLowerCase() !== label) continue;
        let node: Element = el;
        while (node.parentElement && node.parentElement !== bar) node = node.parentElement;
        if (node.parentElement === bar) return node;
    }
    return null;
}

function place() {
    try {
        if (!host) return;
        const bar =
            document.querySelector('[data-fullscreen] > [class*="bar_"] [class*="trailing_"]') ??
            document.querySelector('[class*="titleBar"] [class*="trailing_"]');
        if (!bar) return;

        // Ordre : DeleteFast, Domaine, fakeProfileButton, boîte de réception
        const anchor =
            bar.querySelector(`:scope > #${DOMAINE_ID}`) ??
            bar.querySelector(`:scope > #${FPB_HOST_ID}`) ??
            findInbox(bar);
        if (anchor) {
            // On ne bouge que si on n'est pas déjà quelque part AVANT l'ancre : ainsi DmCalendar
            // (qui se place juste à notre droite) ne déclenche jamais de va-et-vient avec nous.
            const before = host.parentElement === bar &&
                !!(host.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING);
            if (!before) bar.insertBefore(host, anchor);
        } else if (host.parentElement !== bar) {
            bar.appendChild(host);
        }
    } catch (e) {
        console.error("[DeleteFast] place failed", e);
    }
}

function schedulePlace() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(place);
}

export default definePlugin({
    name: "DeleteFast",
    description: "Bouton dans la barre du haut : liste tes amis, demandes d'amis, messages privés et serveurs, choisis lesquels garder ou supprimer, puis applique en un clic.",
    authors: [{ name: "X4trz", id: 0n }],
    tags: ["Utility"],
    settings,

    start() {
        try {
            host = document.createElement("div");
            host.id = HOST_ID;
            host.className = "vc-df-host";

            root = createRoot(host);
            root.render(<DfButton />);

            place();
            observer = new MutationObserver(schedulePlace);
            observer.observe(document.body, { childList: true, subtree: true });
        } catch (e) {
            console.error("[DeleteFast] start failed", e);
        }
    },

    stop() {
        try {
            observer?.disconnect();
            cancelAnimationFrame(raf);
            root?.unmount();
            host?.remove();
        } catch { /* ignore */ }
        observer = null;
        root = null;
        host = null;
    },
});
