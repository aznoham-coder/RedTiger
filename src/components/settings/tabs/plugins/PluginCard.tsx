/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { showNotice } from "@api/Notices";
import { hasAnyVisibleSettings, isPluginEnabled, pluginRequiresRestart, startDependenciesRecursive, startPlugin, stopPlugin } from "@api/PluginManager";
import { Settings } from "@api/Settings";
import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { CogWheel, InfoIcon, PluginsIcon } from "@components/Icons";
import { Paragraph } from "@components/Paragraph";
import { Switch } from "@components/Switch";
import { classNameFactory } from "@utils/css";
import { Plugin } from "@utils/types";
import { React, showToast } from "@webpack/common";

import { logger } from ".";
import { openPluginModal } from "./PluginModal";

const shopCl = classNameFactory("vc-shop-");

interface PluginCardProps extends React.HTMLProps<HTMLDivElement> {
    plugin: Plugin;
    disabled: boolean;
    onRestartNeeded(name: string, key: string): void;
    isNew?: boolean;
}

export function PluginCard({ plugin, disabled, onRestartNeeded, onMouseEnter, onMouseLeave, isNew }: PluginCardProps) {
    const settings = Settings.plugins[plugin.name];

    const isEnabled = () => isPluginEnabled(plugin.name);

    function toggleEnabled() {
        const wasEnabled = isEnabled();

        // If we're enabling a plugin, make sure all deps are enabled recursively.
        if (!wasEnabled) {
            const { restartNeeded, failures } = startDependenciesRecursive(plugin);

            if (failures.length) {
                logger.error(`Failed to start dependencies for ${plugin.name}: ${failures.join(", ")}`);
                showNotice("Failed to start dependencies: " + failures.join(", "), "Close", () => null);
                return;
            }

            if (restartNeeded) {
                // If any dependencies have patches, don't start the plugin yet.
                settings.enabled = true;
                onRestartNeeded(plugin.name, "enabled");
                return;
            }
        }

        // if the plugin requires a restart, don't use stopPlugin/startPlugin. Wait for restart to apply changes.
        if (pluginRequiresRestart(plugin)) {
            settings.enabled = !wasEnabled;
            onRestartNeeded(plugin.name, "enabled");
            return;
        }

        // If the plugin is enabled, but hasn't been started, then we can just toggle it off.
        if (wasEnabled && !plugin.started) {
            settings.enabled = !wasEnabled;
            return;
        }

        const result = wasEnabled ? stopPlugin(plugin) : startPlugin(plugin);

        if (!result) {
            settings.enabled = false;

            const msg = `Error while ${wasEnabled ? "stopping" : "starting"} plugin ${plugin.name}`;
            showToast({ text: msg, variant: "critical", position: "bottom" });

            return;
        }

        settings.enabled = !wasEnabled;
    }

    const enabled = isEnabled();
    const hasSettings = hasAnyVisibleSettings(plugin);
    const authors = plugin.authors?.map(author => author.name).filter(Boolean).join(", ") || "RedTiger";
    const openModal = () => openPluginModal(plugin, onRestartNeeded);

    return (
        <article
            className={shopCl("card", disabled && "plugin-card-disabled")}
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
        >
            <div className={shopCl("thumb", "thumb-static")}>
                <div className={shopCl("thumb-fallback")} aria-hidden>
                    <PluginsIcon width={40} height={40} />
                </div>
                {isNew && <span className={shopCl("badge", "badge-new")}>NOUVEAU</span>}
                {!disabled && (
                    <span className={shopCl("badge", "badge-state", enabled ? "badge-state-on" : "badge-state-off")}>
                        {enabled ? "Activé" : "Désactivé"}
                    </span>
                )}
                <span className={shopCl("badge", "badge-source")}>RedTiger</span>
            </div>

            <div className={shopCl("body")}>
                <div className={shopCl("title-row")}>
                    <Heading tag="h3" className={shopCl("title")}>{plugin.name}</Heading>
                    <div className={shopCl("title-side")}>
                        <button
                            type="button"
                            onClick={openModal}
                            className={shopCl("fav")}
                            title={hasSettings ? "Réglages du plugin" : "Informations sur le plugin"}
                            aria-label={hasSettings ? `Réglages de ${plugin.name}` : `Informations sur ${plugin.name}`}
                        >
                            {hasSettings
                                ? <CogWheel width={16} height={16} />
                                : <InfoIcon width={16} height={16} />
                            }
                        </button>
                    </div>
                </div>

                <div className={shopCl("author")}>
                    par <strong>{authors}</strong>
                </div>

                <Paragraph className={shopCl("description")}>{plugin.description}</Paragraph>

                {plugin.tags && plugin.tags.length > 0 && (
                    <div className={shopCl("tags")}>
                        {plugin.tags.slice(0, 5).map(tag => (
                            <span key={tag} className={shopCl("tag")}>{tag}</span>
                        ))}
                    </div>
                )}

                <div className={shopCl("actions")}>
                    <Button size="small" variant="secondary" onClick={openModal}>
                        {hasSettings ? "Réglages" : "Infos"}
                    </Button>
                    <Switch
                        checked={enabled}
                        onChange={toggleEnabled}
                        disabled={disabled}
                    />
                </div>
            </div>
        </article>
    );
}
