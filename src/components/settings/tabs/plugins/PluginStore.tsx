/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "../shop/styles.css";
import "./PluginStore.css";

import { isExternalPluginEnabled, reloadExternalPlugin, startExternalPlugin, stopExternalPlugin, toggleExternalPlugin } from "@api/ExternalPlugins";
import { useSettings } from "@api/Settings";
import { Button, LinkButton } from "@components/Button";
import { Heading } from "@components/Heading";
import { CloudDownloadIcon, EyeIcon, GithubIcon, PluginsIcon, StarFilled, StarOutlined } from "@components/Icons";
import { Margins } from "@components/margins";
import { Paragraph } from "@components/Paragraph";
import { githubAvatarUrl, githubRepoFromUrl, githubThumbnailUrl } from "@shared/plugins";
import type { ExternalPluginUpdateInfo, InstalledExternalPluginMeta, LiveBetterDiscordPlugin, LivePluginCatalog } from "@shared/plugins";
import { classNameFactory } from "@utils/css";
import { classes } from "@utils/misc";
import { ReactDOM, Select, showToast, TextInput, useEffect, useMemo, useState } from "@webpack/common";

import bundledCatalog from "../../../../../themes/plugin-store.json";

const cl = classNameFactory("vc-shop-");
const storeCl = classNameFactory("vc-plugin-store-");

type SortKey = "popular" | "likes" | "name" | "recent";

const SORT_OPTIONS = [
    { label: "Les plus téléchargés", value: "popular", default: true },
    { label: "Les plus aimés", value: "likes" },
    { label: "Nom (A → Z)", value: "name" },
    { label: "Les plus récents", value: "recent" }
];

const LOCAL_CATALOG = bundledCatalog as unknown as LivePluginCatalog;

const compactNumber = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });
const fullNumber = new Intl.NumberFormat("fr-FR");

function formatCount(value: number) {
    return compactNumber.format(value || 0);
}

function isCatalog(value: unknown): value is LivePluginCatalog {
    if (!value || typeof value !== "object") return false;
    const candidate = value as Partial<LivePluginCatalog>;
    return Array.isArray(candidate.plugins)
        && candidate.plugins.length > 0
        && candidate.plugins.every(plugin =>
            !!plugin && typeof plugin.name === "string" && typeof plugin.url === "string"
        );
}

function pageUrl(plugin: LiveBetterDiscordPlugin) {
    return `https://betterdiscord.app/plugin/${encodeURIComponent(plugin.name)}`;
}

async function fetchCatalog(force = false): Promise<LivePluginCatalog | null> {
    if (typeof RedTigerNative === "undefined" || !RedTigerNative.pluginShop) return null;

    try {
        const catalog = await RedTigerNative.pluginShop.fetchCatalog(force);
        return isCatalog(catalog) ? catalog : null;
    } catch {
        return null;
    }
}

async function listInstalled(): Promise<InstalledExternalPluginMeta[]> {
    if (typeof RedTigerNative === "undefined" || !RedTigerNative.pluginShop) return [];

    try {
        return await RedTigerNative.pluginShop.listInstalled();
    } catch {
        return [];
    }
}

function matchingInstalled(plugin: LiveBetterDiscordPlugin, installed: InstalledExternalPluginMeta[]) {
    const name = plugin.name.trim().toLowerCase();
    return installed.find(entry => entry.name.trim().toLowerCase() === name);
}

/**
 * Turns an installed plugin into a shop-shaped entry so the "Mes plugins" view
 * can reuse the exact same card design as the BetterDiscord store.
 */
function installedAsPlugin(entry: InstalledExternalPluginMeta, catalog: LivePluginCatalog): LiveBetterDiscordPlugin {
    const match = catalog.plugins.find(plugin => plugin.name.trim().toLowerCase() === entry.name.trim().toLowerCase());

    if (match) {
        return {
            ...match,
            version: entry.version || match.version,
            description: entry.description || match.description,
            author: entry.author || match.author
        };
    }

    return {
        id: -1,
        name: entry.name,
        description: entry.description || "Plugin BetterDiscord installé.",
        author: entry.author || "Auteur inconnu",
        downloads: 0,
        likes: 0,
        tags: [],
        version: entry.version,
        url: entry.sourceUrl ?? "",
        source: entry.sourceUrl,
        thumbnail: entry.thumbnail ?? githubThumbnailUrl(entry.sourceUrl),
        createdAt: 0
    };
}

