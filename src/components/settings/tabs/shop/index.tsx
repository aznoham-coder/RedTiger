/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { useSettings } from "@api/Settings";
import { Button, LinkButton } from "@components/Button";
import { Card } from "@components/Card";
import { Flex } from "@components/Flex";
import { Heading } from "@components/Heading";
import { CloudDownloadIcon, PaintbrushIcon, SearchIcon } from "@components/Icons";
import { Link } from "@components/Link";
import { Margins } from "@components/margins";
import { Paragraph } from "@components/Paragraph";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { classNameFactory } from "@utils/css";
import { React, Select, showToast, TextInput, useMemo, useState } from "@webpack/common";

// The catalogue is bundled so the shop is usable even without a network connection.
// The refresh button fetches a newer version from the repository when available.
import bundledCatalog from "../../../../../themes/store.json";

const cl = classNameFactory("vc-shop-");

const CATALOG_URLS = [
    "https://raw.githubusercontent.com/aznoham-coder/RedTiger/main/themes/store.json",
    "https://cdn.jsdelivr.net/gh/aznoham-coder/RedTiger@main/themes/store.json"
];

const BETTERDISCORD_URL = "https://betterdiscord.app/themes";

interface ShopTheme {
    id: number;
    name: string;
    description: string;
    author: string;
    downloads: number;
    likes: number;
    tags: string[];
    version: string;
    url: string;
    source?: string;
    thumbnail?: string;
    createdAt: number;
}

interface ShopCatalog {
    generatedAt: string;
    source: string;
    count: number;
    themes: ShopTheme[];
}

type SortKey = "downloads" | "likes" | "name" | "recent";

const SORT_OPTIONS: Array<{ label: string; value: SortKey; default?: boolean; }> = [
    { label: "Les plus téléchargés", value: "downloads", default: true },
    { label: "Les plus aimés", value: "likes" },
    { label: "Nom (A → Z)", value: "name" },
    { label: "Les plus récents", value: "recent" }
];

const LOCAL_CATALOG = bundledCatalog as unknown as ShopCatalog;

function isCatalog(value: unknown): value is ShopCatalog {
    if (!value || typeof value !== "object") return false;

    const candidate = value as Partial<ShopCatalog>;
    return Array.isArray(candidate.themes)
        && candidate.themes.length > 0
        && candidate.themes.every(theme =>
            !!theme
            && typeof theme.name === "string"
            && typeof theme.url === "string"
            && /^https:\/\/\S+\.css(?:\?\S*)?$/i.test(theme.url)
        );
}

function normalizeLink(link: string) {
    return link.trim().replace(/^@(?:dark|light)\s+/i, "").replace(/\/+$/, "");
}

function isThemeUrl(value: string) {
    if (!/^https?:\/\/\S+$/i.test(value)) return false;

    try {
        const url = new URL(value);
        return /\.css$/i.test(url.pathname);
    } catch {
        return false;
    }
}

const compactNumber = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });
const fullNumber = new Intl.NumberFormat("fr-FR");

function formatCount(value: number) {
    return compactNumber.format(value || 0);
}

function formatDate(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "date inconnue" : date.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
}

interface ShopCardProps {
    theme: ShopTheme;
    installed: boolean;
    onInstall: (theme: ShopTheme) => void;
    onUninstall: (theme: ShopTheme) => void;
}

function ShopCard({ theme, installed, onInstall, onUninstall }: ShopCardProps) {
    return (
        <article className={cl("card", installed && "card-installed")}>
            <div className={cl("thumb")}>
                <div className={cl("thumb-fallback")} aria-hidden>
                    <PaintbrushIcon width={32} height={32} />
                </div>
                {theme.thumbnail && (
                    <img
                        className={cl("thumb-image")}
                        src={theme.thumbnail}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onError={event => {
                            event.currentTarget.style.visibility = "hidden";
                        }}
                    />
                )}
                {installed && <span className={cl("badge", "badge-installed")}>Installé</span>}
                <span className={cl("badge", "badge-downloads")} title={`${fullNumber.format(theme.downloads)} téléchargements`}>
                    <CloudDownloadIcon width={14} height={14} />
                    {formatCount(theme.downloads)}
                </span>
            </div>

            <div className={cl("body")}>
                <div className={cl("title-row")}>
                    <Heading tag="h3" className={cl("title")}>{theme.name}</Heading>
                    {theme.version && <span className={cl("version")}>v{theme.version}</span>}
                </div>

                <div className={cl("author")}>
                    par <strong>{theme.author || "Inconnu"}</strong>
                    <span className={cl("dot")}>·</span>
                    <span title={`${fullNumber.format(theme.likes)} mentions J'aime`}>{formatCount(theme.likes)} ♥</span>
                </div>

                <Paragraph className={cl("description")}>{theme.description || "Aucune description fournie."}</Paragraph>

                {theme.tags.length > 0 && (
                    <div className={cl("tags")}>
                        {theme.tags.slice(0, 5).map(tag => (
                            <span key={tag} className={cl("tag")}>{tag}</span>
                        ))}
                    </div>
                )}

                <div className={cl("actions")}>
                    <Button
                        size="small"
                        variant={installed ? "dangerSecondary" : "primary"}
                        onClick={() => installed ? onUninstall(theme) : onInstall(theme)}
                    >
                        {installed ? "Supprimer" : "Installer"}
                    </Button>
                    <LinkButton
                        size="small"
                        href={`${BETTERDISCORD_URL}/${encodeURIComponent(theme.name)}`}
                        title="Ouvrir la page du thème sur betterdiscord.app"
                    >
                        Détails
                    </LinkButton>
                </div>
            </div>
        </article>
    );
}

