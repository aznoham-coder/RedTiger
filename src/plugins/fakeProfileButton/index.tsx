/*
 * fakeProfileButton
 * Bouton dans la barre du haut de Discord (à gauche de la boîte de réception) qui ouvre
 * un panneau avec la liste complète des badges (ON / OFF) + faux nom local.
 * S'appuie sur le plugin AllProfileBadges pour les badges (aucun patch Webpack ici => pas de conflit).
 */

import "./styles.css";

import { isPluginEnabled, plugins } from "@api/PluginManager";
import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Devs } from "@utils/constants";
import { getIntlMessage } from "@utils/discord";
import definePlugin, { OptionType } from "@utils/types";
import { createRoot, Modal, openModal, showToast, SnowflakeUtils, TextInput, UserStore, useState } from "@webpack/common";

const HOST_ID = "vc-fpb-host";
const BADGES_PLUGIN = "AllProfileBadges";

// ───────────────────────── Réglages enregistrés ─────────────────────────

const settings = definePluginSettings({
    fakeName: { type: OptionType.STRING, description: "Faux nom affiché (développé par i1l1i)", default: "", hidden: true },
    fakeUsername: { type: OptionType.STRING, description: "Faux nom d'utilisateur", default: "", hidden: true },
    fakeCreatedDay: { type: OptionType.STRING, description: "Jour de création du compte", default: "", hidden: true },
    fakeCreatedMonth: { type: OptionType.STRING, description: "Mois de création du compte", default: "", hidden: true },
    fakeCreatedYear: { type: OptionType.STRING, description: "Année de création du compte", default: "", hidden: true },
});

// ───────────────────────── Faux nom (local) ─────────────────────────

let origName: { globalName: any; username: any; } | null = null;
let lastFake = { globalName: "", username: "" };

function applyName() {
    try {
        const user: any = UserStore.getCurrentUser();
        if (!user) return;

        if (!origName) origName = { globalName: user.globalName, username: user.username };
        // Si Discord a remis un vrai nom entre-temps, on le retient comme nom d'origine
        if (user.globalName !== lastFake.globalName) origName.globalName = user.globalName;
        if (user.username !== lastFake.username) origName.username = user.username;

        const fakeName = (settings.store.fakeName ?? "").trim();
        const fakeUsername = (settings.store.fakeUsername ?? "").trim();

        user.globalName = fakeName || origName.globalName;
        user.username = fakeUsername || origName.username;
        lastFake = { globalName: user.globalName, username: user.username };

        (UserStore as any).emitChange?.();
        applyCreatedAt();
    } catch (e) {
        console.error("[fakeProfileButton] applyName failed", e);
    }
}

function restoreName() {
    try {
        const user: any = UserStore.getCurrentUser();
        if (user && origName) {
            user.globalName = origName.globalName;
            user.username = origName.username;
            (UserStore as any).emitChange?.();
        }
    } catch { /* ignore */ }
    origName = null;
    lastFake = { globalName: "", username: "" };
}

// ───────────────────────── Fausse date de création (local) ─────────────────────────

let createdAtOverridden = false;

// "Membre depuis" est calculé par Discord à partir de l'ID du compte (snowflake) :
// on intercepte donc extractTimestamp, uniquement pour l'ID de TON compte.
let origExtract: ((id: string) => number) | null = null;
let fakeId: string | null = null;
let fakeTs: number | null = null;

function extractWrapper(id: any) {
    if (fakeId !== null && fakeTs !== null && String(id) === fakeId) return fakeTs;
    return origExtract!.call(SnowflakeUtils, id);
}

function hookSnowflake(userId: string, ts: number) {
    try {
        const su: any = SnowflakeUtils;
        if (!su?.extractTimestamp) return;
        if (!origExtract && su.extractTimestamp !== extractWrapper) origExtract = su.extractTimestamp;
        fakeId = String(userId);
        fakeTs = ts;
        if (su.extractTimestamp !== extractWrapper) {
            try {
                su.extractTimestamp = extractWrapper;
            } catch {
                Object.defineProperty(su, "extractTimestamp", { configurable: true, writable: true, value: extractWrapper });
            }
        }
    } catch (e) {
        console.error("[fakeProfileButton] hookSnowflake failed", e);
    }
}

