/*
 * RedTiger, a Discord client mod
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ChatBarButton, ChatBarButtonFactory } from "@api/ChatButtons";
import { UploadIcon } from "@components/Icons";
import { insertTextIntoChatInputBox, sendMessage } from "@utils/discord";
import definePlugin from "@utils/types";
import { CloudUpload } from "@redtiger/discord-types";
import { showToast } from "@webpack/common";

const EXTERNAL_UPLOAD_THRESHOLD = 10 * 1024 * 1024; // 10MB: use external for larger files

async function uploadToProvider(file: File): Promise<string> {
    // Catbox (permanent, reliable DIRECT link) - works for exe & videos, max 200MB
    try {
        const form = new FormData();
        form.append("reqtype", "fileupload");
        form.append("fileToUpload", file, file.name);
        const res = await fetch("https://catbox.moe/user/api.php", { method: "POST", body: form });
        const text = (await res.text()).trim();
        if (res.ok && text.startsWith("https://files.catbox.moe/")) return text;
    } catch { }

    // Litterbox (temporary catbox, DIRECT link, max 1GB, expires after 72h)
    try {
        const form = new FormData();
        form.append("reqtype", "fileupload");
        form.append("time", "72h");
        form.append("fileToUpload", file, file.name);
        const res = await fetch("https://litterbox.catbox.moe/resources/internals/api.php", { method: "POST", body: form });
        const text = (await res.text()).trim();
        if (res.ok && text.startsWith("https://litter.catbox.moe/")) return text;
    } catch { }

    // Gofile (large files fallback; page to download)
    try {
        const serversRes = await fetch("https://api.gofile.io/servers");
        const servers = await serversRes.json();
        const srv = servers?.data?.servers?.[0]?.name;
        if (srv) {
            const form = new FormData();
            form.append("file", file, file.name);
            const res = await fetch(`https://${srv}.gofile.io/contents/uploadfile`, { method: "POST", body: form });
            const json = await res.json();
            const url = json?.data?.downloadPage;
            if (url) return url;
        }
    } catch { }

    // Tmpfiles (24h, 100MB max)
    try {
        const form = new FormData();
        form.append("file", file, file.name);
        const res = await fetch("https://tmpfiles.org/api/v1/upload", { method: "POST", body: form });
        const json = await res.json();
        const url: string | undefined = json?.data?.url;
        if (url && url.startsWith("https://")) {
            return url.replace("tmpfiles.org/", "tmpfiles.org/dl/");
        }
    } catch { }

    throw new Error("all providers failed");
}

async function pickAndUploadFiles() {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;

    input.onchange = async () => {
        const files = Array.from(input.files ?? []);
        input.remove();
        if (!files.length) return;

        showToast({ text: `Upload de ${files.length} fichier(s) en cours...` });

        const links: string[] = [];
        for (const file of files) {
            try {
                showToast({ text: `Upload: ${file.name}` });
                const url = await uploadToProvider(file);
                links.push(url);
            } catch (e) {
                console.error("[LargeFileUpload] failed", file.name, e);
                showToast({ text: `Échec upload: ${file.name}`, variant: "critical" });
            }
        }

        if (links.length) {
            insertTextIntoChatInputBox((links.length ? "\n" : "") + links.join("\n") + "\n");
            showToast({ text: `${links.length} fichier(s) uploadé(s) (lien inséré)`, variant: "success" });
        }
    };

    input.click();
}

async function handleLargeUpload(upload: CloudUpload) {
    try {
        const file: File | undefined = upload?.item?.file;
        if (!file) return;
        if (file.size <= EXTERNAL_UPLOAD_THRESHOLD) return;

        try { upload.cancel?.(); } catch { }

        showToast({ text: `Fichier volumineux détecté, upload externe: ${file.name}` });
        const url = await uploadToProvider(file);

        try {
            sendMessage(upload.channelId, { content: url });
            showToast({ text: `Lien envoyé: ${file.name}`, variant: "success" });
        } catch {
            insertTextIntoChatInputBox(url + "\n");
            showToast({ text: `Lien prêt (collé dans le chat): ${file.name}`, variant: "success" });
        }
    } catch (e) {
        console.error("[LargeFileUpload] native intercept failed", e);
        showToast({ text: `Échec upload externe: ${upload?.filename ?? "fichier"}`, variant: "critical" });
        try {
            const file: File | undefined = upload?.item?.file;
            if (file) showToast({ text: `Utilise le bouton LargeFileUpload pour réessayer: ${file.name}`, variant: "critical" });
        } catch { }
    }
}

const LargeFileUploadButton: ChatBarButtonFactory = ({ isMainChat }) => {
    if (!isMainChat) return null;

    return (
        <ChatBarButton
            tooltip="Uploader un gros fichier/vidéo (sans limite Nitro, via lien)"
            onClick={pickAndUploadFiles}
        >
            <UploadIcon />
        </ChatBarButton>
    );
};

export default definePlugin({
    name: "LargeFileUpload",
    description: "Envoie des vidéos/fichiers sans la limite Nitro: bouton dédié et interception des fichiers volumineux (>10 Mo) pour les uploader en externe et envoyer le lien.",
    authors: [{ name: "RedTiger", id: 0n }],
    chatBarButton: {
        icon: UploadIcon,
        render: LargeFileUploadButton
    },
    patches: [
        {
            find: "async uploadFiles(",
            replacement: {
                match: /async uploadFiles\((\i)\)\{/,
                replace: "$1=$self.filterUploads($1);if(!$1.length)return;"
            }
        }
    ],
    filterUploads(uploads: CloudUpload[]) {
        const list = uploads ?? [];
        const keep: CloudUpload[] = [];
        try {
            for (const u of list) {
                const file = u?.item?.file;
                const size = file?.size ?? 0;
                if (file && size > EXTERNAL_UPLOAD_THRESHOLD) {
                    void handleLargeUpload(u);
                } else {
                    keep.push(u);
                }
            }
        } catch (e) {
            console.error("[LargeFileUpload] filterUploads error", e);
            return list;
        }
        return keep;
    }
});
