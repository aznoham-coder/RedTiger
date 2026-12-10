// Génère themes/store.json depuis https://betterdiscord.app/themes/__data.json
// Le format SvelteKit "__data.json" est un tableau aplati (devalue) : les nombres
// sont des références vers d'autres indices du tableau.
import fs from "node:fs";
import path from "node:path";

import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function unflatten(values) {
    const hydrated = new Array(values.length);
    const HOLE = -2, NAN = -3, POS_INF = -4, NEG_INF = -5, NEG_ZERO = -6;

    function hydrate(index) {
        if (index < 0) {
            switch (index) {
                case -1: return undefined;
                case HOLE: return undefined;
                case NAN: return NaN;
                case POS_INF: return Infinity;
                case NEG_INF: return -Infinity;
                case NEG_ZERO: return -0;
                default: return undefined;
            }
        }
        if (hydrated[index] !== undefined) return hydrated[index];

        const v = values[index];
        if (v === null || typeof v === "string" || typeof v === "boolean" || typeof v === "number") return v;

        if (Array.isArray(v)) {
            const arr = [];
            hydrated[index] = arr;
            for (const item of v) arr.push(typeof item === "number" ? hydrate(item) : item);
            return arr;
        }

        const obj = {};
        hydrated[index] = obj;
        for (const key of Object.keys(v)) {
            const item = v[key];
            obj[key] = typeof item === "number" ? hydrate(item) : item;
        }
        return obj;
    }

    return hydrate(0);
}

function cleanText(value, max) {
    if (typeof value !== "string") return "";
    const text = value.replace(/\s+/g, " ").trim();
    return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

const response = await fetch("https://betterdiscord.app/themes/__data.json", {
    headers: { "user-agent": "RedTiger-ThemeStore/1.0" }
});
if (!response.ok) throw new Error(`HTTP ${response.status}`);
const payload = await response.json();

const candidates = (payload.nodes ?? [])
    .filter(n => n?.type === "data" && Array.isArray(n.data) && n.data.length > 10)
    .map(n => unflatten(n.data))
    .filter(root => Array.isArray(root?.addons));

if (candidates.length === 0) throw new Error("No addons array found");
const addons = candidates[0].addons;

const themes = addons
    .filter(a => a && a.latestRelease?.rawPath)
    .map(a => ({
        id: Number(a.id) || 0,
        name: cleanText(a.name, 80),
        description: cleanText(a.description, 200),
        author: cleanText(a.author?.login?.displayName ?? a.author?.login?.discordName ?? "Inconnu", 60),
        downloads: Number(a.downloads) || 0,
        likes: Number(a.likes) || 0,
        tags: Array.isArray(a.tags) ? a.tags.filter(t => typeof t === "string").slice(0, 8) : [],
        version: cleanText(a.latestRelease?.version, 24),
        url: String(a.latestRelease.rawPath).replace(/^http:/, "https:"),
        source: typeof a.latestRelease?.filePath === "string" ? a.latestRelease.filePath.replace(/^http:/, "https:") : undefined,
        thumbnail: a.thumbnail?.id ? `https://betterdiscord.app/image/${a.thumbnail.id}` : undefined,
        createdAt: Array.isArray(a.creationDate) ? Date.parse(a.creationDate[1]) || 0 : Number(a.creationDate) || 0
    }))
    .filter(t => /^https:\/\//.test(t.url) && /\.css(\?.*)?$/.test(t.url));

themes.sort((a, b) => b.downloads - a.downloads);

const store = {
    generatedAt: new Date().toISOString(),
    source: "https://betterdiscord.app/themes",
    count: themes.length,
    themes
};

const outFile = path.join(ROOT, "themes", "store.json");
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(store), "utf8");

console.log(`themes: ${themes.length}`);
console.log(`size: ${(fs.statSync(outFile).size / 1024).toFixed(1)} KiB`);
for (const t of themes.slice(0, 5)) {
    console.log(`- ${t.name} | ${t.author} | ${t.downloads} dl | ${t.tags.join(",")} | ${t.url}`);
}