function unhookSnowflake() {
    try {
        const su: any = SnowflakeUtils;
        if (origExtract && su?.extractTimestamp === extractWrapper) {
            try {
                su.extractTimestamp = origExtract;
            } catch {
                Object.defineProperty(su, "extractTimestamp", { configurable: true, writable: true, value: origExtract });
            }
        }
    } catch { /* ignore */ }
    fakeId = null;
    fakeTs = null;
}

/** Retourne la date choisie (jour/mois/année), ou null si vide / invalide. */
function getFakeCreatedDate(): Date | null {
    const d = parseInt(String(settings.store.fakeCreatedDay ?? "").trim(), 10);
    const m = parseInt(String(settings.store.fakeCreatedMonth ?? "").trim(), 10);
    const y = parseInt(String(settings.store.fakeCreatedYear ?? "").trim(), 10);
    if (!d || !m || !y) return null;

    const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    // Vérifie que la date existe vraiment (ex : refuse le 31/02)
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
    return date;
}

function applyCreatedAt() {
    try {
        const user: any = UserStore.getCurrentUser();
        if (!user) return;

        const fake = getFakeCreatedDate();
        if (!fake) {
            if (createdAtOverridden) restoreCreatedAt();
            return;
        }

        hookSnowflake(user.id, fake.getTime());

        Object.defineProperty(user, "createdAt", {
            configurable: true,
            enumerable: false,
            get: () => new Date(fake.getTime())
        });
        createdAtOverridden = true;
    } catch (e) {
        console.error("[fakeProfileButton] applyCreatedAt failed", e);
    }
}

function restoreCreatedAt() {
    unhookSnowflake();
    try {
        const user: any = UserStore.getCurrentUser();
        // On supprime la propriété ajoutée => Discord retrouve sa vraie date (calculée depuis l'ID)
        if (user) delete user.createdAt;
        (UserStore as any).emitChange?.();
    } catch { /* ignore */ }
    createdAtOverridden = false;
}

// ───────────────────────── Badges (via AllProfileBadges) ─────────────────────────

interface BadgeEntry { key: string; label: string; icon?: string; }

function findPlugin(name: string): any | null {
    try {
        if ((plugins as any)[name]) return (plugins as any)[name];
        const target = name.toLowerCase();
        for (const p of Object.values(plugins) as any[]) {
            if (p?.name?.toLowerCase() === target) return p;
        }
    } catch { /* ignore */ }
    return null;
}

/** Même conversion que dans AllProfileBadges : "vc-all-nitro-gold" => "nitroGold" */
function settingKey(badgeKey: string): string {
    let k = badgeKey.replace("vc-all-", "");
    k = k.replace(/-([a-z0-9])/g, (_: string, c: string) => c.toUpperCase());
    if (k.startsWith("bughunter")) k = k.replace("bughunter", "bugHunter");
    return k;
}

const NON_BADGE_KEYS = new Set(["enabled", "showBadges", "onlyOnOwnProfile", "hideRealBadges"]);

function getBadgeEntries(abp: any): BadgeEntry[] {
    const entries: BadgeEntry[] = [];
    const def = abp?.settings?.def ?? {};

    if (Array.isArray(abp?.badges)) {
        for (const b of abp.badges) {
            const key = settingKey(String(b.key ?? b.id ?? ""));
            if (!key || !(key in def)) continue;
            entries.push({ key, label: b.description ?? def[key]?.description ?? key, icon: b.iconSrc });
        }
    }

    // Secours : si la liste n'est pas exposée, on lit directement les réglages
    if (!entries.length) {
        for (const key of Object.keys(def)) {
            if (NON_BADGE_KEYS.has(key)) continue;
            entries.push({ key, label: def[key]?.description ?? key });
        }
    }
    return entries;
}

