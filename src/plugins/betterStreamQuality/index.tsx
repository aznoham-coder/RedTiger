/*
 * RedTiger, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { ScreenshareIcon } from "@components/Icons";
import definePlugin from "@utils/types";
import { findByPropsLazy } from "@webpack";
import { ApplicationStreamingStore, FluxDispatcher, Menu } from "@webpack/common";

const ApplicationStreamSettingsStore = findByPropsLazy("getSettings", "getState");
const StreamQualityUtils = findByPropsLazy("getApplicationStreamPreset", "getApplicationResolution");
const VoiceUtils = findByPropsLazy("updateRemoteWants", "setGoLiveSource");
const GoLiveModalUtils = findByPropsLazy("openStreamSettings");

type Quality = { label: string; resolution: number; fps: number; };

const QUALITIES: Quality[] = [
    { label: "Source (max)", resolution: 0, fps: 60 },
    { label: "1080p 60fps", resolution: 1080, fps: 60 },
    { label: "1080p 30fps", resolution: 1080, fps: 30 },
    { label: "720p 60fps", resolution: 720, fps: 60 },
    { label: "720p 30fps", resolution: 720, fps: 30 },
    { label: "480p 30fps", resolution: 480, fps: 30 },
];

function applyWatchQuality(stream: any, q: Quality) {
    const { channelId, guildId, ownerId, streamKey } = stream ?? {};
    const resolution = q.resolution || 2160;
    const fps = q.fps || 60;

    // Try common dispatches/actions (best-effort across Discord versions)
    try {
        FluxDispatcher.dispatch({
            type: "STREAM_UPDATE_SETTINGS",
            streamKey,
            settings: { resolution, fps }
        });
    } catch { }

    try {
        FluxDispatcher.dispatch({
            type: "APPLICATION_STREAM_UPDATE_SETTINGS",
            streamKey,
            preset: { resolution, fps }
        });
    } catch { }

    try {
        FluxDispatcher.dispatch({
            type: "STREAM_WATCH_SETTINGS_UPDATE",
            streamKey,
            resolution,
            fps
        });
    } catch { }

    try {
        ApplicationStreamSettingsStore?.setState?.({
            selectedResolution: resolution,
            selectedFPS: fps
        });
    } catch { }

    try {
        ApplicationStreamSettingsStore?.updateSettings?.({ resolution, fps });
    } catch { }

    try {
        const conn = (window as any).DiscordNative?.mediaEngine?.getMediaEngine?.();
        conn?.setGoLiveSource?.({ qualityOptions: { resolution, frameRate: fps } });
    } catch { }

    try {
        (VoiceUtils as any)?.updateRemoteWants?.(ownerId, { resolution, fps, pixelCount: resolution * (resolution * 16 / 9) });
    } catch { }

    try {
        (VoiceUtils as any)?.updateRemoteWants?.({ resolution, fps });
    } catch { }

    try {
        FluxDispatcher.dispatch({
            type: "STREAM_WATCH",
            streamKey,
            allowMultiple: true
        });
    } catch { }
}

function makeQualityMenu(stream: any) {
    return (
        <Menu.MenuItem
            id="vc-better-stream-quality"
            label="Qualité du stream"
        >
            {QUALITIES.map(q => (
                <Menu.MenuItem
                    key={q.label}
                    id={`vc-better-stream-quality-${q.resolution}-${q.fps}`}
                    label={q.label}
                    action={() => applyWatchQuality(stream, q)}
                />
            ))}
        </Menu.MenuItem>
    );
}

const addContext: NavContextMenuPatchCallback = (children, props: any) => {
    let stream = props?.stream;
    if (!stream && props?.user?.id) {
        try {
            stream = ApplicationStreamingStore.getAnyStreamForUser(props.user.id);
        } catch { }
    }
    if (!stream) return;

    children.push(<Menu.MenuSeparator />, makeQualityMenu(stream));
};

export default definePlugin({
    name: "BetterStreamQuality",
    description: "Débloque et améliore les options de qualité pour regarder les streams (ajoute un menu de qualité au clic droit sur un stream).",
    authors: [{ name: "RedTiger", id: 0n }],
    contextMenus: {
        "stream-context": addContext,
        "user-context": addContext,
        "watch-stream-context": addContext as any,
    },
    patches: [
        {
            find: "ApplicationStreamSettingRequirements",
            replacement: [
                {
                    match: /maxResolution:\i,maxFrameRate:\i/g,
                    replace: "maxResolution:2160,maxFrameRate:120"
                },
                {
                    match: /maxResolution:\d+,maxFrameRate:\d+/g,
                    replace: "maxResolution:2160,maxFrameRate:120"
                }
            ]
        },
        {
            find: "#{intl::STREAM_FPS_OPTION}",
            replacement: [
                {
                    match: /guildPremiumTier:\i\.\i\.TIER_\d,?/g,
                    replace: ""
                },
                {
                    match: /guildPremiumTier:\i\.\i\.TIER_\d/g,
                    replace: "3"
                },
                {
                    match: /premiumType:\i\.\i\.TIER_\d/g,
                    replace: "2"
                }
            ]
        },
        {
            find: "#{intl::STREAM_RESOLUTION_OPTION}",
            replacement: [
                {
                    match: /guildPremiumTier:\i\.\i\.TIER_\d,?/g,
                    replace: ""
                },
                {
                    match: /premiumType:\i\.\i\.TIER_\d/g,
                    replace: "2"
                }
            ]
        },
        {
            find: "canUseHighVideoUploadQuality:",
            replacement: {
                match: /canUseHighVideoUploadQuality:\i/,
                replace: "canUseHighVideoUploadQuality:()=>true"
            }
        },
        {
            find: "canStreamQuality:",
            replacement: {
                match: /canStreamQuality:\i/,
                replace: "canStreamQuality:()=>true"
            }
        }
    ]
});
