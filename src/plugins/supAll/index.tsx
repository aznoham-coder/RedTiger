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
import { ChannelStore, Checkbox, GuildStore, IconUtils, Modal, openModal, React, RestAPI, showToast, TextInput, UserStore } from "@webpack/common";
import type { CSSProperties, Dispatch, ReactNode, SetStateAction } from "react";

const logger = new Logger("SupAll");

const PAGE_SIZE = 100;
const SEARCH_PAGE_SIZE = 25;
const MAX_PAGES_PER_TARGET = 2000;

type TargetKind = "guild" | "dm" | "group";

interface Target {
    kind: TargetKind;
    id: string;
    /** Display name (server name, global name or group name). */
    name: string;
    /** Secondary line: @username for users, member list for groups. */
    subtitle?: string;
    iconUrl?: string;
    initials: string;
    /** Lowercased text used by the filter box. */
    search: string;
}

interface Hooks {
    isCancelled(): boolean;
    onDeleted(): void;
    onError(): void;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const ellipsis: CSSProperties = {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    maxWidth: "100%"
};

function getUserName(userId?: string) {
    if (!userId) return "Inconnu";
    const user = UserStore.getUser(userId);
    return user?.globalName || user?.username || "Inconnu";
}

function getInitials(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return "?";
    return trimmed.slice(0, 2).toUpperCase();
}

function getGuildTargets(): Target[] {
    try {
        return Object.values(GuildStore.getGuilds())
            .filter(guild => guild?.id && guild.name)
            .map(guild => {
                const iconUrl = guild.icon
                    ? IconUtils.getGuildIconURL({ id: guild.id, icon: guild.icon, size: 64 })
                    : undefined;

                return {
                    kind: "guild" as const,
                    id: guild.id,
                    name: guild.name,
                    iconUrl,
                    initials: getInitials(guild.name),
                    search: `${guild.name} ${guild.id}`.toLowerCase()
                };
            })
            .sort((a, b) => a.name.localeCompare(b.name, "fr"));
    } catch (e) {
        logger.error("Failed to read the guild list", e);
        return [];
    }
}

function buildUserTarget(channel: Channel, userId: string | undefined): Target {
    const user = userId ? UserStore.getUser(userId) : undefined;
    const username = user?.username;
    const name = user?.globalName || username || "Inconnu";
    const subtitle = username ? `@${username}` : undefined;
    const iconUrl = user?.getAvatarURL?.(null, 64)
        ?? (user ? IconUtils.getUserAvatarURL(user, false, 64) : undefined)
        ?? (userId ? IconUtils.getDefaultAvatarURL(userId) : undefined);

    return {
        kind: "dm",
        id: channel.id,
        name,
        subtitle,
        iconUrl,
        initials: getInitials(name),
        search: `${name} ${username ?? ""} ${channel.id}`.toLowerCase()
    };
}

function getGroupMembers(channel: Channel) {
    const me = UserStore.getCurrentUser()?.id;
    return channel.recipients
        .filter(userId => userId !== me)
        .map(getUserName)
        .filter(Boolean);
}

function buildGroupTarget(channel: Channel): Target {
    const members = getGroupMembers(channel);
    const name = channel.name || members.join(", ") || "Groupe";
    const subtitle = channel.name ? members.join(", ") : undefined;
    const iconUrl = IconUtils.getChannelIconURL({ id: channel.id, icon: channel.icon, size: 64 });

    return {
        kind: "group",
        id: channel.id,
        name,
        subtitle,
        iconUrl,
        initials: getInitials(name),
        search: `${name} ${subtitle ?? ""} ${channel.id}`.toLowerCase()
    };
}

function getFriendTargets(): Target[] {
    try {
        return ChannelStore.getSortedPrivateChannels()
            .filter((channel: Channel) => channel.type === ChannelType.DM)
            .map((channel: Channel) => buildUserTarget(channel, channel.recipients[0]))
            .sort((a, b) => a.name.localeCompare(b.name, "fr"));
    } catch (e) {
        logger.error("Failed to read the DM list", e);
        return [];
    }
}

function getGroupTargets(): Target[] {
    try {
        return ChannelStore.getSortedPrivateChannels()
            .filter((channel: Channel) => channel.type === ChannelType.GROUP_DM)
            .map(buildGroupTarget)
            .sort((a, b) => a.name.localeCompare(b.name, "fr"));
    } catch (e) {
        logger.error("Failed to read the group DM list", e);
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

function TargetIcon({ target }: { target: Target; }) {
    const borderRadius = target.kind === "guild" ? 8 : "50%";

    if (target.iconUrl) {
        return (
            <img
                src={target.iconUrl}
                alt=""
                style={{
                    width: 32,
                    height: 32,
                    flex: "0 0 auto",
                    borderRadius,
                    objectFit: "cover",
                    background: "var(--background-modifier-accent)"
                }}
            />
        );
    }

    return (
        <div style={{
            width: 32,
            height: 32,
            flex: "0 0 auto",
            borderRadius,
            background: "var(--background-modifier-accent)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 11,
            fontWeight: 700,
            color: "var(--text-normal)"
        }}>
            {target.initials}
        </div>
    );
}

function TargetRow({ target, checked, onToggle }: {
    target: Target;
    checked: boolean;
    onToggle(checked: boolean): void;
}) {
    return (
        <Checkbox
            value={checked}
            onChange={(_, value) => onToggle(value)}
            size={20}
        >
            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, padding: "1px 0" }}>
                <TargetIcon target={target} />
                <div style={{ minWidth: 0, lineHeight: 1.25 }}>
                    <div style={{ ...ellipsis, fontWeight: 500 }}>{target.name}</div>
                    {target.subtitle && (
                        <div style={{ ...ellipsis, fontSize: 12, fontWeight: 400, color: "var(--text-muted)" }}>
                            {target.subtitle}
                        </div>
                    )}
                </div>
            </div>
        </Checkbox>
    );
}

function SupAllModal(props: RenderModalProps) {
    const [selectedGuilds, setSelectedGuilds] = React.useState(() => new Set<string>());
    const [selectedFriends, setSelectedFriends] = React.useState(() => new Set<string>());
    const [selectedGroups, setSelectedGroups] = React.useState(() => new Set<string>());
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
    const friends = React.useMemo(() => getFriendTargets(), []);
    const groups = React.useMemo(() => getGroupTargets(), []);

    const targets = [
        ...guilds.filter(target => selectedGuilds.has(target.id)),
        ...friends.filter(target => selectedFriends.has(target.id)),
        ...groups.filter(target => selectedGroups.has(target.id))
    ];

    const totalSelected = targets.length;

    function selectAll() {
        setSelectedGuilds(new Set(guilds.map(target => target.id)));
        setSelectedFriends(new Set(friends.map(target => target.id)));
        setSelectedGroups(new Set(groups.map(target => target.id)));
    }

    function clearAll() {
        setSelectedGuilds(new Set());
        setSelectedFriends(new Set());
        setSelectedGroups(new Set());
    }

    function renderTargetList(
        title: string,
        items: Target[],
        selected: Set<string>,
        setSelected: Dispatch<SetStateAction<Set<string>>>
    ) {
        const query = filter.trim().toLowerCase();
        const visible = query
            ? items.filter(target => target.search.includes(query))
            : items;
        const selectedCount = items.filter(target => selected.has(target.id)).length;

        return (
            <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 6 }}>
                    <span style={{ flex: 1, fontWeight: 600, whiteSpace: "nowrap" }}>
                        {title}{" "}
                        <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>
                            ({selectedCount}/{items.length})
                        </span>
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
                    maxHeight: 230,
                    overflowY: "auto",
                    border: "1px solid var(--background-modifier-accent)",
                    borderRadius: 8,
                    padding: "6px 8px"
                }}>
                    {visible.length === 0
                        ? <Paragraph>Aucun résultat</Paragraph>
                        : visible.map(target => (
                            <TargetRow
                                key={target.id}
                                target={target}
                                checked={selected.has(target.id)}
                                onToggle={checked => setSelected(previous => {
                                    const next = new Set(previous);
                                    if (checked) next.add(target.id);
                                    else next.delete(target.id);
                                    return next;
                                })}
                            />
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
                    Aucun serveur, salon, MP ou groupe ne sera supprimé.
                </Paragraph>
                <div style={{ height: 10 }} />
                <TextInput
                    value={filter}
                    onChange={setFilter}
                    placeholder="Filtrer les serveurs, amis et groupes..."
                />
                <div style={{ height: 8 }} />
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                    <TextButton variant="secondary" onClick={selectAll}>
                        Tout sélectionner
                    </TextButton>
                    <TextButton variant="secondary" onClick={clearAll}>
                        Tout désélectionner
                    </TextButton>
                    <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--text-muted)" }}>
                        {selectedGuilds.size} serveur(s) · {selectedFriends.size} ami(s) · {selectedGroups.size} groupe(s)
                    </span>
                </div>
                <div style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                    gap: 14
                }}>
                    {renderTargetList("Serveurs", guilds, selectedGuilds, setSelectedGuilds)}
                    {renderTargetList("Amis", friends, selectedFriends, setSelectedFriends)}
                    {renderTargetList("Groupes", groups, selectedGroups, setSelectedGroups)}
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
                    <li>{selectedFriends.size} ami(s) (MP)</li>
                    <li>{selectedGroups.size} groupe(s)</li>
                </ul>
                <Paragraph>
                    Cette action est <strong>irréversible</strong>.
                    Les salons, MP et groupes eux-mêmes ne sont pas supprimés : seuls tes messages le sont.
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
    description: "Ajoute la commande /supall pour supprimer tes propres messages dans les serveurs, MP et groupes que tu choisis, sans supprimer les conversations",
    authors: [Devs.aznoham],
    tags: ["Commands", "Privacy", "Utility"],
    enabledByDefault: true,

    commands: [
        {
            name: "supall",
            description: "Supprime tes propres messages dans les serveurs, MP et groupes que tu choisis",
            inputType: ApplicationCommandInputType.BUILT_IN,
            options: [],
            execute() {
                openModal(modalProps => <SupAllModal {...modalProps} />);
            }
        }
    ]
});