function groupOf(key: string): string {
    if (key.startsWith("nitro")) return "Nitro";
    if (key.startsWith("boosting")) return "Boost de serveur";
    if (key === "staff" || key === "partner" || key === "moderatorAlumni" || key === "earlySupporter" || key.startsWith("hypesquad"))
        return "Officiel & HypeSquad";
    if (key.startsWith("bugHunter") || key === "earlyDev" || key === "activeDev") return "Développeur & Bug Hunter";
    return "Autres";
}

const GROUP_ORDER = ["Officiel & HypeSquad", "Développeur & Bug Hunter", "Nitro", "Boost de serveur", "Autres"];

// ───────────────────────── Panneau ─────────────────────────

function ToggleRow({ label, icon, on, onToggle }: { label: string; icon?: string; on: boolean; onToggle(): void; }) {
    return (
        <div
            className="vc-fpb-row"
            role="switch"
            aria-checked={on}
            tabIndex={0}
            onClick={onToggle}
            onKeyDown={e => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onToggle();
                }
            }}
        >
            {icon && <img src={icon} alt="" />}
            <span className="vc-fpb-row-label" title={label}>{label}</span>
            <span className="vc-fpb-switch" data-on={on ? "true" : "false"} />
        </div>
    );
}

function BadgesPanelInner({ abp }: { abp: any; }) {
    const entries = getBadgeEntries(abp);
    const def = abp.settings.def ?? {};
    const hasHide = "hideRealBadges" in def;
    const hasShow = "showBadges" in def;
    const keys = entries.map(e => e.key).concat("onlyOnOwnProfile", ...(hasHide ? ["hideRealBadges"] : []), ...(hasShow ? ["showBadges"] : []));
    const s: any = abp.settings.use(keys);

    const [fakeName, setFakeName] = useState<string>(settings.store.fakeName ?? "");
    const [fakeUsername, setFakeUsername] = useState<string>(settings.store.fakeUsername ?? "");

    const [fakeDate, setFakeDate] = useState<string>(() => {
        const d = getFakeCreatedDate();
        return d ? d.toISOString().slice(0, 10) : "";
    });

    const setAll = (value: boolean) => {
        for (const e of entries) s[e.key] = value;
    };

    const groups = new Map<string, BadgeEntry[]>();
    for (const e of entries) {
        const g = groupOf(e.key);
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g)!.push(e);
    }
    const orderedGroups = GROUP_ORDER.filter(g => groups.has(g));

    function saveName() {
        settings.store.fakeName = fakeName.trim();
        settings.store.fakeUsername = fakeUsername.trim();
        applyName();
        showToast({ text: "Nom mis à jour (visible seulement par toi)", variant: "success" });
    }

    function resetName() {
        settings.store.fakeName = "";
        settings.store.fakeUsername = "";
        setFakeName("");
        setFakeUsername("");
        restoreName();
        showToast({ text: "Nom d'origine restauré", variant: "success" });
    }

    function saveDate() {
        const [y, m, d] = fakeDate.split("-").map(n => parseInt(n, 10));
        const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
        const valid = !!d && !!m && !!y
            && date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
            && date.getTime() <= Date.now();
        if (!valid) {
            showToast({ text: "Choisis une date valide (pas dans le futur)", variant: "critical" });
            return;
        }
        settings.store.fakeCreatedDay = String(d);
        settings.store.fakeCreatedMonth = String(m);
        settings.store.fakeCreatedYear = String(y);
        applyCreatedAt();
        showToast({ text: "Date de création mise à jour (visible seulement par toi)", variant: "success" });
    }

    function resetDate() {
        settings.store.fakeCreatedDay = "";
        settings.store.fakeCreatedMonth = "";
        settings.store.fakeCreatedYear = "";
        setFakeDate("");
        restoreCreatedAt();
        showToast({ text: "Date de création d'origine restaurée", variant: "success" });
    }

    return (
        <div className="vc-fpb-panel">
            <p className="vc-fpb-note">
                Tout ce qui est réglé ici n'est visible que sur <b>ton</b> Discord. Rouvre ton profil pour voir les changements.
            </p>

            <div className="vc-fpb-toolbar">
                <Button size="small" onClick={() => setAll(true)}>Tout activer</Button>
                <Button size="small" variant="secondary" onClick={() => setAll(false)}>Tout désactiver</Button>
            </div>

            <div>
                <h3 className="vc-fpb-section-title">Général</h3>
                <div className="vc-fpb-grid">
                    {hasHide && (
                        <ToggleRow
                            label="Cacher mes vrais badges"
                            on={!!s.hideRealBadges}
                            onToggle={() => { s.hideRealBadges = !s.hideRealBadges; }}
                        />
                    )}
                    {hasShow && (
                        <ToggleRow
                            label="Afficher mes badges ajoutés"
                            on={!!s.showBadges}
                            onToggle={() => { s.showBadges = !s.showBadges; }}
                        />
                    )}
                    <ToggleRow
                        label="Seulement sur mon profil"
                        on={!!s.onlyOnOwnProfile}
                        onToggle={() => { s.onlyOnOwnProfile = !s.onlyOnOwnProfile; }}
                    />
                </div>
            </div>

            {orderedGroups.map(g => (
                <div key={g}>
                    <h3 className="vc-fpb-section-title">{g}</h3>
                    <div className="vc-fpb-grid">
                        {groups.get(g)!.map(e => (
                            <ToggleRow
                                key={e.key}
                                label={e.label}
                                icon={e.icon}
                                on={!!s[e.key]}
                                onToggle={() => { s[e.key] = !s[e.key]; }}
                            />
                        ))}
                    </div>
                </div>
            ))}

            <div>
                <h3 className="vc-fpb-section-title">Faux nom (local)</h3>
                <div className="vc-fpb-names">
                    <TextInput value={fakeName} onChange={setFakeName} placeholder="Nom affiché (vide = vrai nom)" />
                    <TextInput value={fakeUsername} onChange={setFakeUsername} placeholder="Pseudo (vide = vrai pseudo)" />
                </div>
                <div className="vc-fpb-actions" style={{ marginTop: 8 }}>
                    <Button size="small" onClick={saveName}>Appliquer le nom</Button>
                    <Button size="small" variant="secondary" onClick={resetName}>Remettre mon vrai nom</Button>
                </div>
            </div>

            <div>
                <h3 className="vc-fpb-section-title">Date de création du compte (local)</h3>
                <div className="vc-fpb-date">
                    <input
                        type="date"
                        className="vc-fpb-date-input"
                        value={fakeDate}
                        max={new Date().toISOString().slice(0, 10)}
                        onChange={e => setFakeDate(e.currentTarget.value)}
                    />
                </div>
                <div className="vc-fpb-actions" style={{ marginTop: 8 }}>
                    <Button size="small" onClick={saveDate}>Appliquer la date</Button>
                    <Button size="small" variant="secondary" onClick={resetDate}>Remettre ma vraie date</Button>
                </div>
            </div>
        </div>
    );
}

