import { ChatBarButton, ChatBarButtonFactory } from "@api/ChatButtons";
import * as DataStore from "@api/DataStore";
import { sendMessage } from "@utils/discord";
import {
    ModalCloseButton as VcModalCloseButton,
    ModalContent as VcModalContent,
    ModalHeader as VcModalHeader,
    ModalRoot as VcModalRoot,
    ModalSize,
    openModal
} from "@utils/modal";
import definePlugin from "@utils/types";
import { ChannelStore, useState } from "@webpack/common";

// Composants legacy de @utils/modal : exportes par Vencord mais types `never`.
// Cast local uniquement pour le typage, le runtime est inchange.
const ModalRoot: any = VcModalRoot;
const ModalHeader: any = VcModalHeader;
const ModalContent: any = VcModalContent;
const ModalCloseButton: any = VcModalCloseButton;

const KEY = "ScheduledMessages_list";

// Couleurs fixes : on ne dépend plus des variables CSS de Discord (qui changent selon le thème)
const C = {
    bg: "#313338",
    panel: "#2b2d31",
    input: "#1e1f22",
    text: "#ffffff",
    muted: "#b5bac1",
    brand: "#5865f2",
    danger: "#f23f42",
    chip: "#4e5058"
};

interface Scheduled {
    id: number;
    channelId: string;
    content: string;
    at: number; // timestamp ms
}

let list: Scheduled[] = [];
const timers = new Map<number, ReturnType<typeof setTimeout>>();

const fmt = (t: number) =>
    new Date(t).toLocaleString("fr-FR", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

const toLocalInput = (ts: number) => {
    const d = new Date(ts);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
};

const save = () => DataStore.set(KEY, list);

function arm(item: Scheduled) {
    const delay = Math.max(0, item.at - Date.now());
    if (delay > 2_000_000_000) return; // limite de setTimeout (~23 jours)
    timers.set(item.id, setTimeout(async () => {
        timers.delete(item.id);
        list = list.filter(x => x.id !== item.id);
        await save();
        sendMessage(item.channelId, { content: item.content });
    }, delay));
}

const CELL: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "center" };

// Logo = 5 mm x 5 mm (même taille pour tous les boutons)
function ClockIcon({ width = "5mm", height = "5mm", className }: { width?: number | string; height?: number | string; className?: string; }) {
    return (
        <svg viewBox="0 0 24 24" width={width} height={height} className={className}>
            <path
                fill="currentColor"
                d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16Zm.5-13H11v6l5.2 3.1.8-1.3-4.5-2.7V7Z"
            />
        </svg>
    );
}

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

const chip: React.CSSProperties = {
    padding: "6px 12px",
    borderRadius: 14,
    border: "none",
    cursor: "pointer",
    background: C.chip,
    color: C.text,
    fontSize: 13,
    fontWeight: 600
};

const label: React.CSSProperties = {
    color: C.text,
    fontSize: 12,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: 0.4
};

