/*
 * Vencord, a Discord client mod
 * Créé et développé par i1l1i
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addChatBarButton, ChatBarButton, ChatBarButtonFactory, removeChatBarButton } from "@api/ChatButtons";
import { definePluginSettings } from "@api/Settings";
import { getUserSettingLazy } from "@api/UserSettings";
import {
    ModalCloseButton as VcModalCloseButton,
    ModalContent as VcModalContent,
    ModalFooter as VcModalFooter,
    ModalHeader as VcModalHeader,
    ModalRoot as VcModalRoot,
    ModalSize,
    openModal,
} from "@utils/modal";
import definePlugin, { OptionType } from "@utils/types";
import { Button } from "@components/Button";
import { EmojiStore, React, Select, TextInput, showToast as discordToast } from "@webpack/common";

// Composants legacy de @utils/modal : exportes par Vencord mais types `never`.
// Cast local uniquement pour le typage, le runtime est inchange.
const ModalRoot: any = VcModalRoot;
const ModalHeader: any = VcModalHeader;
const ModalContent: any = VcModalContent;
const ModalFooter: any = VcModalFooter;
const ModalCloseButton: any = VcModalCloseButton;
type ModalProps = { transitionState: number; onClose(): void; };

// Composants maison : Forms et Switch ont ete retires de @webpack/common dans les Vencord recents.
type StyleProps = { style?: React.CSSProperties; children?: React.ReactNode; };

function FormText({ style, children }: StyleProps) {
    return <div style={{ color: "var(--text-default, var(--text-normal))", fontSize: 14, lineHeight: "20px", ...style }}>{children}</div>;
}

function FormTitle({ style, children, tag = "h5" }: StyleProps & { tag?: string; }) {
    const Tag = tag as any;
    return <Tag style={{ color: "var(--header-primary)", fontWeight: 600, margin: 0, ...style }}>{children}</Tag>;
}

function FormDivider({ style }: StyleProps) {
    return <div style={{ height: 1, background: "var(--background-modifier-accent)", ...style }} />;
}

function Switch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void; }) {
    return (
        <div
            role="switch"
            aria-checked={checked}
            tabIndex={0}
            onClick={() => onChange(!checked)}
            onKeyDown={e => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); onChange(!checked); } }}
            style={{
                position: "relative", flex: "none", width: 36, height: 20, borderRadius: 10, cursor: "pointer",
                background: checked ? "var(--status-positive, #23a55a)" : "var(--background-modifier-accent, #4e5058)",
                transition: "background 0.15s",
            }}
        >
            <div style={{
                position: "absolute", top: 3, left: 3, width: 14, height: 14, borderRadius: "50%", background: "#fff",
                transform: checked ? "translateX(16px)" : "none", transition: "transform 0.15s",
            }} />
        </div>
    );
}

// ─── Accès aux réglages natifs de Discord (statut + statut personnalisé) ───────
// C'est la même API que Discord utilise en interne pour sa propre popup "Modifier
// le statut" — donc totalement compatible avec les emojis custom/animés du serveur.
const CustomStatusSetting = getUserSettingLazy<any>("status", "customStatus")!;
const OnlineStatusSetting = getUserSettingLazy<string>("status", "status")!;

// ─── Intervalles disponibles ────────────────────────────────────────────────────
const INTERVAL_OPTIONS = [
    { label: "3 secondes", value: "3s" },
    { label: "5 secondes", value: "5s" },
    { label: "10 secondes", value: "10s" },
    { label: "30 secondes", value: "30s" },
    { label: "1 minute", value: "1min" },
];
const INTERVAL_MS: Record<string, number> = {
    "3s": 3000,
    "5s": 5000,
    "10s": 10000,
    "30s": 30000,
    "1min": 60000,
};

const STATUS_TYPE_OPTIONS = [
    { label: "🟢 En ligne", value: "online" },
    { label: "🌙 Absent", value: "idle" },
    { label: "⛔ Ne pas déranger", value: "dnd" },
    { label: "⚪ Invisible", value: "invisible" },
];

type ToastKind = "default" | "success" | "critical";

function showToast(message: string, type: ToastKind = "success") {
    discordToast({ text: message, variant: type, duration: 4000 });
}

// ─── Settings (stockage persistant — configuration via la popup uniquement) ─────
const settings = definePluginSettings({
    interval: { type: OptionType.SELECT, description: "Intervalle (développé par i1l1i)", options: INTERVAL_OPTIONS, hidden: true },
    running: { type: OptionType.BOOLEAN, description: "Cycle actif", default: false, hidden: true },

    status1Enabled: { type: OptionType.BOOLEAN, description: "Statut 1 actif", default: true, hidden: true },
    status1Type: { type: OptionType.SELECT, description: "Statut 1 type", options: STATUS_TYPE_OPTIONS, hidden: true },
    status1Text: { type: OptionType.STRING, description: "Statut 1 texte", default: "", hidden: true },
    status1EmojiId: { type: OptionType.STRING, description: "Statut 1 emoji id", default: "", hidden: true },
    status1EmojiName: { type: OptionType.STRING, description: "Statut 1 emoji nom", default: "", hidden: true },
    status1EmojiAnimated: { type: OptionType.BOOLEAN, description: "Statut 1 emoji animé", default: false, hidden: true },

    status2Enabled: { type: OptionType.BOOLEAN, description: "Statut 2 actif", default: false, hidden: true },
    status2Type: { type: OptionType.SELECT, description: "Statut 2 type", options: STATUS_TYPE_OPTIONS, hidden: true },
    status2Text: { type: OptionType.STRING, description: "Statut 2 texte", default: "", hidden: true },
    status2EmojiId: { type: OptionType.STRING, description: "Statut 2 emoji id", default: "", hidden: true },
    status2EmojiName: { type: OptionType.STRING, description: "Statut 2 emoji nom", default: "", hidden: true },
    status2EmojiAnimated: { type: OptionType.BOOLEAN, description: "Statut 2 emoji animé", default: false, hidden: true },

    status3Enabled: { type: OptionType.BOOLEAN, description: "Statut 3 actif", default: false, hidden: true },
    status3Type: { type: OptionType.SELECT, description: "Statut 3 type", options: STATUS_TYPE_OPTIONS, hidden: true },
    status3Text: { type: OptionType.STRING, description: "Statut 3 texte", default: "", hidden: true },
    status3EmojiId: { type: OptionType.STRING, description: "Statut 3 emoji id", default: "", hidden: true },
    status3EmojiName: { type: OptionType.STRING, description: "Statut 3 emoji nom", default: "", hidden: true },
    status3EmojiAnimated: { type: OptionType.BOOLEAN, description: "Statut 3 emoji animé", default: false, hidden: true },
});

// ─── Etat interne du cycle ──────────────────────────────────────────────────────
interface StatusEntry {
    enabled: boolean;
    type: string;
    text: string;
    emojiId: string;   // "" si emoji unicode classique ou aucun emoji
    emojiName: string; // nom de l'emoji custom, OU le caractère unicode lui-même
}

let cycleIndex = 0;
let intervalHandle: ReturnType<typeof setInterval> | null = null;

// Pub/sub minimaliste pour que l'icône de la barre de chat se mette à jour visuellement
let runningState = false;
const listeners = new Set<(running: boolean) => void>();
function setRunning(running: boolean) {
    runningState = running;
    settings.store.running = running;
    listeners.forEach(fn => fn(running));
}

function getActiveStatuses(): StatusEntry[] {
    const s = settings.store;
    const list: StatusEntry[] = [
        { enabled: s.status1Enabled, type: s.status1Type ?? "online", text: s.status1Text ?? "", emojiId: s.status1EmojiId ?? "", emojiName: s.status1EmojiName ?? "" },
        { enabled: s.status2Enabled, type: s.status2Type ?? "online", text: s.status2Text ?? "", emojiId: s.status2EmojiId ?? "", emojiName: s.status2EmojiName ?? "" },
        { enabled: s.status3Enabled, type: s.status3Type ?? "online", text: s.status3Text ?? "", emojiId: s.status3EmojiId ?? "", emojiName: s.status3EmojiName ?? "" },
    ];
    return list.filter(x => x.enabled);
}

// ─── Application du statut via l'API officielle Vencord UserSettings ───────────
// (la même que Discord utilise pour sa propre popup "Modifier le statut" — gère
// donc nativement les emojis custom et animés, sans appel REST manuel)
function applyStatus(entry: StatusEntry) {
    try {
        OnlineStatusSetting.updateSetting(entry.type as any);
        CustomStatusSetting.updateSetting({
            text: entry.text || "",
            expiresAtMs: "0",
            emojiId: entry.emojiId || "0",
            emojiName: entry.emojiName || "",
            createdAtMs: String(Date.now()),
        });
    } catch (e) {
        console.error("[NewVencord] Erreur lors du changement de statut :", e);
    }
}

function tick() {
    const active = getActiveStatuses();
    if (!active.length) {
        stopCycling();
        return;
    }
    const entry = active[cycleIndex % active.length];
    cycleIndex++;
    applyStatus(entry);
}

function startCycling() {
    const active = getActiveStatuses();
    if (!active.length) {
        showToast("❌ Aucun statut activé.", "critical");
        return;
    }
    if (intervalHandle) clearInterval(intervalHandle);

    cycleIndex = 0;
    tick(); // applique immédiatement le premier statut

    const ms = INTERVAL_MS[settings.store.interval as string] ?? 10000;
    intervalHandle = setInterval(tick, ms);
    setRunning(true);
}

function stopCycling() {
    if (intervalHandle) {
        clearInterval(intervalHandle);
        intervalHandle = null;
    }
    setRunning(false);
}

// ─── Import de l'emoji/texte actuellement défini sur Discord ───────────────────
// L'utilisateur ouvre la popup NATIVE "Modifier le statut" de Discord, choisit
// n'importe quel emoji (classique, custom de son serveur, ou animé/gif), clique
// sur Enregistrer côté Discord — puis ce bouton récupère exactement ce choix.
function importCurrentDiscordStatus(): { text: string; emojiId: string; emojiName: string; emojiAnimated: boolean } | null {
    const current = CustomStatusSetting.getSetting();
    if (!current) return null;

    const rawId = current.emojiId;
    const emojiId = rawId && rawId !== "0" ? String(rawId) : "";
    const emojiAnimated = emojiId ? !!EmojiStore.getCustomEmojiById(emojiId)?.animated : false;

    return {
        text: current.text ?? "",
        emojiId,
        emojiName: current.emojiName ?? "",
        emojiAnimated,
    };
}

const CELL: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "center" };

// ─── Icône SVG (logo = 5 mm x 5 mm) (change de couleur selon l'état actif/inactif) ──────────────────
function CyclerIcon({ running }: { running: boolean }) {
    return (
        <svg
            width="5mm"
            height="5mm"
            viewBox="0 0 24 24"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            style={{ color: running ? "var(--status-online, #23a55a)" : "currentColor" }}
        >
            <path
                fill="currentColor"
                d="M12 4V1L7.5 5l4.5 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46A7.93 7.93 0 0020 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74A7.93 7.93 0 004 12c0 4.42 3.58 8 8 8v3l4.5-4-4.5-4v3z"
            />
        </svg>
    );
}

// ─── Aperçu de l'emoji sélectionné (image si custom/animé, texte si unicode) ───
const CyclerBarIcon = () => <CyclerIcon running={false} />;
function EmojiPreview({ emojiId, emojiName, emojiAnimated }: { emojiId: string; emojiName: string; emojiAnimated: boolean }) {
    if (!emojiName) return <FormText style={{ opacity: 0.6 }}>Aucun emoji sélectionné</FormText>;

    if (emojiId) {
        return (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <img
                    src={`https://cdn.discordapp.com/emojis/${emojiId}.${emojiAnimated ? "gif" : "png"}?size=32`}
                    alt={emojiName}
                    width={22}
                    height={22}
                />
                <FormText>:{emojiName}: {emojiAnimated ? "(animé)" : ""}</FormText>
            </div>
        );
    }

    return (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 20 }}>{emojiName}</span>
            <FormText>emoji unicode</FormText>
        </div>
    );
}

// ─── Une "ligne" de statut réutilisable dans la popup ───────────────────────────
interface RowState {
    enabled: boolean;
    type: string;
    text: string;
    emojiId: string;
    emojiName: string;
    emojiAnimated: boolean;
}

function StatusRow({ index, state, setState }: {
    index: 1 | 2 | 3;
    state: RowState;
    setState: (next: RowState) => void;
}) {
    return (
        <div style={{
            border: "1px solid var(--background-modifier-accent)",
            borderRadius: 8,
            padding: 12,
            marginBottom: 12,
        }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <FormTitle tag="h5" style={{ margin: 0 }}>Statut {index}</FormTitle>
                <Switch
                    checked={state.enabled}
                    onChange={(v: boolean) => setState({ ...state, enabled: v })}
                />
            </div>

            <FormText style={{ marginBottom: 4 }}>Type de statut</FormText>
            <Select
                options={STATUS_TYPE_OPTIONS}
                select={(v: string) => setState({ ...state, type: v })}
                isSelected={(v: string) => v === state.type}
                serialize={(v: string) => v}
            />

            <FormText style={{ margin: "8px 0 4px" }}>Texte du statut</FormText>
            <TextInput
                value={state.text}
                placeholder="ex: .gg/qlm"
                onChange={(v: string) => setState({ ...state, text: v })}
            />

            <FormText style={{ margin: "8px 0 4px" }}>Emoji</FormText>
            <EmojiPreview emojiId={state.emojiId} emojiName={state.emojiName} emojiAnimated={state.emojiAnimated} />

            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <Button
                    size="small"
                    variant="secondary"
                    onClick={() => {
                        const imported = importCurrentDiscordStatus();
                        if (!imported) {
                            showToast("❌ Impossible de lire le statut Discord actuel.", "critical");
                            return;
                        }
                        setState({
                            ...state,
                            text: imported.text || state.text,
                            emojiId: imported.emojiId,
                            emojiName: imported.emojiName,
                            emojiAnimated: imported.emojiAnimated,
                        });
                        showToast("✅ Emoji/texte importés depuis Discord !");
                    }}
                >
                    📥 Importer le statut Discord actuel
                </Button>
                {(state.emojiId || state.emojiName) && (
                    <Button
                        size="small"
                        variant="secondary"
                        style={{ color: "var(--status-danger)" }}
                        onClick={() => setState({ ...state, emojiId: "", emojiName: "", emojiAnimated: false })}
                    >
                        Retirer l'emoji
                    </Button>
                )}
            </div>
            <FormText style={{ marginTop: 6, opacity: 0.6, fontSize: 12 }}>
                💡 Pour choisir un emoji (classique, custom de ton serveur, ou animé) : ouvre le statut
                natif de Discord (clique sur ton pseudo/statut en bas à gauche), choisis ton emoji, clique
                sur "Enregistrer" côté Discord, puis reviens ici et clique sur "Importer".
            </FormText>
        </div>
    );
}

// ─── Popup de configuration (s'ouvre directement dans Discord) ─────────────────
function StatusCyclerModal(props: ModalProps) {
    const s = settings.store;

    const [running, setLocalRunning] = React.useState(runningState);
    const [interval_, setInterval_] = React.useState(s.interval ?? "10s");
    const [status1, setStatus1] = React.useState<RowState>({ enabled: s.status1Enabled, type: s.status1Type ?? "online", text: s.status1Text ?? "", emojiId: s.status1EmojiId ?? "", emojiName: s.status1EmojiName ?? "", emojiAnimated: s.status1EmojiAnimated ?? false });
    const [status2, setStatus2] = React.useState<RowState>({ enabled: s.status2Enabled, type: s.status2Type ?? "online", text: s.status2Text ?? "", emojiId: s.status2EmojiId ?? "", emojiName: s.status2EmojiName ?? "", emojiAnimated: s.status2EmojiAnimated ?? false });
    const [status3, setStatus3] = React.useState<RowState>({ enabled: s.status3Enabled, type: s.status3Type ?? "online", text: s.status3Text ?? "", emojiId: s.status3EmojiId ?? "", emojiName: s.status3EmojiName ?? "", emojiAnimated: s.status3EmojiAnimated ?? false });

    React.useEffect(() => {
        listeners.add(setLocalRunning);
        return () => { listeners.delete(setLocalRunning); };
    }, []);

    function handleSave() {
        s.interval = interval_;

        s.status1Enabled = status1.enabled; s.status1Type = status1.type; s.status1Text = status1.text;
        s.status1EmojiId = status1.emojiId; s.status1EmojiName = status1.emojiName; s.status1EmojiAnimated = status1.emojiAnimated;

        s.status2Enabled = status2.enabled; s.status2Type = status2.type; s.status2Text = status2.text;
        s.status2EmojiId = status2.emojiId; s.status2EmojiName = status2.emojiName; s.status2EmojiAnimated = status2.emojiAnimated;

        s.status3Enabled = status3.enabled; s.status3Type = status3.type; s.status3Text = status3.text;
        s.status3EmojiId = status3.emojiId; s.status3EmojiName = status3.emojiName; s.status3EmojiAnimated = status3.emojiAnimated;

        if (running) startCycling(); // relance immédiatement avec les nouvelles valeurs

        showToast("✅ Configuration enregistrée !");
        props.onClose();
    }

    return (
        <ModalRoot {...props} size={ModalSize.MEDIUM}>
            <ModalHeader>
                <FormTitle tag="h2" style={{ margin: 0 }}>🔁 Cycle de statuts</FormTitle>
                <ModalCloseButton onClick={props.onClose} />
            </ModalHeader>

            <ModalContent style={{ paddingTop: 16, paddingBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                    <FormText>Cycle automatique {running ? "(actif ✅)" : "(inactif ⏹️)"}</FormText>
                    <Switch
                        checked={running}
                        onChange={(v: boolean) => {
                            setLocalRunning(v);
                            if (v) startCycling(); else stopCycling();
                        }}
                    />
                </div>

                <FormText style={{ marginBottom: 4 }}>⏱️ Intervalle entre chaque changement</FormText>
                <Select
                    options={INTERVAL_OPTIONS}
                    select={(v: string) => setInterval_(v)}
                    isSelected={(v: string) => v === interval_}
                    serialize={(v: string) => v}
                />

                <FormDivider style={{ margin: "16px 0" }} />

                <StatusRow index={1} state={status1} setState={setStatus1} />
                <StatusRow index={2} state={status2} setState={setStatus2} />
                <StatusRow index={3} state={status3} setState={setStatus3} />
            </ModalContent>

            <ModalFooter>
                <Button variant="primary" onClick={handleSave}>
                    Enregistrer
                </Button>
                <Button variant="secondary" onClick={props.onClose}>
                    Annuler
                </Button>
            </ModalFooter>
        </ModalRoot>
    );
}

function openStatusCyclerModal() {
    openModal(props => <StatusCyclerModal {...props} />);
}

// ─── Bouton de la barre de chat (clicable directement dans Discord) ────────────
const ChatBarIcon: ChatBarButtonFactory = ({ isMainChat }) => {
    const [running, setLocalRunning] = React.useState(runningState);

    React.useEffect(() => {
        listeners.add(setLocalRunning);
        return () => { listeners.delete(setLocalRunning); };
    }, []);

    if (!isMainChat) return null;

    return (
        <div style={CELL}>
        <ChatBarButton
            tooltip={running ? "🔁 Cycle actif — Cliquer pour configurer" : "🔁 Configurer le cycle de statuts"}
            onClick={openStatusCyclerModal}
        >
            <CyclerIcon running={running} />
        </ChatBarButton>
        </div>
    );
};

// ─── Plugin ───────────────────────────────────────────────────────────────────
export default definePlugin({
    name: "NewVencord",
    description: "Créé et développé par i1l1i — Change automatiquement votre statut Discord parmi jusqu'à 3 statuts (type + texte + emoji custom/animé importé depuis Discord), à intervalle réglable (3s/5s/10s/30s/1min). Tout se configure via une popup, dans la barre de message.",
    authors: [{ name: "i1l1i", id: 0n }],
    settings,

    start() {
        addChatBarButton("NewVencordStatusCycler", ChatBarIcon, CyclerBarIcon);
        if (settings.store.running) startCycling();
    },

    stop() {
        stopCycling();
        removeChatBarButton("NewVencordStatusCycler");
    },
});
