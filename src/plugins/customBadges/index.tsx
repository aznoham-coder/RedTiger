/*
 * RedTiger, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addProfileBadge, BadgePosition, ProfileBadge, removeProfileBadge } from "@api/Badges";
import { definePluginSettings } from "@api/Settings";
import { BaseText } from "@components/BaseText";
import { Button } from "@components/Button";
import { Divider } from "@components/Divider";
import { Flex } from "@components/Flex";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { Margins } from "@utils/margins";
import definePlugin, { OptionType } from "@utils/types";
import { React, TextInput, UserStore, useState } from "@webpack/common";

interface CustomBadge {
    userId: string;
    image: string;
    tooltip: string;
    link?: string;
}

const settings = definePluginSettings({
    badges: {
        type: OptionType.COMPONENT,
        description: "Gérer vos badges personnalisés",
        component: () => <BadgeSettings />
    }
});

function getStoredBadges(): CustomBadge[] {
    const v = (settings.store as any).badgeList;
    return Array.isArray(v) ? v : [];
}

function setStoredBadges(v: CustomBadge[]) {
    (settings.store as any).badgeList = v;
}

function BadgeSettings() {
    const [, forceUpdate] = useState(0);
    const badges = getStoredBadges();
    const me = UserStore.getCurrentUser()?.id ?? "";
    const fileInputs = React.useRef<Record<number, HTMLInputElement | null>>({});

    function update(next: CustomBadge[]) {
        setStoredBadges(next);
        forceUpdate(n => n + 1);
    }

    function updateField(i: number, key: keyof CustomBadge, value: string) {
        const next = badges.slice();
        next[i] = { ...next[i], [key]: value };
        update(next);
    }

    function addBadge() {
        update([...badges, { userId: me, image: "", tooltip: "Custom Badge", link: "" }]);
    }

    function removeBadge(i: number) {
        const next = badges.slice();
        next.splice(i, 1);
        update(next);
    }

    function pickImage(i: number) {
        fileInputs.current[i]?.click();
    }

    function onImageFile(i: number, file: File | null | undefined) {
        if (!file) return;
        if (!file.type.startsWith("image/")) return;
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === "string") {
                updateField(i, "image", reader.result);
            }
        };
        reader.readAsDataURL(file);
    }

    return (
        <div>
            <Paragraph className={Margins.bottom8}>
                Créez des badges personnalisés (comme sur Discord). Indiquez un User ID, une image (URL ou fichier direct) et un texte. Utilisez "*" comme User ID pour afficher le badge à tout le monde.
            </Paragraph>
            <Button onClick={addBadge} variant="primary" size="small" className={Margins.bottom16}>
                Ajouter un badge
            </Button>
            {badges.map((b, i) => (
                <div key={i} style={{ padding: "12px", border: "1px solid var(--background-modifier-accent)", borderRadius: 8, marginBottom: 12 }}>
                    <Heading tag="h5" className={Margins.bottom8}>Badge {i + 1}</Heading>
                    <Paragraph className={Margins.bottom4}>User ID (ou "*")</Paragraph>
                    <TextInput value={b.userId ?? ""} onChange={v => updateField(i, "userId", v)} placeholder={me || "User ID"} />
                    <div style={{ height: 8 }} />
                    <Paragraph className={Margins.bottom4}>Image (URL ou fichier)</Paragraph>
                    <Flex gap="8px" alignItems="center" style={{ marginBottom: 8 }}>
                        <div style={{ flex: 1 }}>
                            <TextInput value={b.image ?? ""} onChange={v => updateField(i, "image", v)} placeholder="https://... ou choisis une image" />
                        </div>
                        <Button onClick={() => pickImage(i)} variant="secondary" size="small">Choisir une image</Button>
                        <input
                            ref={el => { fileInputs.current[i] = el; }}
                            type="file"
                            accept="image/*"
                            style={{ display: "none" }}
                            onChange={e => {
                                onImageFile(i, e.target.files?.[0]);
                                e.target.value = "";
                            }}
                        />
                    </Flex>
                    {b.image ? <img src={b.image} alt="" style={{ width: 40, height: 40, borderRadius: 8, objectFit: "cover", marginBottom: 8 }} /> : null}
                    <Paragraph className={Margins.bottom4}>Texte / Tooltip</Paragraph>
                    <TextInput value={b.tooltip ?? ""} onChange={v => updateField(i, "tooltip", v)} placeholder="Mon badge" />
                    <div style={{ height: 8 }} />
                    <Paragraph className={Margins.bottom4}>Lien (optionnel)</Paragraph>
                    <TextInput value={b.link ?? ""} onChange={v => updateField(i, "link", v)} placeholder="https://..." />
                    <div style={{ height: 8 }} />
                    <Flex gap="8px" alignItems="center">
                        <Button onClick={() => removeBadge(i)} variant="dangerPrimary" size="small">Supprimer</Button>
                        {b.tooltip ? <BaseText size="sm" style={{ color: "var(--text-muted)" }}>{b.tooltip}</BaseText> : null}
                    </Flex>
                </div>
            ))}
            {badges.length === 0 && <Paragraph>Aucun badge configuré.</Paragraph>}
            <Divider className={Margins.top8} />
        </div>
    );
}

const badgeProvider: ProfileBadge = {
    id: "redtiger-custom-badges",
    description: "Custom Badges",
    position: BadgePosition.END,
    getBadges({ userId }) {
        return getStoredBadges()
            .filter(b => b && b.image && b.tooltip && (b.userId === "*" || b.userId === userId))
            .map((b, i) => ({
                id: `redtiger-custom-badge-${i}-${b.userId}`,
                description: b.tooltip,
                iconSrc: b.image,
                link: b.link || undefined,
                position: BadgePosition.END,
            }));
    }
};

export default definePlugin({
    name: "CustomBadges",
    description: "Créez et affichez vos propres badges personnalisés sur les profils (comme les badges Discord)",
    authors: [{ name: "RedTiger", id: 0n }],
    settings,
    start() {
        addProfileBadge(badgeProvider);
    },
    stop() {
        removeProfileBadge(badgeProvider);
    }
});
