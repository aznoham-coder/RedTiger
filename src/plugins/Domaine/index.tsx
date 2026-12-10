import * as DataStore from "@api/DataStore";
import {
    ModalCloseButton as VcModalCloseButton,
    ModalContent as VcModalContent,
    ModalHeader as VcModalHeader,
    ModalRoot as VcModalRoot,
    ModalSize,
    openModal
} from "@utils/modal";
import definePlugin from "@utils/types";
import { useState } from "@webpack/common";

// Composants legacy de @utils/modal : exportes par Vencord mais types `never`.
// Cast local uniquement pour le typage, le runtime est inchange.
const ModalRoot: any = VcModalRoot;
const ModalHeader: any = VcModalHeader;
const ModalContent: any = VcModalContent;
const ModalCloseButton: any = VcModalCloseButton;

const KEY = "Domaine_links";
const DEFAULT_SLOTS = 3;

const C = {
    bg: "#313338",
    panel: "#2b2d31",
    input: "#1e1f22",
    text: "#ffffff",
    muted: "#b5bac1",
    brand: "#5865f2",
    danger: "#f23f42",
    start: "#23a55a",
    chip: "#4e5058"
};

interface Slot {
    id: number;
    title: string;
    url: string; // vide = emplacement libre
}

let slots: Slot[] = [];

const newSlot = (offset = 0): Slot => ({ id: Date.now() + offset, title: "", url: "" });
const save = () => DataStore.set(KEY, slots);

// Ajoute https:// si besoin et n'accepte que http(s)
function normalizeUrl(raw: string): string | null {
    let u = raw.trim();
    if (!u) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = "https://" + u;
    try {
        const parsed = new URL(u);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
        return parsed.toString();
    } catch {
        return null;
    }
}

const openLink = (url: string) => window.open(url, "_blank", "noopener,noreferrer");

const GLOBE_PATH =
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm6.9 6h-2.95a15.7 15.7 0 0 0-1.38-3.56A8.04 8.04 0 0 1 18.9 8ZM12 4c.83 1.2 1.48 2.53 1.91 4h-3.82c.43-1.47 1.08-2.8 1.91-4ZM4.26 14a8.2 8.2 0 0 1 0-4h3.38a16.5 16.5 0 0 0 0 4H4.26Zm.84 2h2.95c.32 1.25.78 2.45 1.38 3.56A7.99 7.99 0 0 1 5.1 16Zm2.95-8H5.1a7.99 7.99 0 0 1 4.33-3.56A15.7 15.7 0 0 0 8.05 8ZM12 20a14.1 14.1 0 0 1-1.91-4h3.82A14.1 14.1 0 0 1 12 20Zm2.34-6H9.66a14.7 14.7 0 0 1 0-4h4.68a14.7 14.7 0 0 1 0 4Zm.23 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95a8.04 8.04 0 0 1-4.33 3.56ZM16.36 14a16.5 16.5 0 0 0 0-4h3.38a8.2 8.2 0 0 1 0 4h-3.38Z";

const field: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    padding: "9px 12px",
    borderRadius: 6,
    border: `1px solid ${C.chip}`,
    outline: "none",
    background: C.input,
    color: C.text,
    caretColor: C.text,
    colorScheme: "dark",
    fontFamily: "inherit",
    fontSize: 14
};

const btn: React.CSSProperties = {
    padding: "8px 14px",
    borderRadius: 6,
    border: "none",
    cursor: "pointer",
    background: C.chip,
    color: C.text,
    fontSize: 14,
    fontWeight: 600
};

function SlotRow({ item, onSave, onDelete }: {
    item: Slot;
    onSave: (title: string, url: string) => void;
    onDelete: () => void;
}) {
    const [editing, setEditing] = useState(false);
    const [title, setTitle] = useState(item.title);
    const [url, setUrl] = useState(item.url);
    const [error, setError] = useState("");

    const isEditing = !item.url || editing;

    function commit() {
        const clean = normalizeUrl(url);
        if (!clean) return setError("Lien invalide (http ou https).");
        const finalTitle = title.trim() || new URL(clean).hostname.replace(/^www\./, "");
        setError("");
        setEditing(false);
        setTitle(finalTitle);
        setUrl(clean);
        onSave(finalTitle, clean);
    }

    if (isEditing) {
        return (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12, borderRadius: 8, background: C.panel }}>
                <input
                    style={field}
                    placeholder="Titre (ex : Mon site)"
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                />
                <input
                    style={field}
                    placeholder="Lien (ex : https://exemple.com)"
                    value={url}
                    onChange={e => setUrl(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") commit(); }}
                />
                {error && <div style={{ color: "#ff7a7c", fontSize: 13, fontWeight: 600 }}>{error}</div>}
                <div style={{ display: "flex", gap: 8 }}>
                    <button style={{ ...btn, background: C.brand, flex: 1 }} onClick={commit}>Enregistrer</button>
                    {item.url && (
                        <button style={btn} onClick={() => { setTitle(item.title); setUrl(item.url); setError(""); setEditing(false); }}>
                            Annuler
                        </button>
                    )}
                    <button style={{ ...btn, background: C.danger }} onClick={onDelete} title="Supprimer cet emplacement">🗑</button>
                </div>
            </div>
        );
    }

    // Lien enregistré : on ne montre que le titre
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 8, background: C.panel }}>
            <div
                style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: 600, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
                {item.title}
            </div>
            <button style={{ ...btn, background: C.start, padding: "8px 18px" }} onClick={() => openLink(item.url)}>
                Start
            </button>
            <button style={btn} onClick={() => setEditing(true)} title="Modifier">✏️</button>
            <button style={{ ...btn, background: C.danger }} onClick={onDelete} title="Supprimer">🗑</button>
        </div>
    );
}

