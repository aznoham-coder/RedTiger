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
import {
    CloudDownloadIcon,
    EyeIcon,
    GithubIcon,
    PaintbrushIcon,
    SearchIcon,
    StarFilled,
    StarOutlined
} from "@components/Icons";
import { Link } from "@components/Link";
import { Margins } from "@components/margins";
import { Paragraph } from "@components/Paragraph";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import type { LiveGithubTheme, LiveShopCatalogs } from "@shared/shop";
import { classNameFactory } from "@utils/css";
import { ReactDOM, Select, showToast, TextInput, useEffect, useMemo, useRef, useState } from "@webpack/common";

// Both catalogues are bundled so the shop keeps working without a network connection.
// The refresh button fetches newer versions from the repository when available.
import bundledBetterDiscordCatalog from "../../../../../themes/store.json";
import bundledGithubCatalog from "../../../../../themes/github-store.json";

const cl = classNameFactory("vc-shop-");

const BETTERDISCORD_URL = "https://betterdiscord.app/themes";

const BETTERDISCORD_CATALOG_URLS = [
    "https://raw.githubusercontent.com/aznoham-coder/RedTiger/main/themes/store.json",
    "https://cdn.jsdelivr.net/gh/aznoham-coder/RedTiger@main/themes/store.json"
];

const GITHUB_CATALOG_URLS = [
    "https://raw.githubusercontent.com/aznoham-coder/RedTiger/main/themes/github-store.json",
    "https://cdn.jsdelivr.net/gh/aznoham-coder/RedTiger@main/themes/github-store.json"
];

