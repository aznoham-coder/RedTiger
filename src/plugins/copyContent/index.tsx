/*
 * RedTiger, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { definePluginSettings } from "@api/Settings";
import { copyWithToast } from "@utils/discord";
import definePlugin from "@utils/types";
import { Menu, React, showToast } from "@webpack/common";
import { Message } from "@redtiger/discord-types";

const CopyIcon = () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
        <path d="M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z" />
    </svg>
);

function getMessageContent(message: Message) {
    return message.content || "";
}

const copyRender = (message: Message) => {
    const content = getMessageContent(message);
    if (!content) return null;

    return {
        label: "Copier le contenu",
        icon: CopyIcon,
        onClick: async () => {
            await copyWithToast(content, "Contenu copié !");
        }
    };
};

const messageCtx: NavContextMenuPatchCallback = (children, { message }: { message: Message; }) => {
    if (!message || !message.content) return;

    // find copy-text item to insert after
    const idx = children.findIndex(c => c?.props?.id === "copy-text");
    const pos = idx >= 0 ? idx + 1 : children.length;

    children.splice(pos, 0,
        <Menu.MenuItem
            id="redtiger-copy-content"
            label="Copier le contenu (RedTiger)"
            icon={CopyIcon}
            action={async () => {
                await copyWithToast(message.content, "Contenu copié !");
            }}
        />
    );
};

export default definePlugin({
    name: "CopyContent",
    description: "Bouton \"Copier le contenu\" sur les messages (menu + popover) pour copier rapidement le texte d'un message.",
    authors: [{ name: "RedTiger", id: 0n }],
    contextMenus: {
        "message": messageCtx
    },
    messagePopoverButton: {
        icon: CopyIcon,
        render: copyRender
    }
});