function DomaineModal({ modalProps }: { modalProps: any; }) {
    const [items, setItems] = useState<Slot[]>([...slots]);

    const commit = (next: Slot[]) => {
        slots = next;
        setItems([...next]);
        save();
    };

    return (
        <ModalRoot {...modalProps} size={ModalSize.MEDIUM} style={{ background: C.bg }}>
            <ModalHeader>
                <div style={{ flex: 1, fontSize: 20, fontWeight: 700, color: C.text }}>🌍 Domaine</div>
                <ModalCloseButton onClick={modalProps.onClose} />
            </ModalHeader>

            <ModalContent>
                <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 0 20px", color: C.text }}>
                    {items.map(it => (
                        <SlotRow
                            key={it.id}
                            item={it}
                            onSave={(title, url) => commit(slots.map(s => s.id === it.id ? { ...s, title, url } : s))}
                            onDelete={() => commit(slots.filter(s => s.id !== it.id))}
                        />
                    ))}

                    {items.length === 0 && (
                        <div style={{ color: C.muted, fontSize: 14 }}>Aucun emplacement. Ajoutes-en un.</div>
                    )}

                    <button style={{ ...btn, background: C.brand }} onClick={() => commit([...slots, newSlot()])}>
                        + Ajouter un lien
                    </button>
                </div>
            </ModalContent>
        </ModalRoot>
    );
}

const BTN_ID = "domaine-toolbar-button";
const FPB_HOST_ID = "vc-fpb-host"; // bouton fakeProfileButton : on se place juste à sa gauche
const INBOX_RE = /^(inbox|bo[iî]te de r[eé]ception)/i;

let observer: MutationObserver | null = null;
let raf = 0;

// Même barre du haut que DeleteFast et fakeProfileButton
function findBar(): HTMLElement | null {
    return (
        document.querySelector<HTMLElement>('[data-fullscreen] > [class*="bar_"] [class*="trailing_"]') ??
        document.querySelector<HTMLElement>('[class*="titleBar"] [class*="trailing_"]')
    );
}

function directChild(bar: HTMLElement, el: Element): Element | null {
    let node: Element = el;
    while (node.parentElement && node.parentElement !== bar) node = node.parentElement;
    return node.parentElement === bar ? node : null;
}

function findInbox(bar: HTMLElement): Element | null {
    for (const el of Array.from(bar.querySelectorAll("[aria-label]"))) {
        if (INBOX_RE.test(el.getAttribute("aria-label") ?? "")) return directChild(bar, el);
    }
    return null;
}

function createButton(): HTMLElement {
    const btn = document.createElement("div");
    btn.id = BTN_ID;
    btn.setAttribute("role", "button");
    btn.tabIndex = 0;
    btn.setAttribute("aria-label", "Domaine");
    btn.title = "Domaine";
    // Logo = 5 mm x 5 mm, même espace de chaque côté que DeleteFast / fakeProfileButton
    btn.innerHTML = `<svg viewBox="0 0 24 24" width="5mm" height="5mm" style="flex:none"><path fill="currentColor" d="${GLOBE_PATH}"/></svg>`;

    Object.assign(btn.style, {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: "5mm",
        height: "5mm",
        padding: "0 1.5mm",
        boxSizing: "content-box",
        borderRadius: "4px",
        cursor: "pointer",
        flexShrink: "0",
        color: "var(--interactive-icon-default, #b5bac1)",
        // la barre du haut sert à déplacer la fenêtre : sans ça le clic ne marche pas
        WebkitAppRegion: "no-drag"
    } as Partial<CSSStyleDeclaration>);

    btn.onmouseenter = () => { btn.style.color = "var(--interactive-icon-hover, #dbdee1)"; };
    btn.onmouseleave = () => { btn.style.color = "var(--interactive-icon-default, #b5bac1)"; };
    btn.onclick = () => openModal(props => <DomaineModal modalProps={props} />);
    return btn;
}

function place() {
    try {
        const bar = findBar();
        if (!bar) return;

        let btn = document.getElementById(BTN_ID);
        if (!btn) btn = createButton();

        // Ordre : DeleteFast (poubelle), Domaine (🌍), fakeProfileButton, boîte de réception
        const anchor = bar.querySelector(`:scope > #${FPB_HOST_ID}`) ?? findInbox(bar);
        if (anchor) {
            if (btn.parentElement !== bar || btn.nextElementSibling !== anchor)
                bar.insertBefore(btn, anchor);
        } else if (btn.parentElement !== bar) {
            bar.appendChild(btn);
        }
    } catch (e) {
        console.error("[Domaine] place failed", e);
    }
}

export default definePlugin({
    name: "Domaine",
    description: "Petite terre dans la barre en haut à droite : enregistre des liens avec un titre et ouvre-les avec un bouton Start (développé par X4trz)",
    authors: [{ name: "X4trz", id: 0n }],

    async start() {
        const stored = await DataStore.get<Slot[]>(KEY);
        slots = stored ?? Array.from({ length: DEFAULT_SLOTS }, (_, i) => newSlot(i));
        if (!stored) await save();
        place();
        // Discord redessine la barre souvent : on remet le bouton si besoin
        observer = new MutationObserver(() => {
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(place);
        });
        observer.observe(document.body, { childList: true, subtree: true });
    },

    stop() {
        observer?.disconnect();
        observer = null;
        cancelAnimationFrame(raf);
        document.getElementById(BTN_ID)?.remove();
    }
});
