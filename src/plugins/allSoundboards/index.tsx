/*
 * RedTiger, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import definePlugin from "@utils/types";

export default definePlugin({
    name: "AllSoundboards",
    description: "Permet d'utiliser les sons du soundboard de tous tes serveurs dans les salons vocaux (quand possible côté client).",
    authors: [{ name: "RedTiger", id: 0n }],
    patches: [
        {
            find: 'type:"GUILD_SOUNDBOARD_SOUND_CREATE"',
            replacement: {
                match: /(?<=type:"(?:SOUNDBOARD_SOUNDS_RECEIVED|GUILD_SOUNDBOARD_SOUND_CREATE|GUILD_SOUNDBOARD_SOUND_UPDATE|GUILD_SOUNDBOARD_SOUNDS_UPDATE)".{0,400}?available:)\i\.available/g,
                replace: "true"
            },
            noWarn: true
        },
        {
            find: "canUseCustomSoundboardEverywhere",
            replacement: {
                match: /canUseCustomSoundboardEverywhere:\i/g,
                replace: "canUseCustomSoundboardEverywhere:()=>true"
            },
            noWarn: true
        },
        {
            find: "canUseSoundboardEverywhere",
            replacement: {
                match: /canUseSoundboardEverywhere:\i/g,
                replace: "canUseSoundboardEverywhere:()=>true"
            },
            noWarn: true
        },
        {
            find: "isSoundboardEnabled",
            replacement: {
                match: /isSoundboardEnabled:\i/g,
                replace: "isSoundboardEnabled:()=>true"
            },
            noWarn: true
        }
    ]
});