function ShopTab() {
    const settings = useSettings(["themeLinks"]);

    const [catalog, setCatalog] = useState<ShopCatalog>(LOCAL_CATALOG);
    const [query, setQuery] = useState("");
    const [sort, setSort] = useState<SortKey>("downloads");
    const [selectedTags, setSelectedTags] = useState<string[]>([]);
    const [onlyInstalled, setOnlyInstalled] = useState(false);
    const [manualUrl, setManualUrl] = useState("");
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const installedLinks = new Set(settings.themeLinks.map(normalizeLink));
    const installedCount = settings.themeLinks.length;

    const tagOptions = useMemo(() => {
        const counts = new Map<string, number>();
        for (const theme of catalog.themes) {
            for (const tag of theme.tags) {
                counts.set(tag, (counts.get(tag) ?? 0) + 1);
            }
        }

        return [...counts.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .slice(0, 24);
    }, [catalog]);

    const themes = useMemo(() => {
        const needle = query.trim().toLowerCase();

        const filtered = catalog.themes.filter(theme => {
            const isThemeInstalled = installedLinks.has(normalizeLink(theme.url));
            if (onlyInstalled && !isThemeInstalled) return false;
            if (selectedTags.length > 0 && !selectedTags.every(tag => theme.tags.includes(tag))) return false;
            if (!needle) return true;

            return theme.name.toLowerCase().includes(needle)
                || theme.author.toLowerCase().includes(needle)
                || theme.description.toLowerCase().includes(needle)
                || theme.tags.some(tag => tag.toLowerCase().includes(needle));
        });

        return filtered.sort((a, b) => {
            switch (sort) {
                case "likes":
                    return b.likes - a.likes || b.downloads - a.downloads;
                case "name":
                    return a.name.localeCompare(b.name, "fr-FR");
                case "recent":
                    return b.createdAt - a.createdAt;
                default:
                    return b.downloads - a.downloads;
            }
        });
    }, [catalog, query, sort, selectedTags, onlyInstalled, settings.themeLinks]);

    function install(theme: ShopTheme) {
        if (installedLinks.has(normalizeLink(theme.url))) return;

        settings.themeLinks = [...settings.themeLinks, theme.url];
        showToast({ text: `« ${theme.name} » a été installé et appliqué.`, variant: "success" });
    }

    function uninstall(theme: ShopTheme) {
        const target = normalizeLink(theme.url);
        const next = settings.themeLinks.filter(link => normalizeLink(link) !== target);

        if (next.length === settings.themeLinks.length) return;

        settings.themeLinks = next;
        showToast({ text: `« ${theme.name} » a été supprimé.`, variant: "success" });
    }

    function addManual() {
        const value = manualUrl.trim();
        if (!value) return;

        if (!isThemeUrl(value)) {
            showToast({ text: "Lien invalide : utilise un lien direct vers un fichier .css.", variant: "critical" });
            return;
        }

        if (installedLinks.has(normalizeLink(value))) {
            showToast({ text: "Ce thème est déjà installé.", variant: "critical" });
            return;
        }

        settings.themeLinks = [...settings.themeLinks, value];
        setManualUrl("");
        showToast({ text: "Thème ajouté et appliqué.", variant: "success" });
    }

    async function refresh() {
        if (refreshing) return;

        setRefreshing(true);
        setError(null);

        let lastError: unknown;
        for (const url of CATALOG_URLS) {
            try {
                const response = await fetch(url, { cache: "no-store" });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);

                const data = await response.json();
                if (!isCatalog(data)) throw new Error("Catalogue invalide");

                setCatalog(data);
                setRefreshing(false);
                showToast({ text: `Catalogue mis à jour : ${data.themes.length} thèmes.`, variant: "success" });
                return;
            } catch (e) {
                lastError = e;
            }
        }

        setRefreshing(false);
        setError(String(lastError ?? "Erreur inconnue"));
        showToast({ text: "Impossible de rafraîchir le catalogue. Vérifie ta connexion.", variant: "critical" });
    }

    function toggleTag(tag: string) {
        setSelectedTags(current => current.includes(tag)
            ? current.filter(value => value !== tag)
            : [...current, tag]);
    }

    if (IS_USERSCRIPT) {
        return (
            <SettingsTab>
                <Card variant="danger">
                    <Heading className={Margins.bottom8}>La Boutique n'est pas disponible sur la version Userscript</Heading>
                    <Paragraph>
                        Installe les thèmes manuellement avec l'extension <Link href="https://addons.mozilla.org/firefox/addon/styl-us/">Stylus</Link>.
                    </Paragraph>
                </Card>
            </SettingsTab>
        );
    }

    return (
        <SettingsTab>
            <Flex flexDirection="column" gap="1em">
                <Card>
                    <Flex justifyContent="space-between" alignItems="center" flexWrap="wrap" gap="1em">
                        <div>
                            <Heading className={Margins.bottom8}>Boutique de thèmes</Heading>
                            <Paragraph>
                                Parcours le catalogue de <Link href={BETTERDISCORD_URL}>betterdiscord.app</Link> et installe
                                un thème en un clic. Les thèmes sont ajoutés à tes thèmes en ligne et s'appliquent immédiatement.
                            </Paragraph>
                        </div>
                        <div className={cl("stats")}>
                            <span><strong>{catalog.themes.length}</strong> thèmes</span>
                            <span><strong>{installedCount}</strong> installés</span>
                        </div>
                    </Flex>
                    <div className={cl("meta")}>
                        Catalogue du {formatDate(catalog.generatedAt)} · les liens pointent vers des fichiers CSS épinglés à un commit.
                    </div>
                </Card>

                <div className={cl("toolbar")}>
                    <TextInput
                        className={cl("search")}
                        type="text"
                        value={query}
                        onChange={setQuery}
                        placeholder="Rechercher un thème, un auteur ou un tag…"
                        prefixElement={<SearchIcon width={16} height={16} />}
                        spellCheck={false}
                    />
                    <Select
                        className={cl("sort")}
                        placeholder="Trier par"
                        options={SORT_OPTIONS}
                        closeOnSelect
                        select={value => setSort(value)}
                        isSelected={value => value === sort}
                        serialize={value => String(value)}
                    />
                    <Button size="small" variant="secondary" disabled={refreshing} onClick={refresh}>
                        {refreshing ? "Rafraîchissement…" : "Rafraîchir"}
                    </Button>
                </div>

                <div className={cl("chips")}>
                    <button
                        type="button"
                        className={cl("chip", selectedTags.length === 0 && !onlyInstalled && "chip-active")}
                        onClick={() => { setSelectedTags([]); setOnlyInstalled(false); }}
                    >
                        Tous
                    </button>
                    <button
                        type="button"
                        className={cl("chip", "chip-installed", onlyInstalled && "chip-active")}
                        onClick={() => setOnlyInstalled(value => !value)}
                    >
                        Installés uniquement
                    </button>
                    {tagOptions.map(([tag, count]) => (
                        <button
                            key={tag}
                            type="button"
                            className={cl("chip", selectedTags.includes(tag) && "chip-active")}
                            onClick={() => toggleTag(tag)}
                        >
                            {tag}
                            <span className={cl("chip-count")}>{count}</span>
                        </button>
                    ))}
                </div>

                <div className={cl("result-bar")}>
                    <span>{themes.length} thème{themes.length > 1 ? "s" : ""} affiché{themes.length > 1 ? "s" : ""}</span>
                    {selectedTags.length > 0 && (
                        <button type="button" className={cl("clear-filters")} onClick={() => setSelectedTags([])}>
                            Effacer les filtres
                        </button>
                    )}
                </div>

                {error && (
                    <Card variant="danger" defaultPadding>
                        <strong>Catalogue en ligne indisponible.</strong> Le catalogue embarqué reste utilisable. Détail : {error}
                    </Card>
                )}

                {themes.length === 0
                    ? (
                        <Card defaultPadding>
                            <Paragraph>Aucun thème ne correspond à ta recherche.</Paragraph>
                        </Card>
                    )
                    : (
                        <div className={cl("grid")}>
                            {themes.map(theme => (
                                <ShopCard
                                    key={`${theme.id}-${theme.name}`}
                                    theme={theme}
                                    installed={installedLinks.has(normalizeLink(theme.url))}
                                    onInstall={install}
                                    onUninstall={uninstall}
                                />
                            ))}
                        </div>
                    )}

                <Card className={cl("manual")} defaultPadding>
                    <Heading className={Margins.bottom8}>Ajouter un thème manuellement</Heading>
                    <Paragraph className={Margins.bottom8}>
                        Colle un lien direct vers un fichier <code>.css</code> (GitHub raw, GitHub Pages, etc.).
                    </Paragraph>
                    <div className={cl("manual-row")}>
                        <TextInput
                            className={cl("manual-input")}
                            type="text"
                            value={manualUrl}
                            onChange={setManualUrl}
                            placeholder="https://exemple.com/mon-theme.theme.css"
                            spellCheck={false}
                            onKeyDown={event => {
                                if (event.key === "Enter") addManual();
                            }}
                        />
                        <Button size="small" disabled={!manualUrl.trim()} onClick={addManual}>Ajouter</Button>
                    </div>
                </Card>
            </Flex>
        </SettingsTab>
    );
}

export default wrapTab(ShopTab, "Boutique");