function BadgesPanel() {
    const abp = findPlugin(BADGES_PLUGIN);

    let problem: string | null = null;
    if (!abp) problem = "Le plugin AllProfileBadges est introuvable. Relance 2_Build.bat puis redémarre Discord.";
    else if (!isPluginEnabled(abp.name)) problem = "Le plugin AllProfileBadges est désactivé. Active-le dans Paramètres > RedTiger > Plugins, puis recharge Discord (Ctrl+R).";
    else if (!abp.settings?.use || !abp.settings?.def) problem = "AllProfileBadges est actif mais n'expose pas ses réglages.";

    if (problem) {
        return (
            <div className="vc-fpb-panel">
                <p>{problem}</p>
            </div>
        );
    }
    return <BadgesPanelInner abp={abp} />;
}

function openPanel() {
    openModal((props: any) => (
        <Modal {...props} title="Mes badges">
            <BadgesPanel />
        </Modal>
    ));
}

// ───────────────────────── Bouton dans la barre du haut ─────────────────────────

function FpButton() {
    return (
        <div
            className="vc-fpb-btn"
            role="button"
            tabIndex={0}
            title="Mes badges"
            aria-label="Mes badges"
            onClick={openPanel}
        >
            <svg viewBox="0 0 24 24" width={20} height={20} fill="none">
                <circle cx="12" cy="8" r="4" stroke="currentColor" strokeWidth="2" />
                <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                <path d="M19 2v4M17 4h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
        </div>
    );
}