interface BetterDiscordTheme {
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

interface BetterDiscordCatalog {
    generatedAt: string;
    source: string;
    count: number;
    themes: BetterDiscordTheme[];
}

interface GithubTheme {
    id: string;
    name: string;
    description: string;
    author: string;
    repository: string;
    pageUrl: string;
    installUrl?: string;
    cssPath: string;
    branch: string;
    stars: number;
    forks: number;
    watchers: number;
    issues: number;
    language?: string;
    license?: string;
    tags: string[];
    thumbnail?: string;
    images?: string[];
    createdAt: number;
    updatedAt?: number;
    archived: boolean;
}

interface GithubCatalog {
    generatedAt: string;
    source: string;
    count: number;
    themes: GithubTheme[];
}

interface CatalogState {
    betterdiscord: BetterDiscordCatalog;
    github: GithubCatalog;
}

type ThemeSource = "betterdiscord" | "github";

interface ShopTheme {
    key: string;
    kind: ThemeSource;
    name: string;
    description: string;
    author: string;
    tags: string[];
    version?: string;
    language?: string;
    license?: string;
    installUrl?: string;
    pageUrl: string;
    images: string[];
    thumbnail?: string;
    downloads?: number;
    likes: number;
    stars?: number;
    forks?: number;
    watchers?: number;
    issues?: number;
    createdAt: number;
    updatedAt?: number;
    repository?: string;
    branch?: string;
}

type SortKey = "popular" | "likes" | "name" | "recent";

interface SortOption {
    label: string;
    value: SortKey;
    default?: boolean;
}

const BETTERDISCORD_SORT_OPTIONS: SortOption[] = [
    { label: "Les plus téléchargés", value: "popular", default: true },
    { label: "Les plus aimés", value: "likes" },
    { label: "Nom (A → Z)", value: "name" },
    { label: "Les plus récents", value: "recent" }
];

const GITHUB_SORT_OPTIONS: SortOption[] = [
    { label: "Les plus étoilés", value: "popular", default: true },
    { label: "Les plus forké", value: "likes" },
    { label: "Nom (A → Z)", value: "name" },
    { label: "Mis à jour récemment", value: "recent" }
];

const SOURCE_LABELS: Record<ThemeSource, string> = {
    betterdiscord: "BetterDiscord",
    github: "GitHub"
};

const LOCAL_CATALOG: CatalogState = {
    betterdiscord: bundledBetterDiscordCatalog as unknown as BetterDiscordCatalog,
    github: bundledGithubCatalog as unknown as GithubCatalog
};

function isBetterDiscordCatalog(value: unknown): value is BetterDiscordCatalog {
    if (!value || typeof value !== "object") return false;

    const candidate = value as Partial<BetterDiscordCatalog>;
    return Array.isArray(candidate.themes)
        && candidate.themes.length > 0
        && candidate.themes.every(theme =>
            !!theme
            && typeof theme.name === "string"
            && typeof theme.url === "string"
            && /^https:\/\/\S+\.css(?:\?\S*)?$/i.test(theme.url)
        );
}

function isGithubCatalog(value: unknown): value is GithubCatalog {
    if (!value || typeof value !== "object") return false;

    const candidate = value as Partial<GithubCatalog>;
    return Array.isArray(candidate.themes)
        && candidate.themes.length > 0
        && candidate.themes.every(theme =>
            !!theme
            && typeof theme.name === "string"
            && typeof theme.pageUrl === "string"
            && /^https:\/\/github\.com\/\S+$/i.test(theme.pageUrl)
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

function uniqueImages(images: Array<string | undefined>) {
    const seen = new Set<string>();
    const result: string[] = [];

    for (const image of images) {
        if (!image || !/^https?:\/\//i.test(image) || seen.has(image)) continue;
        seen.add(image);
        result.push(image);
    }

    return result;
}

function fromBetterDiscord(theme: BetterDiscordTheme): ShopTheme {
    const images = uniqueImages([theme.thumbnail]);

    return {
        key: `betterdiscord:${theme.id}`,
        kind: "betterdiscord",
        name: theme.name,
        description: theme.description,
        author: theme.author,
        tags: theme.tags ?? [],
        version: theme.version,
        installUrl: theme.url,
        pageUrl: `${BETTERDISCORD_URL}/${encodeURIComponent(theme.name)}`,
        images,
        thumbnail: images[0],
        downloads: theme.downloads,
        likes: theme.likes,
        createdAt: theme.createdAt
    };
}

function fromGithub(theme: GithubTheme): ShopTheme {
    const installUrl = theme.installUrl?.trim() || undefined;
    const images = uniqueImages([theme.thumbnail, ...(theme.images ?? [])]);

    return {
        key: `github:${theme.repository}`,
        kind: "github",
        name: theme.name,
        description: theme.description,
        author: theme.author || theme.repository.split("/")[0],
        tags: theme.tags ?? [],
        language: theme.language,
        license: theme.license,
        installUrl,
        pageUrl: theme.pageUrl,
        images,
        thumbnail: images[0],
        likes: theme.stars ?? 0,
        stars: theme.stars ?? 0,
        forks: theme.forks ?? 0,
        watchers: theme.watchers ?? 0,
        issues: theme.issues ?? 0,
        createdAt: theme.createdAt,
        updatedAt: theme.updatedAt,
        repository: theme.repository,
        branch: theme.branch
    };
}

const compactNumber = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });
const fullNumber = new Intl.NumberFormat("fr-FR");

function formatCount(value: number) {
    return compactNumber.format(value || 0);
}

function formatDate(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? "date inconnue"
        : date.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
}

function themeTimestamp(theme: ShopTheme) {
    return theme.updatedAt ?? theme.createdAt;
}

function toGithubTheme(live: LiveGithubTheme | GithubTheme, previous?: GithubTheme): GithubTheme {
    return {
        id: live.id,
        name: live.name,
        description: live.description,
        author: live.author,
        repository: live.repository,
        pageUrl: live.pageUrl,
        installUrl: previous?.installUrl ?? live.installUrl,
        cssPath: previous?.cssPath || live.cssPath || "",
        branch: live.branch || previous?.branch || "main",
        stars: live.stars,
        forks: live.forks,
        watchers: live.watchers,
        issues: live.issues,
        language: live.language ?? previous?.language,
        license: live.license ?? previous?.license,
        tags: live.tags?.length ? live.tags : previous?.tags ?? [],
        thumbnail: previous?.thumbnail ?? live.thumbnail,
        images: previous?.images?.length ? previous.images : live.images,
        createdAt: live.createdAt || previous?.createdAt || 0,
        updatedAt: live.updatedAt || previous?.updatedAt,
        archived: live.archived
    };
}

function mergeGithubCatalog(current: GithubCatalog, liveThemes: Array<LiveGithubTheme | GithubTheme>, generatedAt: number): GithubCatalog {
    const existing = new Map(current.themes.map(theme => [theme.repository.toLowerCase(), theme]));
    const merged = new Map(current.themes.map(theme => [theme.repository.toLowerCase(), theme] as const));

    for (const live of liveThemes) {
        const key = live.repository.toLowerCase();
        merged.set(key, toGithubTheme(live, existing.get(key)));
    }

    const themes = [...merged.values()].sort((a, b) => (b.stars ?? 0) - (a.stars ?? 0));

    return {
        generatedAt: new Date(generatedAt).toISOString(),
        source: "https://github.com/search?q=discord+theme&type=repositories",
        count: themes.length,
        themes
    };
}

async function fetchLiveCatalogs(force = false): Promise<LiveShopCatalogs | null> {
    if (typeof RedTigerNative === "undefined" || !RedTigerNative.shop) return null;

    try {
        return await RedTigerNative.shop.fetchCatalogs(force);
    } catch {
        return null;
    }
}

async function fetchGithubTheme(repository: string, branch?: string) {
    if (typeof RedTigerNative === "undefined" || !RedTigerNative.shop) return null;

    try {
        return await RedTigerNative.shop.fetchGithubTheme(repository, branch);
    } catch {
        return null;
    }
}

interface ShopCardProps {
    theme: ShopTheme;
    installed: boolean;
    favorite: boolean;
    resolving: boolean;
    onInstall: (theme: ShopTheme) => void;
    onUninstall: (theme: ShopTheme) => void;
    onPreview: (theme: ShopTheme) => void;
    onToggleFavorite: (theme: ShopTheme) => void;
}

function ShopCard({ theme, installed, favorite, resolving, onInstall, onUninstall, onPreview, onToggleFavorite }: ShopCardProps) {
    const hasImages = theme.images.length > 0;
    const isGithub = theme.kind === "github";
    const canResolveGithub = isGithub && !!theme.repository;
    const installDisabled = !installed && !theme.installUrl && !canResolveGithub;

    return (
        <article className={cl("card", installed && "card-installed")}>
            <button
                type="button"
                className={cl("thumb", !hasImages && "thumb-static")}
                onClick={() => hasImages && onPreview(theme)}
                aria-label={hasImages ? `Aperçu de ${theme.name}` : undefined}
                tabIndex={hasImages ? 0 : -1}
            >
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
                {hasImages && (
                    <span className={cl("thumb-hint")}>
                        <EyeIcon width={16} height={16} />
                        Aperçu
                    </span>
                )}
                {installed && <span className={cl("badge", "badge-installed")}>Installé</span>}
                <span className={cl("badge", "badge-source", `badge-source-${theme.kind}`)}>
                    {isGithub && <GithubIcon width={13} height={13} />}
                    {SOURCE_LABELS[theme.kind]}
                </span>
                <span
                    className={cl("badge", "badge-metric")}
                    title={isGithub
                        ? `${fullNumber.format(theme.stars ?? 0)} étoiles GitHub`
                        : `${fullNumber.format(theme.downloads ?? 0)} téléchargements`}
                >
                    {isGithub ? <StarFilled width={14} height={14} /> : <CloudDownloadIcon width={14} height={14} />}
                    {formatCount(isGithub ? theme.stars ?? 0 : theme.downloads ?? 0)}
                </span>
                {theme.images.length > 1 && (
                    <span className={cl("badge", "badge-preview")} title={`${theme.images.length} captures disponibles`}>
                        <EyeIcon width={13} height={13} />
                        {theme.images.length}
                    </span>
                )}
            </button>

            <div className={cl("body")}>
                <div className={cl("title-row")}>
                    <Heading tag="h3" className={cl("title")}>{theme.name}</Heading>
                    <div className={cl("title-side")}>
                        <button
                            type="button"
                            className={cl("fav", favorite && "fav-active")}
                            onClick={() => onToggleFavorite(theme)}
                            aria-label={favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
                            aria-pressed={favorite}
                            title={favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
                        >
                            {favorite ? <StarFilled width={16} height={16} /> : <StarOutlined width={16} height={16} />}
                        </button>
                        {isGithub
                            ? theme.language && <span className={cl("version")}>{theme.language}</span>
                            : theme.version && <span className={cl("version")}>v{theme.version}</span>}
                    </div>
                </div>

                <div className={cl("author")}>
                    par <strong>{theme.author || "Inconnu"}</strong>
                    <span className={cl("dot")}>·</span>
                    {isGithub
                        ? (
                            <>
                                <span title={`${fullNumber.format(theme.stars ?? 0)} étoiles GitHub`}>
                                    {formatCount(theme.stars ?? 0)} ★
                                </span>
                                {(theme.forks ?? 0) > 0 && (
                                    <>
                                        <span className={cl("dot")}>·</span>
                                        <span title={`${fullNumber.format(theme.forks ?? 0)} forks`}>
                                            {formatCount(theme.forks ?? 0)} forks
                                        </span>
                                    </>
                                )}
                            </>
                        )
                        : (
                            <span title={`${fullNumber.format(theme.likes)} mentions J'aime`}>
                                {formatCount(theme.likes)} ♥
                            </span>
                        )}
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
                        disabled={installDisabled || resolving}
                        title={installDisabled
                            ? "Aucun fichier CSS installable n'a été trouvé dans ce dépôt."
                            : canResolveGithub && !theme.installUrl
                                ? "RedTiger va chercher le fichier CSS du dépôt puis l'installer."
                                : undefined}
                        onClick={() => installed ? onUninstall(theme) : onInstall(theme)}
                    >
                        {installed ? "Supprimer" : resolving ? "Recherche…" : theme.installUrl || canResolveGithub ? "Installer" : "Indisponible"}
                    </Button>
                    {hasImages && (
                        <Button size="small" variant="secondary" onClick={() => onPreview(theme)}>
                            Aperçu
                        </Button>
                    )}
                    <LinkButton
                        size="small"
                        href={theme.pageUrl}
                        title={isGithub ? "Ouvrir le dépôt GitHub" : "Ouvrir la page du thème sur betterdiscord.app"}
                    >
                        {isGithub ? "GitHub" : "Détails"}
                    </LinkButton>
                </div>
            </div>
        </article>
    );
}

interface LightboxProps {
    theme: ShopTheme;
    index: number;
    installed: boolean;
    favorite: boolean;
    resolving: boolean;
    onIndex: (index: number) => void;
    onClose: () => void;
    onInstall: (theme: ShopTheme) => void;
    onUninstall: (theme: ShopTheme) => void;
    onToggleFavorite: (theme: ShopTheme) => void;
}

function Lightbox({ theme, index, installed, favorite, resolving, onIndex, onClose, onInstall, onUninstall, onToggleFavorite }: LightboxProps) {
    const { images } = theme;
    const total = images.length;

    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") {
                event.preventDefault();
                onClose();
            } else if (event.key === "ArrowRight" && total > 1) {
                event.preventDefault();
                onIndex((index + 1) % total);
            } else if (event.key === "ArrowLeft" && total > 1) {
                event.preventDefault();
                onIndex((index - 1 + total) % total);
            }
        }

        document.addEventListener("keydown", onKeyDown);
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";

        return () => {
            document.removeEventListener("keydown", onKeyDown);
            document.body.style.overflow = previousOverflow;
        };
    }, [index, total, onClose, onIndex]);

