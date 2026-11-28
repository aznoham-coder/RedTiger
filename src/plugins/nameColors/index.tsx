/*
 * RedTiger, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { Flex } from "@components/Flex";
import { Margins } from "@utils/margins";
import { Paragraph } from "@components/Paragraph";
import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { TextInput } from "@webpack/common";
import definePlugin, { OptionType } from "@utils/types";
import { React } from "@webpack/common";

interface NameColor {
    userId: string;
    color: string;
}

const settings = definePluginSettings({
    colors: {
        type: OptionType.COMPONENT,
        description: "Couleurs des pseudos",
        component: () => <NameColorsSettings />
    }
});

export function getColors(): NameColor[] {
    try {
        const raw = localStorage.getItem("redtiger-name-colors");
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function saveColors(c: NameColor[]) {
    try {
        localStorage.setItem("redtiger-name-colors", JSON.stringify(c));
    } catch { }
}

function NameColorsSettings() {
    const [, forceUpdate] = React.useState(0);
    const colors = getColors();

    function update(next: NameColor[]) {
        saveColors(next);
        forceUpdate(n => n + 1);
    }

    function updateField(i: number, key: keyof NameColor, value: string) {
        const next = colors.slice();
        next[i] = { ...next[i], [key]: value };
        update(next);
    }

    return (
        <div>
            <Paragraph className={Margins.bottom8}>
                Rends le pseudo de quelqu'un en couleur dans le chat. Utilise un User ID et un code couleur (ex: #ff0000).
            </Paragraph>
            <Button
                onClick={() => update([...colors, { userId: "", color: "#ff0000" }])}
                variant="primary"
                size="small"
                className={Margins.bottom16}
            >
                Ajouter une couleur
            </Button>
            {colors.map((c, i) => (
                <div key={i} style={{ padding: "12px", border: "1px solid var(--background-modifier-accent)", borderRadius: 8, marginBottom: 12 }}>
                    <Heading tag="h5" className={Margins.bottom8}>Couleur {i + 1}</Heading>
                    <Paragraph className={Margins.bottom4}>User ID</Paragraph>
                    <TextInput value={c.userId} onChange={v => updateField(i, "userId", v)} placeholder="User ID" />
                    <div style={{ height: 8 }} />
                    <Paragraph className={Margins.bottom4}>Couleur (#hex)</Paragraph>
                    <Flex gap="8px" alignItems="center">
                        <TextInput value={c.color} onChange={v => updateField(i, "color", v)} placeholder="#ff0000" />
                        <div style={{ width: 24, height: 24, background: c.color, borderRadius: 6 }} />
                        <Button variant="dangerPrimary" size="small" onClick={() => { const next = colors.slice(); next.splice(i, 1); update(next); }}>Supprimer</Button>
                    </Flex>
                </div>
            ))}
            {colors.length === 0 && <Paragraph>Aucune couleur configurée.</Paragraph>}
        </div>
    );
}

function colorFor(userId: string | undefined) {
    if (!userId) return undefined;
    return getColors().find(c => c.userId === userId)?.color;
}

export default definePlugin({
    name: "NameColors",
    description: "Colorie les pseudos dans le chat (par utilisateur, configurable dans les paramètres du plugin).",
    authors: [{ name: "RedTiger", id: 0n }],
    settings,
    patches: [
        // Chat mentions
        {
            find: ".USER_MENTION)",
            replacement: [
                {
                    match: /(?<=user:(\i),guildId:([^,]+?),.{0,100}?children:\i=>\i)\((\i)\)/,
                    replace: "({...$3,color:$self.customColor($1?.id)})"
                }
            ],
            predicate: () => true,
            noWarn: true
        }
    ],
    customColor(userId: string | undefined) {
        return colorFor(userId);
    }
});