interface InstalledPluginCardProps {
    entry: InstalledExternalPluginMeta;
    display: LiveBetterDiscordPlugin;
    update?: ExternalPluginUpdateInfo;
    enabled: boolean;
    busy: string | null;
    onUpdate(): void;
    onToggle(): void;
    onReload(): void;
    onRemove(): void;
}

function InstalledPluginCard({ entry, display, update, enabled, busy, onUpdate, onToggle, onReload, onRemove }: InstalledPluginCardProps) {
    const updating = busy === `update:${entry.fileName}`;
    const reloading = busy === `reload:${entry.fileName}`;
    const anyBusy = busy !== null;

    const github = githubRepoFromUrl(entry.sourceUrl);
    const thumbnail = display.thumbnail ?? entry.thumbnail ?? githubThumbnailUrl(entry.sourceUrl);
    const avatar = githubAvatarUrl(entry.sourceUrl);

    return (
        <article className={cl("card", "card-installed")}>
            <div className={cl("thumb", "thumb-static")}>
                <div className={cl("thumb-fallback")} aria-hidden>
                    <PluginsIcon width={32} height={32} />
                </div>
                {thumbnail && (
                    <img
                        className={cl("thumb-image")}
                        src={thumbnail}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onError={event => {
                            const img = event.currentTarget;
                            if (avatar && img.dataset.fallback !== "1" && img.src !== avatar) {
                                img.dataset.fallback = "1";
                                img.src = avatar;
                                return;
                            }
                            img.style.visibility = "hidden";
                        }}
                    />
                )}
                <span className={cl("badge", "badge-installed")}>Installé</span>
                {update?.updateAvailable && (
                    <span className={cl("badge", "badge-update")}>Mise à jour dispo</span>
                )}
                {github ? (
                    <span className={cl("badge", "badge-source", "badge-source-github")}>
                        <GithubIcon width={13} height={13} />
                        GitHub
                    </span>
                ) : (
                    <span className={cl("badge", "badge-source", "badge-source-betterdiscord")}>
                        <PluginsIcon width={13} height={13} />
                        BetterDiscord
                    </span>
                )}
                {display.downloads > 0 && (
                    <span className={cl("badge", "badge-metric")} title={`${fullNumber.format(display.downloads)} téléchargements`}>
                        <CloudDownloadIcon width={14} height={14} />
                        {formatCount(display.downloads)}
                    </span>
                )}
            </div>

            <div className={cl("body")}>
                <div className={cl("title-row")}>
                    <Heading tag="h3" className={cl("title")}>{display.name}</Heading>
                    <div className={cl("title-side")}>
                        {display.version && <span className={cl("version")}>v{display.version}</span>}
                    </div>
                </div>

                <div className={cl("author")}>
                    par <strong>{display.author || "Inconnu"}</strong>
                    <span className={cl("dot")}>·</span>
                    <span className={storeCl("installed-file")}>{entry.fileName}</span>
                </div>

                <Paragraph className={cl("description")}>{display.description || "Aucune description fournie."}</Paragraph>

                {display.tags.length > 0 && (
                    <div className={cl("tags")}>
                        {display.tags.slice(0, 5).map(tag => (
                            <span key={tag} className={cl("tag")}>{tag}</span>
                        ))}
                    </div>
                )}

                {update?.error && !update.checked && (
                    <span className={storeCl("installed-warning")}>{update.error}</span>
                )}

                {update?.updateAvailable && (
                    <span className={storeCl("update-tag")}>
                        v{entry.version || "?"} → v{update.latestVersion}
                    </span>
                )}

                <div className={cl("actions")} style={{ flexWrap: "wrap", justifyContent: "flex-start" }}>
                    {update?.updateAvailable && (
                        <Button size="small" variant="primary" disabled={updating || anyBusy} onClick={onUpdate}>
                            {updating ? "Mise à jour…" : "Mettre à jour"}
                        </Button>
                    )}
                    <Button
                        size="small"
                        variant={enabled ? "secondary" : "primary"}
                        disabled={anyBusy}
                        onClick={onToggle}
                    >
                        {enabled ? "Désactiver" : "Activer"}
                    </Button>
                    {enabled && (
                        <Button size="small" variant="secondary" disabled={reloading || anyBusy} onClick={onReload}>
                            {reloading ? "Rechargement…" : "Recharger"}
                        </Button>
                    )}
                    <Button size="small" variant="dangerSecondary" disabled={anyBusy} onClick={onRemove}>
                        Supprimer
                    </Button>
                </div>
            </div>
        </article>
    );
}