    if (total === 0) return null;

    const isGithub = theme.kind === "github";

    return ReactDOM.createPortal(
        <div
            className={cl("lightbox")}
            role="dialog"
            aria-modal="true"
            aria-label={`Aperçu de ${theme.name}`}
            onMouseDown={event => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <div className={cl("lightbox-panel")}>
                <div className={cl("lightbox-head")}>
                    <div className={cl("lightbox-heading")}>
                        <Heading tag="h2" className={cl("lightbox-title")}>{theme.name}</Heading>
                        <div className={cl("lightbox-sub")}>
                            par {theme.author || "Inconnu"}
                            <span className={cl("dot")}>·</span>
                            {SOURCE_LABELS[theme.kind]}
                            <span className={cl("dot")}>·</span>
                            {index + 1} / {total}
                        </div>
                    </div>
                    <div className={cl("lightbox-head-actions")}>
                        <button
                            type="button"
                            className={cl("lightbox-fav", favorite && "lightbox-fav-active")}
                            onClick={() => onToggleFavorite(theme)}
                            aria-label={favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
                            aria-pressed={favorite}
                            title={favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
                        >
                            {favorite ? <StarFilled width={20} height={20} /> : <StarOutlined width={20} height={20} />}
                        </button>
                        <button
                            type="button"
                            className={cl("lightbox-close")}
                            onClick={onClose}
                            aria-label="Fermer l'aperçu"
                            title="Fermer (Échap)"
                        >
                            ×
                        </button>
                    </div>
                </div>

                <div className={cl("lightbox-stage")}>
                    <div className={cl("lightbox-fallback")} aria-hidden>
                        <PaintbrushIcon width={48} height={48} />
                    </div>
                    <img
                        className={cl("lightbox-image")}
                        src={images[index]}
                        alt={`Aperçu ${index + 1} de ${theme.name}`}
                        onError={event => {
                            event.currentTarget.style.visibility = "hidden";
                        }}
                    />
                    {total > 1 && (
                        <button
                            type="button"
                            className={cl("lightbox-nav", "lightbox-prev")}
                            onClick={() => onIndex((index - 1 + total) % total)}
                            aria-label="Image précédente"
                            title="Image précédente (←)"
                        >
                            ‹
                        </button>
                    )}
                    {total > 1 && (
                        <button
                            type="button"
                            className={cl("lightbox-nav", "lightbox-next")}
                            onClick={() => onIndex((index + 1) % total)}
                            aria-label="Image suivante"
                            title="Image suivante (→)"
                        >
                            ›
                        </button>
                    )}
                </div>

                {total > 1 && (
                    <div className={cl("lightbox-thumbs")}>
                        {images.map((image, imageIndex) => (
                            <button
                                key={`${image}-${imageIndex}`}
                                type="button"
                                className={cl("lightbox-thumb", imageIndex === index && "lightbox-thumb-active")}
                                onClick={() => onIndex(imageIndex)}
                                aria-label={`Image ${imageIndex + 1}`}
                                aria-current={imageIndex === index}
                            >
                                <img src={image} alt="" loading="lazy" decoding="async" />
                            </button>
                        ))}
                    </div>
                )}

                <div className={cl("lightbox-foot")}>
                    <span className={cl("lightbox-hint")}>
                        {total > 1 ? "← → pour naviguer · Échap pour fermer" : "Échap pour fermer"}
                    </span>
                    <div className={cl("lightbox-actions")}>
                        {(theme.installUrl || ((theme.kind === "github") && theme.repository))
                            ? (
                                <Button
                                    size="small"
                                    variant={installed ? "dangerSecondary" : "primary"}
                                    disabled={resolving}
                                    onClick={() => installed ? onUninstall(theme) : onInstall(theme)}
                                >
                                    {installed ? "Supprimer" : resolving ? "Recherche…" : "Installer"}
                                </Button>
                            )
                            : (
                                <span className={cl("lightbox-unavailable")}>
                                    Aucun fichier CSS installable détecté
                                </span>
                            )}
                        <LinkButton size="small" href={theme.pageUrl}>
                            {isGithub ? "Ouvrir GitHub" : "Voir sur BetterDiscord"}
                        </LinkButton>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
}

const LIVE_REFRESH_INTERVAL = 60 * 60 * 1000;
let lastLiveRefreshAt = 0;

function ShopTab() {
    const settings = useSettings(["themeLinks", "shopFavorites", "shopRepos"]);

    const [catalog, setCatalog] = useState<CatalogState>(LOCAL_CATALOG);
    const [source, setSource] = useState<"all" | ThemeSource>("all");
    const [query, setQuery] = useState("");
    const [sort, setSort] = useState<SortKey>("popular");
    const [selectedTags, setSelectedTags] = useState<string[]>([]);
    const [onlyInstalled, setOnlyInstalled] = useState(false);
    const [onlyFavorites, setOnlyFavorites] = useState(false);
    const [manualUrl, setManualUrl] = useState("");
    const [manualRepo, setManualRepo] = useState("");
    const [addingRepo, setAddingRepo] = useState(false);
    const [resolvingKey, setResolvingKey] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [preview, setPreview] = useState<{ theme: ShopTheme; index: number; } | null>(null);
    const loadedRepos = useRef(new Set<string>());

    useEffect(() => {
        if (Date.now() - lastLiveRefreshAt < LIVE_REFRESH_INTERVAL) return;

        lastLiveRefreshAt = Date.now();
        void refresh(true);
    }, []);

    useEffect(() => {
        const repositories = (settings.shopRepos ?? []).filter(repository => !loadedRepos.current.has(repository.toLowerCase()));
        if (repositories.length === 0) return;

        for (const repository of repositories) {
            loadedRepos.current.add(repository.toLowerCase());
        }

        void (async () => {
            const themes: LiveGithubTheme[] = [];
            for (const repository of repositories) {
                const details = await fetchGithubTheme(repository);
                if (details?.theme) themes.push(details.theme);
            }

            if (themes.length > 0) {
                setCatalog(current => ({
                    ...current,
                    github: mergeGithubCatalog(current.github, themes, Date.now())
                }));
            }
        })();
    }, [settings.shopRepos]);

    const installedLinks = new Set(settings.themeLinks.map(normalizeLink));
    const favoriteKeys = new Set(settings.shopFavorites ?? []);
    const installedCount = settings.themeLinks.length;
    const favoriteCount = favoriteKeys.size;

    const allThemes = useMemo(() => [
        ...catalog.betterdiscord.themes.map(fromBetterDiscord),
        ...catalog.github.themes.map(fromGithub)
    ], [catalog]);

    const sourceThemes = useMemo(
        () => source === "all" ? allThemes : allThemes.filter(theme => theme.kind === source),
        [allThemes, source]
    );

    const betterDiscordCount = catalog.betterdiscord.themes.length;
    const githubCount = catalog.github.themes.length;
    const githubInstallableCount = useMemo(
        () => catalog.github.themes.filter(theme => !!theme.installUrl?.trim()).length,
        [catalog.github]
    );

    const tagOptions = useMemo(() => {
        const counts = new Map<string, number>();
        for (const theme of sourceThemes) {
            for (const tag of theme.tags) {
                counts.set(tag, (counts.get(tag) ?? 0) + 1);
            }
        }

        return [...counts.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .slice(0, 24);
    }, [sourceThemes]);

    const themes = useMemo(() => {
        const needle = query.trim().toLowerCase();

        const filtered = sourceThemes.filter(theme => {
            const isThemeInstalled = !!theme.installUrl && installedLinks.has(normalizeLink(theme.installUrl));
            const isFavorite = favoriteKeys.has(theme.key);
            if (onlyInstalled && !isThemeInstalled) return false;
            if (onlyFavorites && !isFavorite) return false;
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
                    if (source === "github") return (b.forks ?? 0) - (a.forks ?? 0) || (b.stars ?? 0) - (a.stars ?? 0);
                    return b.likes - a.likes || (b.downloads ?? 0) - (a.downloads ?? 0);
                case "name":
                    return a.name.localeCompare(b.name, "fr-FR");
                case "recent":
                    return themeTimestamp(b) - themeTimestamp(a);
                default:
                    if (source === "github") return (b.stars ?? 0) - (a.stars ?? 0);
                    return (b.downloads ?? b.stars ?? 0) - (a.downloads ?? a.stars ?? 0);
            }
        });
    }, [sourceThemes, query, sort, selectedTags, onlyInstalled, onlyFavorites, source, settings.themeLinks, settings.shopFavorites]);

    function isInstalled(theme: ShopTheme) {
        return !!theme.installUrl && installedLinks.has(normalizeLink(theme.installUrl));
    }

    function isFavorite(theme: ShopTheme) {
        return favoriteKeys.has(theme.key);
    }

    function toggleFavorite(theme: ShopTheme) {
        const current = settings.shopFavorites ?? [];
        const exists = current.includes(theme.key);
        settings.shopFavorites = exists
            ? current.filter(key => key !== theme.key)
            : [...current, theme.key];
        showToast({
            text: exists ? `« ${theme.name} » retiré des favoris.` : `« ${theme.name} » ajouté aux favoris.`,
            variant: "success"
        });
    }

    function updateGithubTheme(repository: string, patch: Partial<GithubTheme>) {
        setCatalog(current => ({
            ...current,
            github: {
                ...current.github,
                themes: current.github.themes.map(theme =>
                    theme.repository.toLowerCase() === repository.toLowerCase()
                        ? { ...theme, ...patch }
                        : theme
                )
            }
        }));
    }

    async function install(theme: ShopTheme) {
        if (isInstalled(theme)) return;

        let installUrl = theme.installUrl;

        if (!installUrl && theme.kind === "github" && theme.repository) {
            if (resolvingKey) return;

            setResolvingKey(theme.key);
            try {
                const resolved = typeof RedTigerNative === "undefined" || !RedTigerNative.shop
                    ? null
                    : await RedTigerNative.shop.resolveGithubCss(theme.repository, theme.branch);

                if (!resolved?.installUrl) {
                    showToast({
                        text: resolved?.error ?? "Aucun fichier CSS installable n'a été trouvé dans ce dépôt.",
                        variant: "critical"
                    });
                    return;
                }

                installUrl = resolved.installUrl;
                updateGithubTheme(theme.repository, {
                    installUrl,
                    cssPath: resolved.cssPath ?? "",
                    branch: resolved.branch ?? theme.branch
                });
            } catch {
                showToast({ text: "Impossible de vérifier ce dépôt pour le moment.", variant: "critical" });
                return;
            } finally {
                setResolvingKey(null);
            }
        }

        if (!installUrl) {
            showToast({ text: "Ce dépôt ne fournit aucun fichier CSS installable.", variant: "critical" });
            return;
        }

        if (installedLinks.has(normalizeLink(installUrl))) {
            showToast({ text: "Ce thème est déjà installé.", variant: "critical" });
            return;
        }

        settings.themeLinks = [...settings.themeLinks, installUrl];
        showToast({ text: `« ${theme.name} » a été installé et appliqué.`, variant: "success" });
    }

    function uninstall(theme: ShopTheme) {
        if (!theme.installUrl) return;

        const target = normalizeLink(theme.installUrl);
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

    async function addManualRepo() {
        const raw = manualRepo.trim();
        if (!raw || addingRepo) return;

        const repository = raw
            .replace(/^https?:\/\/github\.com\//i, "")
            .replace(/\.git$/i, "")
            .replace(/\/+$/, "");

        if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
            showToast({ text: "Format attendu : owner/repo ou https://github.com/owner/repo.", variant: "critical" });
            return;
        }

        setAddingRepo(true);
        try {
            const details = await fetchGithubTheme(repository);
            if (!details?.theme) {
                showToast({ text: "Dépôt GitHub introuvable ou limite de requêtes atteinte.", variant: "critical" });
                return;
            }

            const alreadyInCatalog = catalog.github.themes.some(theme => theme.repository.toLowerCase() === repository.toLowerCase());

            setCatalog(current => ({
                ...current,
                github: mergeGithubCatalog(current.github, [details.theme], Date.now())
            }));

            const currentRepos = settings.shopRepos ?? [];
            if (!currentRepos.some(value => value.toLowerCase() === repository.toLowerCase())) {
                settings.shopRepos = [...currentRepos, repository];
            }
            loadedRepos.current.add(repository.toLowerCase());

            setManualRepo("");
            setSource("github");

            showToast({
                text: alreadyInCatalog
                    ? `« ${details.theme.name} » est déjà dans la boutique.`
                    : details.theme.installUrl
                        ? `« ${details.theme.name} » a été ajouté à la boutique.`
                        : `« ${details.theme.name} » a été ajouté, mais aucun fichier CSS n'a été trouvé.`,
                variant: details.theme.installUrl ? "success" : "critical"
            });
        } finally {
            setAddingRepo(false);
        }
    }

    async function fetchCatalog<T>(urls: string[], validate: (value: unknown) => value is T): Promise<T | null> {
        for (const url of urls) {
            try {
                const response = await fetch(url, { cache: "no-store" });
                if (!response.ok) continue;

                const data = await response.json();
                if (validate(data)) return data;
            } catch {
                // Try the next mirror.
            }
        }

        return null;
    }

    async function refresh(silent = false) {
        if (refreshing) return;

        setRefreshing(true);
        if (!silent) setError(null);

        const live = await fetchLiveCatalogs(!silent);
        const errors: string[] = [...(live?.errors ?? [])];

        let betterdiscord = live?.betterdiscord ?? null;
        let githubThemes: Array<LiveGithubTheme | GithubTheme> | null = live?.github ?? null;
        let githubGeneratedAt = live?.fetchedAt ?? Date.now();

        if (!betterdiscord) {
            betterdiscord = await fetchCatalog(BETTERDISCORD_CATALOG_URLS, isBetterDiscordCatalog);
        }

        if (!githubThemes || githubThemes.length === 0) {
            const fallback = await fetchCatalog(GITHUB_CATALOG_URLS, isGithubCatalog);
            if (fallback) {
                githubThemes = fallback.themes;
                githubGeneratedAt = Date.parse(fallback.generatedAt) || Date.now();
            }
        }

        setRefreshing(false);

        if (!betterdiscord && (!githubThemes || githubThemes.length === 0)) {
            setError(errors.join(" · ") || "Impossible de joindre les catalogues en ligne.");
            if (!silent) {
                showToast({ text: "Impossible de rafraîchir les catalogues. Vérifie ta connexion.", variant: "critical" });
            }
            return;
        }

        setCatalog(current => ({
            betterdiscord: betterdiscord ?? current.betterdiscord,
            github: githubThemes && githubThemes.length > 0
                ? mergeGithubCatalog(current.github, githubThemes, githubGeneratedAt)
                : current.github
        }));

        lastLiveRefreshAt = Date.now();
        if (!silent) setError(errors.length > 0 ? errors.join(" · ") : null);

        if (!silent) {
            const parts = [
                betterdiscord && `${betterdiscord.themes.length} BetterDiscord`,
                githubThemes && githubThemes.length > 0 && `${githubThemes.length} GitHub`
            ].filter(Boolean);

            showToast({ text: `Catalogues mis à jour : ${parts.join(" et ")} thèmes.`, variant: "success" });
        }
    }

    function changeSource(nextSource: "all" | ThemeSource) {
        setSource(nextSource);
        setSelectedTags([]);
        setSort("popular");
    }

    function toggleTag(tag: string) {
        setSelectedTags(current => current.includes(tag)
            ? current.filter(value => value !== tag)
            : [...current, tag]);
    }

    function openPreview(theme: ShopTheme) {
        if (theme.images.length === 0) return;
        setPreview({ theme, index: 0 });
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
                                Parcours les catalogues <Link href={BETTERDISCORD_URL}>BetterDiscord</Link> et{" "}
                                <Link href="https://github.com/topics/discord-theme">GitHub</Link>, puis installe un thème
                                en un clic. Les thèmes sont ajoutés à tes thèmes en ligne et s'appliquent immédiatement.
                            </Paragraph>
                        </div>
                        <div className={cl("stats")}>
                            <span><strong>{allThemes.length}</strong> thèmes</span>
                            <span><strong>{installedCount}</strong> installés</span>
                            <span><strong>{favoriteCount}</strong> favoris</span>
                        </div>
                    </Flex>
                    <div className={cl("meta")}>
                        BetterDiscord : {betterDiscordCount} thèmes, catalogue du {formatDate(catalog.betterdiscord.generatedAt)}
                        {" · "}
                        GitHub : {githubCount} thèmes ({githubInstallableCount} installables), catalogue du {formatDate(catalog.github.generatedAt)}
                    </div>
                </Card>

                <div className={cl("source-bar")}>
                    <span className={cl("source-label")}>Source</span>
                    <button
                        type="button"
                        className={cl("chip", "chip-source", source === "all" && "chip-active")}
                        onClick={() => changeSource("all")}
                    >
                        Tout
                        <span className={cl("chip-count")}>{allThemes.length}</span>
                    </button>
                    <button
                        type="button"
                        className={cl("chip", "chip-source", source === "betterdiscord" && "chip-active")}
                        onClick={() => changeSource("betterdiscord")}
                    >
                        <PaintbrushIcon width={14} height={14} />
                        BetterDiscord
                        <span className={cl("chip-count")}>{betterDiscordCount}</span>
                    </button>
                    <button
                        type="button"
                        className={cl("chip", "chip-source", source === "github" && "chip-active")}
                        onClick={() => changeSource("github")}
                    >
                        <GithubIcon width={14} height={14} />
                        GitHub
                        <span className={cl("chip-count")}>{githubCount}</span>
                    </button>
                </div>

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
                        options={source === "github" ? GITHUB_SORT_OPTIONS : BETTERDISCORD_SORT_OPTIONS}
                        closeOnSelect
                        select={value => setSort(value)}
                        isSelected={value => value === sort}
                        serialize={value => String(value)}
                    />
                    <Button size="small" variant="secondary" disabled={refreshing} onClick={() => refresh()}>
                        {refreshing ? "Rafraîchissement…" : "Rafraîchir"}
                    </Button>
                </div>

                <div className={cl("chips")}>
                    <button
                        type="button"
                        className={cl("chip", selectedTags.length === 0 && !onlyInstalled && !onlyFavorites && "chip-active")}
                        onClick={() => { setSelectedTags([]); setOnlyInstalled(false); setOnlyFavorites(false); }}
                    >
                        Tous
                    </button>
                    <button
                        type="button"
                        className={cl("chip", "chip-favorites", onlyFavorites && "chip-active")}
                        onClick={() => setOnlyFavorites(value => !value)}
                        aria-pressed={onlyFavorites}
                    >
                        <StarFilled width={13} height={13} />
                        Favoris
                        <span className={cl("chip-count")}>{favoriteCount}</span>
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
                    <span>
                        {themes.length} thème{themes.length > 1 ? "s" : ""} affiché{themes.length > 1 ? "s" : ""}
                        {source !== "all" && ` · ${SOURCE_LABELS[source]}`}
                    </span>
                    {(selectedTags.length > 0 || onlyInstalled || onlyFavorites) && (
                        <button
                            type="button"
                            className={cl("clear-filters")}
                            onClick={() => { setSelectedTags([]); setOnlyInstalled(false); setOnlyFavorites(false); }}
                        >
                            Effacer les filtres
                        </button>
                    )}
                </div>

                {error && (
                    <Card variant="danger" defaultPadding>
                        <strong>Catalogue en ligne indisponible.</strong> Les catalogues embarqués restent utilisables. Détail : {error}
                    </Card>
                )}

                {themes.length === 0
                    ? (
                        <Card defaultPadding>
                            <Paragraph>
                                {onlyFavorites
                                    ? "Aucun favori ne correspond à ta recherche. Clique sur l'étoile d'un thème pour l'enregistrer ici."
                                    : "Aucun thème ne correspond à ta recherche."}
                            </Paragraph>
                        </Card>
                    )
                    : (
                        <div className={cl("grid")}>
                            {themes.map(theme => (
                                <ShopCard
                                    key={theme.key}
                                    theme={theme}
                                    installed={isInstalled(theme)}
                                    favorite={isFavorite(theme)}
                                    resolving={resolvingKey === theme.key}
                                    onInstall={install}
                                    onUninstall={uninstall}
                                    onPreview={openPreview}
                                    onToggleFavorite={toggleFavorite}
                                />
                            ))}
                        </div>
                    )}

                <Card className={cl("manual")} defaultPadding>
                    <Heading className={Margins.bottom8}>Ajouter un thème manuellement</Heading>
                    <Paragraph className={Margins.bottom8}>
                        Colle un lien direct vers un fichier <code>.css</code> (GitHub raw, jsDelivr, GitHub Pages, etc.).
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

                    <Heading className={Margins.bottom8}>Ajouter un dépôt GitHub</Heading>
                    <Paragraph className={Margins.bottom8}>
                        Tu viens de publier un thème sur GitHub ? Ajoute son dépôt pour qu'il apparaisse dans la boutique,
                        même s'il n'est pas encore indexé par la recherche GitHub.
                    </Paragraph>
                    <div className={cl("manual-row")}>
                        <TextInput
                            className={cl("manual-input")}
                            type="text"
                            value={manualRepo}
                            onChange={setManualRepo}
                            placeholder="owner/repo ou https://github.com/owner/repo"
                            spellCheck={false}
                            onKeyDown={event => {
                                if (event.key === "Enter") void addManualRepo();
                            }}
                        />
                        <Button size="small" disabled={!manualRepo.trim() || addingRepo} onClick={() => void addManualRepo()}>
                            {addingRepo ? "Ajout…" : "Ajouter le dépôt"}
                        </Button>
                    </div>
                </Card>
            </Flex>

            {preview && (
                <Lightbox
                    theme={preview.theme}
                    index={Math.min(preview.index, preview.theme.images.length - 1)}
                    installed={isInstalled(preview.theme)}
                    favorite={isFavorite(preview.theme)}
                    resolving={resolvingKey === preview.theme.key}
                    onIndex={index => setPreview(current => current && { ...current, index })}
                    onClose={() => setPreview(null)}
                    onInstall={install}
                    onUninstall={uninstall}
                    onToggleFavorite={toggleFavorite}
                />
            )}
        </SettingsTab>
    );
}

export default wrapTab(ShopTab, "Boutique");
