/*
 * RedTiger, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import definePlugin from "@utils/types";

export default definePlugin({
    name: "NitroProfileUnlock",
    description: "Tentatives de déblocage UI Nitro/profil côté client (limité). Utilise FakeNitro, FakeProfileThemes, Decor, USRBG et CustomBadges pour les alternatives.",
    authors: [{ name: "RedTiger", id: 0n }],
    // Désactivé temporairement: les patchs agressifs peuvent provoquer des crashs (GIF/autocollants, etc.).
    patches: []
});
