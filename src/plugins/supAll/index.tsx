/*
 * RedTiger, a modification for Discord's desktop app
 * Copyright (c) 2026 aznoham-coder and contributors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import { ApplicationCommandInputType } from "@api/Commands";
import { TextButton } from "@components/Button";
import { Paragraph } from "@components/Paragraph";
import type { Channel, Message, ModalAction, RenderModalProps } from "@redtiger/discord-types";
import { ChannelType } from "@redtiger/discord-types/enums";
import { Devs } from "@utils/constants";
import { Logger } from "@utils/Logger";
import definePlugin from "@utils/types";
import { ChannelStore, Checkbox, GuildStore, Modal, openModal, React, RestAPI, showToast, TextInput, UserStore } from "@webpack/common";
import type { Dispatch, ReactNode, SetStateAction } from "react";

const logger = new Logger("SupAll");

const PAGE_SIZE = 100;
const SEARCH_PAGE_SIZE = 25;
const MAX_PAGES_PER_TARGET = 2000;

interface Target {
    kind: "guild" | "dm";
    id: string;
    name: string;
}

interface Hooks {
    isCancelled(): boolean;
    onDeleted(): void;
    onError(): void;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function getUserName(userId?: string) {
    if (!userId) return "Inconnu";
    const user = UserStore.getUser(userId);
    return user?.globalName || user?.username || "Inconnu";
}

function getGuildTargets(): Target[] {
    try {
        return Object.values(GuildStore.getGuilds())
            .filter(guild => guild?.id && guild.name)
            .map(guild => ({ kind: "guild" as const, id: guild.id, name: guild.name }))
            .sort((a, b) => a.name.localeCompare(b.name, "fr"));
    } catch (e) {
        logger.error("Failed to read the guild list", e);
        return [];
    }
}

function getDmTargets(): Target[] {
    try {
        return ChannelStore.getSortedPrivateChannels()
            .filter((channel: Channel) => channel.type === ChannelType.DM || channel.type === ChannelType.GROUP_DM)
            .map((channel: Channel) => {
                const name = channel.type === ChannelType.GROUP_DM
                    ? channel.name || channel.recipients.map(getUserName).filter(Boolean).join(", ") || "Groupe"
                    : getUserName(channel.recipients[0]);
                return { kind: "dm" as const, id: channel.id, name };
            })
            .sort((a, b) => a.name.localeCompare(b.name, "fr"));
    } catch (e) {
        logger.error("Failed to read the private channel list", e);
        return [];
    }
}

function compareSnowflakes(a: string, b: string) {
    try {
        const left = BigInt(a);
        const right = BigInt(b);
        return left < right ? -1 : left > right ? 1 : 0;
    } catch {
        return a.localeCompare(b);
    }
}

function flattenSearchResults(body: any): Message[] {
    if (!Array.isArray(body?.messages)) return [];
    return body.messages
        .flatMap((hit: any) => Array.isArray(hit) ? hit : [hit])
        .filter(Boolean);
}

async function searchGuildPage(guildId: string, authorId: string, maxId?: string) {
    for (let attempt = 0; attempt < 4; attempt++) {
        const { body } = await RestAPI.get({
            url: `/guilds/${guildId}/messages/search`,
            query: {
                author_id: authorId,
                include_nsfw: true,
                limit: SEARCH_PAGE_SIZE,
                sort_by: "timestamp",
                sort_order: "desc",
                ...(maxId ? { max_id: maxId } : {})
            }
        });

        // 110000 = the guild is still being indexed, retry later
        if (body?.code === 110000 || (!Array.isArray(body?.messages) && body?.retry_after != null)) {
            const retryAfter = Math.min(10, Math.max(1, Number(body.retry_after) || 2));
            await sleep(retryAfter * 1000);
            continue;
        }

        return body;
    }

    throw new Error("Search index still unavailable");
}

async function deleteOne(channelId: string, messageId: string, hooks: Hooks) {
    try {
        await RestAPI.del({ url: `/channels/${channelId}/messages/${messageId}` });
        hooks.onDeleted();
    } catch (e: any) {
        // Already deleted, nothing to do
        if (e?.status === 404) return;

        hooks.onError();
        logger.warn(`Failed to delete message ${messageId} in channel ${channelId}`, e);
    }
}

async function purgeGuild(guildId: string, authorId: string, hooks: Hooks) {
    let maxId: string | undefined;

    for (let page = 0; page < MAX_PAGES_PER_TARGET; page++) {
        if (hooks.isCancelled()) return;

        const body = await searchGuildPage(guildId, authorId, maxId);
        const messages = flattenSearchResults(body)
            .filter(message => message.author?.id === authorId)
            .sort((a, b) => compareSnowflakes(b.id, a.id));

        if (messages.length === 0) return;

        for (const message of messages) {
            if (hooks.isCancelled()) return;
            await deleteOne(message.channel_id, message.id, hooks);
        }

        const nextMaxId = messages[messages.length - 1]?.id;
        if (!nextMaxId || nextMaxId === maxId) return;
        if (maxId && compareSnowflakes(nextMaxId, maxId) >= 0) return;

        maxId = nextMaxId;
    }
}

async function purgeDm(channelId: string, authorId: string, hooks: Hooks) {
    let before: string | undefined;

    for (let page = 0; page < MAX_PAGES_PER_TARGET; page++) {
        if (hooks.isCancelled()) return;

        const { body } = await RestAPI.get({
            url: `/channels/${channelId}/messages`,
            query: {
                limit: PAGE_SIZE,
                ...(before ? { before } : {})
            }
        });

        const messages: Message[] = Array.isArray(body) ? body : [];
        if (messages.length === 0) return;

        for (const message of messages) {
            if (hooks.isCancelled()) return;
            if (message.author?.id === authorId)
                await deleteOne(channelId, message.id, hooks);
        }

        if (messages.length < PAGE_SIZE) return;

        const nextBefore = messages[messages.length - 1]?.id;
        if (!nextBefore || nextBefore === before) return;

        before = nextBefore;
    }
}

function SupAllModal(props: RenderModalProps) {
    const [selectedGuilds, setSelectedGuilds] = React.useState(() => new Set<string>());
    const [selectedDms, setSelectedDms] = React.useState(() => new Set<string>());
    const [filter, setFilter] = React.useState("");
    const [phase, setPhase] = React.useState<"select" | "confirm" | "running" | "done">("select");
    const [run, setRun] = React.useState({
        targetIndex: 0,
        targetCount: 0,
        targetName: "",
        deleted: 0,
        errors: 0,
        cancelled: false
    });
    const cancelRef = React.useRef(false);

    const guilds = React.useMemo(() => getGuildTargets(), []);
    const dms = React.useMemo(() => getDmTargets(), []);

    const targets = [
        ...guilds.filter(target => selectedGuilds.has(target.id)),
        ...dms.filter(target => selectedDms.has(target.id))
    ];

    const totalSelected = targets.length;

    function renderTargetList(
        title: string,
        items: Target[],
        selected: Set<string>,
        setSelected: Dispatch<SetStateAction<Set<string>>>
    ) {
        const query = filter.trim().toLowerCase();
        const visible = query
            ? items.filter(target => target.name.toLowerCase().includes(query))
            : items;

        return (
            <div>
                <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 6 }}>
                    <span style={{ flex: 1, fontWeight: 600 }}>
                        {title} ({items.length})
                    </span>
                    <TextButton
                        variant="secondary"
                        onClick={() => setSelected(previous => {
                            const next = new Set(previous);
                            visible.forEach(target => next.add(target.id));
                            return next;
                        })}
                    >
                        Tout
                    </TextButton>
                    <TextButton
                        variant="secondary"
                        onClick={() => setSelected(previous => {
                            const next = new Set(previous);
                            visible.forEach(target => next.delete(target.id));
                            return next;
                        })}
                    >
                        Rien
                    </TextButton>
                </div>
                <div style={{
                    maxHeight: 250,
                    overflowY: "auto",
                    border: "1px solid var(--background-modifier-accent)",
                    borderRadius: 6,
                    padding: 8
                }}>
                    {visible.length === 0
                        ? <Paragraph>Aucun résultat</Paragraph>
                        : visible.map(target => (
                            <div key={target.id} style={{ padding: "2px 0" }}>
                                <Checkbox
                                    value={selected.has(target.id)}
                                    onChange={(_, checked) => setSelected(previous => {
                                        const next = new Set(previous);
                                        if (checked) next.add(target.id);
                                        else next.delete(target.id);
                                        return next;
                                    })}
                                >
                                    {target.name}
                                </Checkbox>
                            </div>
                        ))}
                </div>
            </div>
        );
    }

    async function startPurge() {
        const currentUser = UserStore.getCurrentUser();
        if (!currentUser) {
            showToast({ text: "SupAll : impossible de trouver ton compte.", variant: "critical" });
            return;
        }

        cancelRef.current = false;
        setPhase("running");
        setRun({
            targetIndex: 0,
            targetCount: targets.length,
            targetName: "",
            deleted: 0,
            errors: 0,
            cancelled: false
        });

        const stats = { deleted: 0, errors: 0 };
        const hooks: Hooks = {
            isCancelled: () => cancelRef.current,
            onDeleted: () => {
                stats.deleted++;
                setRun(previous => ({ ...previous, deleted: stats.deleted }));
            },
            onError: () => {
                stats.errors++;
                setRun(previous => ({ ...previous, errors: stats.errors }));
            }
        };

        for (let index = 0; index < targets.length; index++) {
            if (cancelRef.current) break;

            const target = targets[index];
            setRun(previous => ({ ...previous, targetIndex: index, targetName: target.name }));

            try {
                if (target.kind === "guild") await purgeGuild(target.id, currentUser.id, hooks);
                else await purgeDm(target.id, currentUser.id, hooks);
            } catch (e) {
                stats.errors++;
                setRun(previous => ({ ...previous, errors: stats.errors }));
                logger.error(`Failed to purge ${target.kind} "${target.name}" (${target.id})`, e);
            }
        }

        setRun(previous => ({
            ...previous,
            targetIndex: targets.length,
            deleted: stats.deleted,
            errors: stats.errors,
            cancelled: cancelRef.current
        }));
        setPhase("done");

        showToast({
            text: `SupAll : ${stats.deleted} message(s) supprimé(s)${stats.errors ? `, ${stats.errors} erreur(s)` : ""}`,
            variant: stats.errors > 0 ? "critical" : "success",
            position: "bottom"
        });
    }

    let content: ReactNode;
    let title = "SupAll — supprimer mes messages";

    if (phase === "select") {
        content = (
            <>
                <Paragraph>
                    Seuls <strong>tes propres messages</strong> seront supprimés.
                    Aucun serveur, salon ou MP ne sera supprimé.
                </Paragraph>
                <div style={{ height: 10 }} />
                <TextInput
                    value={filter}
                    onChange={setFilter}
                    placeholder="Filtrer les serveurs et les MP..."
                />
                <div style={{ height: 12 }} />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                    {renderTargetList("Serveurs", guilds, selectedGuilds, setSelectedGuilds)}
                    {renderTargetList("Messages privés", dms, selectedDms, setSelectedDms)}
                </div>
                <div style={{ height: 10 }} />
                <Paragraph>
                    {totalSelected} cible(s) sélectionnée(s).
                </Paragraph>
            </>
        );
    } else if (phase === "confirm") {
        title = "SupAll — confirmation";
        content = (
            <>
                <Paragraph>
                    Tu vas supprimer <strong>tous tes messages</strong> dans :
                </Paragraph>
                <ul>
                    <li>{selectedGuilds.size} serveur(s)</li>
                    <li>{selectedDms.size} conversation(s) privée(s)</li>
                </ul>
                <Paragraph>
                    Cette action est <strong>irréversible</strong>.
                    Les salons et les MP eux-mêmes ne sont pas supprimés : seuls tes messages le sont.
                </Paragraph>
                <Paragraph>
                    Discord limite la vitesse de suppression. Si tu as beaucoup de messages,
                    cela peut prendre du temps. Tu pourras arrêter à tout moment.
                </Paragraph>
            </>
        );
    } else if (phase === "running") {
        title = "SupAll — suppression en cours";
        const percent = run.targetCount ? Math.round((run.targetIndex / run.targetCount) * 100) : 0;

        content = (
            <>
                <Paragraph>Suppression en cours, ne ferme pas Discord.</Paragraph>
                <div style={{ height: 8 }} />
                <Paragraph>
                    <strong>{run.targetName || "Préparation..."}</strong>
                </Paragraph>
                <Paragraph>
                    {run.targetIndex} / {run.targetCount} cible(s) — {run.deleted} message(s) supprimé(s)
                    {run.errors > 0 ? ` — ${run.errors} erreur(s)` : ""}
                </Paragraph>
                <div style={{ height: 8 }} />
                <div style={{
                    height: 8,
                    background: "var(--background-modifier-accent)",
                    borderRadius: 4,
                    overflow: "hidden"
                }}>
                    <div style={{
                        height: "100%",
                        width: `${percent}%`,
                        background: "var(--brand-500)",
                        transition: "width 150ms linear"
                    }} />
                </div>
            </>
        );
    } else {
        title = "SupAll — terminé";
        content = (
            <>
                <Paragraph>
                    {run.cancelled ? "Suppression arrêtée." : "Suppression terminée."}
                </Paragraph>
                <Paragraph>
                    <strong>{run.deleted}</strong> message(s) supprimé(s)
                    {run.errors > 0 ? `, ${run.errors} erreur(s)` : ""}.
                </Paragraph>
                {run.errors > 0 && (
                    <Paragraph>
                        Certaines cibles n'ont pas pu être traitées (index de recherche indisponible,
                        permissions manquantes ou limite Discord). Tu peux relancer /supall plus tard
                        pour réessayer.
                    </Paragraph>
                )}
            </>
        );
    }

    const actions: ModalAction[] = [];

    if (phase === "select") {
        actions.push({ text: "Annuler", variant: "secondary", onClick: props.onClose });
        actions.push({
            text: "Continuer",
            variant: "primary",
            disabled: totalSelected === 0,
            onClick: () => setPhase("confirm")
        });
    } else if (phase === "confirm") {
        actions.push({ text: "Retour", variant: "secondary", onClick: () => setPhase("select") });
        actions.push({
            text: "Supprimer définitivement",
            variant: "critical-primary",
            onClick: () => void startPurge()
        });
    } else if (phase === "running") {
        actions.push({
            text: "Arrêter",
            variant: "critical-primary",
            onClick: () => {
                cancelRef.current = true;
                showToast({ text: "SupAll : arrêt demandé, fin du message en cours...", position: "bottom" });
            }
        });
    } else {
        actions.push({ text: "Fermer", variant: "primary", onClick: props.onClose });
    }

    return (
        <Modal
            {...props}
            size="xl"
            title={title}
            subtitle={phase === "select" ? "Les conversations et les serveurs restent intacts." : undefined}
            actions={actions}
            onClose={() => {
                cancelRef.current = true;
                props.onClose();
            }}
        >
            {content}
        </Modal>
    );
}

export default definePlugin({
    name: "SupAll",
    description: "Ajoute la commande /supall pour supprimer tes propres messages dans les serveurs et MP que tu choisis, sans supprimer les conversations",
    authors: [Devs.aznoham],
    tags: ["Commands", "Privacy", "Utility"],
    enabledByDefault: true,

    commands: [
        {
            name: "supall",
            description: "Supprime tes propres messages dans les serveurs et MP que tu choisis",
            inputType: ApplicationCommandInputType.BUILT_IN,
            options: [],
            execute() {
                openModal(modalProps => <SupAllModal {...modalProps} />);
            }
        }
    ]
});