function ScheduleModal({ modalProps, channelId }: { modalProps: any; channelId: string; }) {
    const [content, setContent] = useState("");
    const [when, setWhen] = useState(toLocalInput(Date.now() + 10 * 60_000));
    const [items, setItems] = useState<Scheduled[]>([...list].sort((a, b) => a.at - b.at));
    const [error, setError] = useState("");

    const refresh = () => setItems([...list].sort((a, b) => a.at - b.at));

    async function add() {
        const at = new Date(when).getTime();
        if (!content.trim()) return setError("Écris un message.");
        if (!at || at <= Date.now()) return setError("Choisis une heure dans le futur.");
        const item: Scheduled = { id: Date.now(), channelId, content, at };
        list.push(item);
        arm(item);
        await save();
        setContent("");
        setError("");
        refresh();
    }

    async function cancel(id: number) {
        const t = timers.get(id);
        if (t) clearTimeout(t);
        timers.delete(id);
        list = list.filter(x => x.id !== id);
        await save();
        refresh();
    }

    const channelName = (id: string) => {
        const ch = ChannelStore.getChannel(id);
        return ch?.name ? `#${ch.name}` : "Message privé";
    };

    const quick = (min: number) => setWhen(toLocalInput(Date.now() + min * 60_000));

    const tomorrow9 = () => {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        d.setHours(9, 0, 0, 0);
        setWhen(toLocalInput(d.getTime()));
    };

    return (
        <ModalRoot {...modalProps} size={ModalSize.MEDIUM} style={{ background: C.bg }}>
            <ModalHeader>
                <div style={{ flex: 1, fontSize: 20, fontWeight: 700, color: C.text }}>
                    🕒 Programmer un message
                </div>
                <ModalCloseButton onClick={modalProps.onClose} />
            </ModalHeader>

            <ModalContent>
                <div
                    style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 12,
                        padding: "12px 0 20px",
                        color: C.text
                    }}
                >
                    <div style={{ color: C.muted, fontSize: 13 }}>
                        Envoi dans : <b style={{ color: C.text }}>{channelName(channelId)}</b>
                    </div>

                    <div style={label}>Message</div>
                    <textarea
                        style={{ ...field, minHeight: 90, resize: "vertical" }}
                        placeholder="Écris ton message ici... (Ctrl+Entrée pour programmer)"
                        value={content}
                        autoFocus
                        onChange={e => setContent(e.target.value)}
                        onKeyDown={e => {
                            if (e.ctrlKey && e.key === "Enter") add();
                        }}
                    />

                    <div style={label}>Date et heure</div>
                    <input
                        type="datetime-local"
                        style={field}
                        value={when}
                        onChange={e => setWhen(e.target.value)}
                    />

                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button style={chip} onClick={() => quick(10)}>+10 min</button>
                        <button style={chip} onClick={() => quick(60)}>+1 h</button>
                        <button style={chip} onClick={() => quick(180)}>+3 h</button>
                        <button style={chip} onClick={tomorrow9}>Demain 9h</button>
                    </div>

                    {error && (
                        <div style={{ color: "#ff7a7c", fontSize: 14, fontWeight: 600 }}>{error}</div>
                    )}

                    <button
                        onClick={add}
                        style={{
                            ...chip,
                            padding: "12px 16px",
                            fontSize: 15,
                            borderRadius: 6,
                            background: C.brand,
                            color: "#fff"
                        }}
                    >
                        Programmer
                    </button>

                    <div style={{ ...label, marginTop: 10 }}>
                        Messages en attente ({items.length})
                    </div>

                    {items.length === 0 && (
                        <div style={{ color: C.muted, fontSize: 14 }}>Aucun message programmé.</div>
                    )}

                    {items.map(x => (
                        <div
                            key={x.id}
                            style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 10,
                                padding: "10px 12px",
                                borderRadius: 6,
                                background: C.panel
                            }}
                        >
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 12, color: C.muted }}>
                                    {fmt(x.at)} — {channelName(x.channelId)}
                                </div>
                                <div
                                    style={{
                                        color: C.text,
                                        fontSize: 14,
                                        overflow: "hidden",
                                        textOverflow: "ellipsis",
                                        whiteSpace: "nowrap"
                                    }}
                                >
                                    {x.content}
                                </div>
                            </div>
                            <button
                                style={{ ...chip, background: C.danger }}
                                onClick={() => cancel(x.id)}
                            >
                                Annuler
                            </button>
                        </div>
                    ))}

                    <div style={{ color: C.muted, fontSize: 12, marginTop: 6 }}>
                        ⚠ Discord doit rester ouvert à l'heure prévue.
                    </div>
                </div>
            </ModalContent>
        </ModalRoot>
    );
}

const ScheduleButton: ChatBarButtonFactory = ({ channel, isMainChat }) => {
    if (!isMainChat) return null;

    // order: -2 => tout à gauche (SnowShovel est juste à sa droite avec -1)
    return (
        <div style={{ ...CELL, order: -2 }}>
            <ChatBarButton
                tooltip="Programmer un message"
                onClick={() => openModal(props => <ScheduleModal modalProps={props} channelId={channel.id} />)}
            >
                <ClockIcon />
            </ChatBarButton>
        </div>
    );
};

export default definePlugin({
    name: "ScheduledMessages",
    description: "Bouton horloge dans la barre de saisie pour programmer l'envoi d'un message (sur ton propre compte) (développé par i1l1i)",
    authors: [{ name: "i1l1i", id: 0n }],

    chatBarButton: {
        icon: ClockIcon,
        render: ScheduleButton
    },

    async start() {
        list = (await DataStore.get<Scheduled[]>(KEY)) ?? [];
        const now = Date.now();
        // un message dont l'heure est passée depuis plus d'une minute (Discord fermé) est abandonné
        list = list.filter(x => x.at >= now - 60_000);
        list.forEach(arm);
        await save();
    },

    stop() {
        timers.forEach(clearTimeout);
        timers.clear();
    }
});