interface PluginStoreProps {
    onCount?: (count: number) => void;
    /** Only render the installed BetterDiscord plugins (used by the "Mes plugins" view). */
    installedOnly?: boolean;
}

export function PluginStore({ onCount, installedOnly = false }: PluginStoreProps) {
    const settings = useSettings(["pluginShopFavorites", "externalPlugins.*"]);

    const [catalog, setCatalog] = useState<LivePluginCatalog>(LOCAL_CATALOG);
    const [installed, setInstalled] = useState<InstalledExternalPluginMeta[]>([]);
    const [query, setQuery] = useState("");
    const [sort, setSort] = useState<SortKey>("popular");
    const [selectedTags, setSelectedTags] = useState<string[]>([]);
    const [onlyInstalled, setOnlyInstalled] = useState(false);
    const [onlyFavorites, setOnlyFavorites] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [preview, setPreview] = useState<LiveBetterDiscordPlugin | null>(null);
    const [updates, setUpdates] = useState<Record<string, ExternalPluginUpdateInfo>>({});
    const [checkingUpdates, setCheckingUpdates] = useState(false);

    const favoriteKeys = new Set(settings.pluginShopFavorites ?? []);

    async function refreshInstalled() {
        setInstalled(await listInstalled());
    }

    async function checkUpdates(force = false) {
        if (checkingUpdates) return;
        if (typeof RedTigerNative === "undefined" || !RedTigerNative.pluginShop) return;

        setCheckingUpdates(true);
        try {
            const results = await RedTigerNative.pluginShop.checkUpdates(force);
            const map: Record<string, ExternalPluginUpdateInfo> = {};
            for (const info of results ?? []) map[info.fileName] = info;
            setUpdates(map);

            if (force) {
                const count = (results ?? []).filter(info => info.updateAvailable).length;
                const unknown = (results ?? []).filter(info => !info.checked).length;
                showToast({
                    text: count > 0
                        ? `${count} mise${count > 1 ? "s" : ""} à jour disponible${count > 1 ? "s" : ""}.`
                        : unknown > 0
                            ? "Aucune mise à jour trouvée. Certains plugins n'ont pas de source connue."
                            : "Tous les plugins installés sont à jour.",
                    variant: count > 0 ? "success" : "default"
                });
            }
        } catch {
            if (force) showToast({ text: "Impossible de vérifier les mises à jour des plugins.", variant: "critical" });
        } finally {
            setCheckingUpdates(false);
        }
    }

    async function refresh(force = false) {
        setRefreshing(true);
        setError(null);
        try {
            const live = await fetchCatalog(force);
            if (live) setCatalog(live);
            else if (force && !installedOnly) setError("Impossible de contacter betterdiscord.app. Le catalogue hors ligne est utilisé.");
            await refreshInstalled();
        } finally {
            setRefreshing(false);
        }
    }

    useEffect(() => {
        void (async () => {
            await refresh();
            await checkUpdates(false);
        })();
    }, []);

    useEffect(() => {
        onCount?.(catalog.plugins.length);
    }, [catalog.plugins.length, onCount]);

    const tagOptions = useMemo(() => {
        const counts = new Map<string, number>();
        for (const plugin of catalog.plugins) {
            for (const tag of plugin.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
        }

        return [...counts.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr-FR"))
            .slice(0, 20);
    }, [catalog]);

    const plugins = useMemo(() => {
        const needle = query.trim().toLowerCase();
        const installedNames = new Set(installed.map(entry => entry.name.trim().toLowerCase()));

        const filtered = catalog.plugins.filter(plugin => {
            const key = `betterdiscord:${plugin.id}`;
            if (onlyFavorites && !favoriteKeys.has(key)) return false;
            if (onlyInstalled && !installedNames.has(plugin.name.trim().toLowerCase())) return false;
            if (selectedTags.length > 0 && !selectedTags.every(tag => plugin.tags.includes(tag))) return false;
            if (!needle) return true;

            return plugin.name.toLowerCase().includes(needle)
                || plugin.author.toLowerCase().includes(needle)
                || plugin.description.toLowerCase().includes(needle)
                || plugin.tags.some(tag => tag.toLowerCase().includes(needle));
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
    }, [catalog, query, sort, selectedTags, onlyInstalled, onlyFavorites, installed, settings.pluginShopFavorites]);

    function toggleFavorite(plugin: LiveBetterDiscordPlugin) {
        const key = `betterdiscord:${plugin.id}`;
        const current = settings.pluginShopFavorites ?? [];
        const exists = current.includes(key);
        settings.pluginShopFavorites = exists
            ? current.filter(value => value !== key)
            : [...current, key];
        showToast({ text: exists ? `« ${plugin.name} » retiré des favoris.` : `« ${plugin.name} » ajouté aux favoris.`, variant: "success" });
    }

    async function install(plugin: LiveBetterDiscordPlugin) {
        if (busy) return;

        setBusy(`install:${plugin.id}`);
        try {
            const result = await RedTigerNative.pluginShop.install(plugin.url, plugin.name);
            if (!result?.ok || !result.plugin) {
                showToast({ text: result?.error ?? "Installation impossible.", variant: "critical" });
                return;
            }

            settings.externalPlugins[result.plugin.fileName] = true;
            setInstalled(await listInstalled());

            const started = await startExternalPlugin(result.plugin.fileName);
            showToast({
                text: started
                    ? `« ${plugin.name} » installé et activé.`
                    : `« ${plugin.name} » téléchargé, mais n'a pas pu démarrer.`,
                variant: started ? "success" : "critical"
            });
        } catch {
            showToast({ text: "Installation impossible.", variant: "critical" });
        } finally {
            setBusy(null);
        }
    }

    async function uninstall(plugin: LiveBetterDiscordPlugin, entry: InstalledExternalPluginMeta) {
        if (busy) return;

        setBusy(`remove:${plugin.id}`);
        try {
            await stopExternalPlugin(entry.fileName);
            const removed = await RedTigerNative.pluginShop.removeInstalled(entry.fileName);
            if (!removed) {
                showToast({ text: "Suppression impossible.", variant: "critical" });
                return;
            }

            delete settings.externalPlugins[entry.fileName];
            await refreshInstalled();
            showToast({ text: `« ${plugin.name} » supprimé.`, variant: "success" });
        } finally {
            setBusy(null);
        }
    }

    async function toggleInstalled(entry: InstalledExternalPluginMeta) {
        const enabled = !isExternalPluginEnabled(entry.fileName);
        const started = await toggleExternalPlugin(entry.fileName, enabled);
        setInstalled(current => [...current]);
        showToast({
            text: started || !enabled
                ? `« ${entry.name} » ${enabled ? "activé" : "désactivé"}.`
                : `« ${entry.name} » n'a pas pu démarrer.`,
            variant: started || !enabled ? "success" : "critical"
        });
    }

    async function reload(entry: InstalledExternalPluginMeta) {
        if (busy) return;

        setBusy(`reload:${entry.fileName}`);
        try {
            const started = await reloadExternalPlugin(entry.fileName);
            setInstalled(current => [...current]);
            showToast({
                text: started
                    ? `« ${entry.name} » rechargé sans redémarrer Discord.`
                    : `« ${entry.name} » n'a pas pu redémarrer.`,
                variant: started ? "success" : "critical"
            });
        } finally {
            setBusy(null);
        }
    }

    async function updatePlugin(entry: InstalledExternalPluginMeta, notify = true) {
        if (busy) return false;
        if (typeof RedTigerNative === "undefined" || !RedTigerNative.pluginShop) return false;

        const enabled = isExternalPluginEnabled(entry.fileName);
        setBusy(`update:${entry.fileName}`);
        try {
            const result = await RedTigerNative.pluginShop.update(entry.fileName);
            if (!result?.ok || !result.plugin) {
                if (notify) showToast({ text: result?.error ?? "Mise à jour impossible.", variant: "critical" });
                return false;
            }

            // The file on disk changed; restart the plugin so the new code is
            // actually running (RedTiger reads the source again on start).
            if (enabled) await reloadExternalPlugin(entry.fileName);

            await refreshInstalled();
            setUpdates(current => {
                const next = { ...current };
                delete next[entry.fileName];
                return next;
            });

            if (notify) {
                showToast({
                    text: `« ${result.plugin.name} » mis à jour en v${result.plugin.version || "?"}${enabled ? " et rechargé" : ""}.`,
                    variant: "success"
                });
            }
            return true;
        } catch {
            if (notify) showToast({ text: "Mise à jour impossible.", variant: "critical" });
            return false;
        } finally {
            setBusy(null);
        }
    }

    async function updateAll() {
        const targets = installed.filter(entry => updates[entry.fileName]?.updateAvailable);
        if (targets.length === 0) return;

        const count = targets.length;
        let updated = 0;
        for (const entry of targets) {
            if (await updatePlugin(entry, false)) updated++;
        }

        showToast({
            text: updated === count
                ? `${updated} plugin${updated > 1 ? "s" : ""} mis à jour.`
                : `${updated}/${count} plugin${count > 1 ? "s" : ""} mis à jour. Vérifie le journal pour les erreurs.`,
            variant: updated > 0 ? (updated === count ? "success" : "default") : "critical"
        });

        await checkUpdates(true);
    }

    const installedCount = installed.length;
    const favoriteCount = favoriteKeys.size;
    const updateCount = Object.values(updates).filter(info => info.updateAvailable).length;

    return (
        <div className={storeCl("root")}>
            {!installedOnly && (<>
            <div className={storeCl("hero")}>
                <div>
                    <Heading tag="h3" className={storeCl("title")}>Boutique de plugins BetterDiscord</Heading>
                    <Paragraph className={storeCl("subtitle")}>
                        Parcours les {catalog.plugins.length} plugins de betterdiscord.app, avec leurs vignettes, leurs auteurs et leurs statistiques.
                    </Paragraph>
                </div>
                <div className={storeCl("hero-actions")}>
                    <Button size="small" variant="secondary" disabled={refreshing} onClick={() => void refresh(true)}>
                        {refreshing ? "Actualisation…" : "Actualiser"}
                    </Button>
                    <LinkButton size="small" href="https://betterdiscord.app/plugins">Ouvrir BetterDiscord</LinkButton>
                </div>
            </div>

            {error && <Paragraph className={storeCl("error")}>{error}</Paragraph>}

            <div className={classes(cl("toolbar"), Margins.top16)}>
                <TextInput
                    className={cl("search")}
                    placeholder="Rechercher un plugin…"
                    value={query}
                    onChange={value => setQuery(value)}
                />
                <Select
                    className={cl("sort")}
                    options={SORT_OPTIONS}
                    serialize={String}
                    select={value => setSort(value as SortKey)}
                    isSelected={value => value === sort}
                    closeOnSelect
                    placeholder="Trier par"
                />
            </div>

            <div className={classes(cl("chips"), Margins.top8)}>
                <button
                    type="button"
                    className={cl("chip", "chip-favorites", onlyFavorites && "chip-active")}
                    onClick={() => setOnlyFavorites(value => !value)}
                >
                    <StarFilled width={14} height={14} />
                    Favoris
                    <span className={cl("chip-count")}>{favoriteCount}</span>
                </button>
                <button
                    type="button"
                    className={cl("chip", "chip-installed", onlyInstalled && "chip-active")}
                    onClick={() => setOnlyInstalled(value => !value)}
                >
                    Installés
                    <span className={cl("chip-count")}>{installedCount}</span>
                </button>
                {tagOptions.map(([tag, count]) => (
                    <button
                        key={tag}
                        type="button"
                        className={cl("chip", selectedTags.includes(tag) && "chip-active")}
                        onClick={() => setSelectedTags(current =>
                            current.includes(tag) ? current.filter(value => value !== tag) : [...current, tag]
                        )}
                    >
                        {tag}
                        <span className={cl("chip-count")}>{count}</span>
                    </button>
                ))}
            </div>

            <div className={classes(cl("result-bar"), Margins.top16)}>
                <span>{plugins.length} plugin{plugins.length > 1 ? "s" : ""} affiché{plugins.length > 1 ? "s" : ""}</span>
                {(query || selectedTags.length > 0 || onlyInstalled || onlyFavorites) && (
                    <button
                        type="button"
                        className={cl("clear-filters")}
                        onClick={() => {
                            setQuery("");
                            setSelectedTags([]);
                            setOnlyInstalled(false);
                            setOnlyFavorites(false);
                        }}
                    >
                        Effacer les filtres
                    </button>
                )}
            </div>
            </>)}

            {installedOnly && (
                <div className={storeCl("installed-head")}>
                    <div>
                        <Heading tag="h4" className={classes(Margins.bottom8, Margins.top20)}>
                            Plugins BetterDiscord installés
                        </Heading>
                        <Paragraph className={storeCl("installed-subtitle")}>
                            {installedCount} plugin{installedCount > 1 ? "s" : ""} installé{installedCount > 1 ? "s" : ""}
                            {" · "}
                            {installed.filter(entry => isExternalPluginEnabled(entry.fileName)).length} actif{installed.filter(entry => isExternalPluginEnabled(entry.fileName)).length > 1 ? "s" : ""}
                        </Paragraph>
                    </div>
                    <div className={storeCl("installed-head-actions")}>
                        {updateCount > 0 && (
                            <span className={storeCl("update-count")}>
                                {updateCount} mise{updateCount > 1 ? "s" : ""} à jour
                            </span>
                        )}
                        <Button
                            size="small"
                            variant="secondary"
                            disabled={checkingUpdates}
                            onClick={() => void checkUpdates(true)}
                        >
                            {checkingUpdates ? "Vérification…" : "Vérifier les mises à jour"}
                        </Button>
                        {updateCount > 0 && (
                            <Button
                                size="small"
                                variant="primary"
                                disabled={busy !== null || checkingUpdates}
                                onClick={() => void updateAll()}
                            >
                                Tout mettre à jour
                            </Button>
                        )}
                    </div>
                </div>
            )}

            {installedOnly && installed.length === 0 && (
                <Paragraph className={Margins.top20}>
                    Aucun plugin BetterDiscord installé. Ouvre la Boutique BetterDiscord pour en installer un.
                </Paragraph>
            )}

            {installedOnly && installed.length > 0 && (
                <div className={classes(cl("grid"), Margins.top16)}>
                    {installed.map(entry => {
                        const display = installedAsPlugin(entry, catalog);
                        const enabled = isExternalPluginEnabled(entry.fileName);
                        const update = updates[entry.fileName];

                        return (
                            <InstalledPluginCard
                                key={entry.fileName}
                                entry={entry}
                                display={display}
                                update={update}
                                enabled={enabled}
                                busy={busy}
                                onUpdate={() => void updatePlugin(entry)}
                                onToggle={() => void toggleInstalled(entry)}
                                onReload={() => void reload(entry)}
                                onRemove={() => void uninstall(display, entry)}
                            />
                        );
                    })}
                </div>
            )}

            {!installedOnly && (plugins.length === 0 ? (
                <Paragraph className={Margins.top20}>Aucun plugin ne correspond à la recherche.</Paragraph>
            ) : (
                <div className={classes(cl("grid"), Margins.top16)}>
                    {plugins.map(plugin => {
                        const entry = matchingInstalled(plugin, installed);
                        const update = entry ? updates[entry.fileName] : undefined;
                        const favorite = favoriteKeys.has(`betterdiscord:${plugin.id}`);
                        const page = pageUrl(plugin);
                        const installing = busy === `install:${plugin.id}`;
                        const removing = busy === `remove:${plugin.id}`;
                        const updating = entry ? busy === `update:${entry.fileName}` : false;
                        const thumb = plugin.thumbnail ?? githubThumbnailUrl(plugin.source || plugin.url);
                        const thumbFallback = githubAvatarUrl(plugin.source || plugin.url);

                        return (
                            <article key={plugin.id} className={cl("card", entry && "card-installed")}>
                                <button
                                    type="button"
                                    className={cl("thumb", !thumb && "thumb-static")}
                                    onClick={() => thumb && setPreview({ ...plugin, thumbnail: thumb })}
                                    aria-label={thumb ? `Aperçu de ${plugin.name}` : undefined}
                                    tabIndex={thumb ? 0 : -1}
                                >
                                    <div className={cl("thumb-fallback")} aria-hidden>
                                        <PluginsIcon width={32} height={32} />
                                    </div>
                                    {thumb && (
                                        <img
                                            className={cl("thumb-image")}
                                            src={thumb}
                                            alt=""
                                            loading="lazy"
                                            decoding="async"
                                            onError={event => {
                                                const img = event.currentTarget;
                                                if (thumbFallback && img.dataset.fallback !== "1" && img.src !== thumbFallback) {
                                                    img.dataset.fallback = "1";
                                                    img.src = thumbFallback;
                                                    return;
                                                }
                                                img.style.visibility = "hidden";
                                            }}
                                        />
                                    )}
                                    {thumb && (
                                        <span className={cl("thumb-hint")}>
                                            <EyeIcon width={16} height={16} />
                                            Aperçu
                                        </span>
                                    )}
                                    {entry && <span className={cl("badge", "badge-installed")}>Installé</span>}
                                    {update?.updateAvailable && (
                                        <span className={cl("badge", "badge-update")}>Mise à jour dispo</span>
                                    )}
                                    <span className={cl("badge", "badge-source", "badge-source-betterdiscord")}>
                                        <PluginsIcon width={13} height={13} />
                                        BetterDiscord
                                    </span>
                                    <span className={cl("badge", "badge-metric")} title={`${fullNumber.format(plugin.downloads)} téléchargements`}>
                                        <CloudDownloadIcon width={14} height={14} />
                                        {formatCount(plugin.downloads)}
                                    </span>
                                </button>

                                <div className={cl("body")}>
                                    <div className={cl("title-row")}>
                                        <Heading tag="h3" className={cl("title")}>{plugin.name}</Heading>
                                        <div className={cl("title-side")}>
                                            <button
                                                type="button"
                                                className={cl("fav", favorite && "fav-active")}
                                                onClick={() => toggleFavorite(plugin)}
                                                aria-label={favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
                                                aria-pressed={favorite}
                                            >
                                                {favorite ? <StarFilled width={16} height={16} /> : <StarOutlined width={16} height={16} />}
                                            </button>
                                            {plugin.version && <span className={cl("version")}>v{plugin.version}</span>}
                                        </div>
                                    </div>

                                    <div className={cl("author")}>
                                        par <strong>{plugin.author || "Inconnu"}</strong>
                                        <span className={cl("dot")}>·</span>
                                        <span title={`${fullNumber.format(plugin.likes)} mentions J'aime`}>
                                            {formatCount(plugin.likes)} ♥
                                        </span>
                                    </div>

                                    <Paragraph className={cl("description")}>{plugin.description || "Aucune description fournie."}</Paragraph>

                                    {plugin.tags.length > 0 && (
                                        <div className={cl("tags")}>
                                            {plugin.tags.slice(0, 5).map(tag => (
                                                <span key={tag} className={cl("tag")}>{tag}</span>
                                            ))}
                                        </div>
                                    )}

                                    {update?.updateAvailable && (
                                        <span className={storeCl("update-tag")}>
                                            v{plugin.version || entry?.version || "?"} → v{update.latestVersion}
                                        </span>
                                    )}

                                    <div className={cl("actions")}>
                                        {entry && update?.updateAvailable ? (
                                            <Button
                                                size="small"
                                                variant="primary"
                                                disabled={updating || busy !== null}
                                                onClick={() => void updatePlugin(entry)}
                                            >
                                                {updating ? "Mise à jour…" : "Mettre à jour"}
                                            </Button>
                                        ) : (
                                            <Button
                                                size="small"
                                                variant={entry ? "dangerSecondary" : "primary"}
                                                disabled={installing || removing || updating}
                                                onClick={() => entry ? void uninstall(plugin, entry) : void install(plugin)}
                                            >
                                                {entry ? (removing ? "Suppression…" : "Supprimer") : (installing ? "Installation…" : "Installer")}
                                            </Button>
                                        )}
                                        <LinkButton size="small" href={page}>Détails</LinkButton>
                                    </div>
                                </div>
                            </article>
                        );
                    })}
                </div>
            ))}

            {!installedOnly && preview && <PluginPreview plugin={preview} onClose={() => setPreview(null)} />}
        </div>
    );
}

function PluginPreview({ plugin, onClose }: { plugin: LiveBetterDiscordPlugin; onClose: () => void; }) {
    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") {
                event.preventDefault();
                onClose();
            }
        }

        document.addEventListener("keydown", onKeyDown);
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";

        return () => {
            document.removeEventListener("keydown", onKeyDown);
            document.body.style.overflow = previousOverflow;
        };
    }, [onClose]);

    return ReactDOM.createPortal(
        <div
            className={cl("lightbox")}
            role="dialog"
            aria-modal="true"
            aria-label={`Aperçu de ${plugin.name}`}
            onMouseDown={event => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <div className={cl("lightbox-panel")}>
                <div className={cl("lightbox-head")}>
                    <div className={cl("lightbox-heading")}>
                        <Heading tag="h2" className={cl("lightbox-title")}>{plugin.name}</Heading>
                        <div className={cl("lightbox-sub")}>
                            par {plugin.author || "Inconnu"}
                            <span className={cl("dot")}>·</span>
                            BetterDiscord
                            {plugin.version ? <> <span className={cl("dot")}>·</span> v{plugin.version}</> : null}
                        </div>
                    </div>
                    <div className={cl("lightbox-head-actions")}>
                        <button type="button" className={cl("lightbox-close")} onClick={onClose} aria-label="Fermer l'aperçu" title="Fermer (Échap)">
                            ×
                        </button>
                    </div>
                </div>

                <div className={cl("lightbox-stage")}>
                    <div className={cl("lightbox-fallback")} aria-hidden>
                        <PluginsIcon width={48} height={48} />
                    </div>
                    {plugin.thumbnail && (
                        <img
                            className={cl("lightbox-image")}
                            src={plugin.thumbnail}
                            alt={`Aperçu de ${plugin.name}`}
                            onError={event => { event.currentTarget.style.visibility = "hidden"; }}
                        />
                    )}
                </div>

                <div className={cl("lightbox-foot")}>
                    <span className={cl("lightbox-hint")}>Échap pour fermer</span>
                    <LinkButton size="small" href={pageUrl(plugin)}>Voir sur BetterDiscord</LinkButton>
                </div>
            </div>
        </div>,
        document.body
    );
}
