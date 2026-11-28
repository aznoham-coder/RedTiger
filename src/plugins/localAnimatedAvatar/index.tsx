/*
 * RedTiger, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { Paragraph } from "@components/Paragraph";
import { Button } from "@components/Button";
import { TextInput } from "@webpack/common";
import definePlugin, { OptionType } from "@utils/types";
import { React, UserStore, IconUtils } from "@webpack/common";

const settings = definePluginSettings({
    gifUrl: {
        type: OptionType.COMPONENT,
        description: "Avatar animé local",
        component: () => <AvatarSettings />
    }
});

function getGifUrl(): string {
    try {
        return localStorage.getItem("redtiger-local-animated-avatar") ?? "";
    } catch {
        return "";
    }
}

function setGifUrl(url: string) {
    try {
        localStorage.setItem("redtiger-local-animated-avatar", url);
    } catch { }
}

function AvatarSettings() {
    const [url, setUrl] = React.useState(getGifUrl());
    const [preview, setPreview] = React.useState(getGifUrl());

    return (
        <div>
            <Paragraph className="redtiger-margins-bottom8">
                Colle ici le lien d'un GIF animé (ex: https://.../mon-avatar.gif). Il sera utilisé comme TON avatar partout où TOI tu le vois (les autres verront ton avatar normal).
            </Paragraph>
            <TextInput value={url} onChange={setUrl} placeholder="https://media.tenor.com/xxx/mon-gif.gif" />
            <div style={{ height: 8 }} />
            <Button
                variant="primary"
                size="small"
                onClick={() => {
                    setGifUrl(url);
                    setPreview(url);
                }}
            >
                Appliquer
            </Button>
            <div style={{ height: 8 }} />
            {preview ? <img src={preview} alt="" style={{ width: 48, height: 48, borderRadius: 9999, objectFit: "cover" }} /> : null}
        </div>
    );
}

const me = () => UserStore.getCurrentUser()?.id;

export default definePlugin({
    name: "LocalAnimatedAvatar",
    description: "Affiche un avatar animé (GIF) uniquement pour toi (apparence locale). Les autres verront ton avatar normal.",
    authors: [{ name: "RedTiger", id: 0n }],
    settings,
    patches: [
        {
            find: "getUserAvatarURL",
            replacement: {
                match: /getUserAvatarURL\((\i)\)\{return ([^}]+)\}/,
                replace: "getUserAvatarURL($1){if($self.shouldReplace($1))return $self.getGif();return $2;}"
            },
            noWarn: true
        }
    ],
    shouldReplace(props: any) {
        try {
            const id = props?.user?.id ?? props?.userId;
            if (!id || !getGifUrl()) return false;
            return id === me();
        } catch {
            return false;
        }
    },
    getGif() {
        return getGifUrl();
    }
});