let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;
let observer: MutationObserver | null = null;
let raf = 0;
let timer: ReturnType<typeof setInterval> | null = null;

/** Trouve le bouton "boîte de réception" (enfant direct de la barre) via son aria-label localisé. */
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

/** Cache le compteur "+N" de Discord dans la rangée de badges du profil (on ne garde que les badges). */
const HIDDEN_ATTR = "data-vc-fpb-hidden";
function hideBadgeOverflow() {
    try {
        const containers = document.querySelectorAll(
            '[class*="profileBadges"], [class*="badgesContainer"], [class*="badgeList"], [class*="badges_"], [class*="Badges"]'
        );
        for (const c of Array.from(containers)) {
            for (const el of Array.from(c.querySelectorAll("*"))) {
                if (el.childElementCount > 0 || el.hasAttribute(HIDDEN_ATTR)) continue;
                if (!/^\+\s*\d+$/.test((el.textContent ?? "").trim())) continue;
                // On cache le plus grand parent qui ne contient que ce compteur
                let target: HTMLElement = el as HTMLElement;
                while (target.parentElement && target.parentElement !== c && target.parentElement.children.length === 1)
                    target = target.parentElement;
                target.setAttribute(HIDDEN_ATTR, "1");
                target.style.setProperty("display", "none", "important");
            }
        }
    } catch { /* ignore */ }
}

function showBadgeOverflow() {
    document.querySelectorAll(`[${HIDDEN_ATTR}]`).forEach(el => {
        el.removeAttribute(HIDDEN_ATTR);
        (el as HTMLElement).style.removeProperty("display");
    });
}

function place() {
    hideBadgeOverflow();
    try {
        if (!host) return;
        const bar =
            document.querySelector('[data-fullscreen] > [class*="bar_"] [class*="trailing_"]') ??
            document.querySelector('[class*="titleBar"] [class*="trailing_"]');
        if (!bar) return;

        const inbox = findInbox(bar);
        if (inbox) {
            if (host.parentElement !== bar || host.nextElementSibling !== inbox)
                bar.insertBefore(host, inbox);
        } else if (host.parentElement !== bar) {
            bar.appendChild(host);
        }
    } catch (e) {
        console.error("[fakeProfileButton] place failed", e);
    }
}

function schedulePlace() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(place);
}

export default definePlugin({
    name: "fakeProfileButton",
    description: "Bouton en haut à droite (à gauche de la boîte de réception) : liste de tous les badges ON/OFF + faux nom local. Utilise AllProfileBadges.",
    // Dans src/plugins, Vencord exige Devs.xxx (pas un objet).
    authors: [Devs.Ven],
    tags: ["Appearance", "Utility"],
    settings,

    flux: {
        CONNECTION_OPEN: () => applyName(),
        CURRENT_USER_UPDATE: () => applyName(),
        USER_UPDATE: () => applyName(),
    },

    start() {
        try {
            host = document.createElement("div");
            host.id = HOST_ID;
            host.className = "vc-fpb-host";

            root = createRoot(host);
            root.render(<FpButton />);

            place();
            observer = new MutationObserver(schedulePlace);
            observer.observe(document.body, { childList: true, subtree: true });

            applyName();
            timer = setInterval(applyName, 3000);
        } catch (e) {
            console.error("[fakeProfileButton] start failed", e);
        }
    },

    stop() {
        try {
            observer?.disconnect();
            cancelAnimationFrame(raf);
            if (timer) clearInterval(timer);
            root?.unmount();
            host?.remove();
            restoreName();
            restoreCreatedAt();
            showBadgeOverflow();
        } catch { /* ignore */ }
        observer = null;
        timer = null;
        root = null;
        host = null;
    },
});
