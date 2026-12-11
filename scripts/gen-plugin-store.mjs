import { writeFileSync } from "fs";

function unflatten(values) {
    const hydrated = new Array(values.length);
    function hydrate(index) {
        if (index < 0) return index === -1 ? undefined : index === -2 ? undefined : index === -3 ? NaN : index === -4 ? Infinity : index === -5 ? -Infinity : index === -6 ? -0 : undefined;
        if (hydrated[index] !== undefined) return hydrated[index];
        const value = values[index];
        if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number") return value;
        if (Array.isArray(value)) {
            const array = [];
            hydrated[index] = array;
            for (const item of value) array.push(typeof item === "number" ? hydrate(item) : item);
            return array;
        }
        const object = {};
        hydrated[index] = object;
        for (const key of Object.keys(value)) {
            const item = value[key];
            object[key] = typeof item === "number" ? hydrate(item) : item;
        }
        return object;
    }
    return hydrate(0);
}

const clean = (value, max) => {
    if (typeof value !== "string") return "";
    const text = value.replace(/\s+/g, " ").trim();
    return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
};

const response = await fetch("https://betterdiscord.app/plugins/__data.json", {
    headers: { "User-Agent": "RedTiger-PluginShop/1.0" }
});
if (!response.ok) throw new Error(`HTTP ${response.status}`);
const payload = await response.json();
const candidates = (payload?.nodes ?? [])
    .filter(node => node?.type === "data" && Array.isArray(node.data) && node.data.length > 10)
    .map(node => unflatten(node.data))
    .filter(root => Array.isArray(root?.addons));
if (!candidates.length) throw new Error("no addons");
const plugins = candidates[0].addons
    .filter(addon => addon && addon.latestRelease?.rawPath)
    .map(addon => ({
        id: Number(addon.id) || 0,
        name: clean(addon.name, 80),
        description: clean(addon.description, 240),
        author: clean(addon.author?.login?.displayName ?? addon.author?.login?.discordName ?? "Inconnu", 60),
        downloads: Number(addon.downloads) || 0,
        likes: Number(addon.likes) || 0,
        tags: Array.isArray(addon.tags) ? addon.tags.filter(t => typeof t === "string").slice(0, 8) : [],
        version: clean(addon.latestRelease?.version, 24),
        url: String(addon.latestRelease.rawPath).replace(/^http:/, "https:"),
        source: typeof addon.latestRelease?.filePath === "string"
            ? addon.latestRelease.filePath.replace(/^http:/, "https:")
            : `https://betterdiscord.app/plugin/${encodeURIComponent(String(addon.name))}`,
        thumbnail: addon.thumbnail?.id ? `https://betterdiscord.app/image/${addon.thumbnail.id}` : undefined,
        createdAt: Array.isArray(addon.creationDate) ? Date.parse(addon.creationDate[1]) || 0 : Number(addon.creationDate) || 0
    }))
    .filter(plugin => /^https:\/\//.test(plugin.url) && /\.js(?:\?.*)?$/i.test(plugin.url))
    .sort((a, b) => b.downloads - a.downloads);

const catalog = {
    generatedAt: new Date().toISOString(),
    source: "https://betterdiscord.app/plugins",
    count: plugins.length,
    plugins
};

writeFileSync(new URL("../themes/plugin-store.json", import.meta.url), JSON.stringify(catalog, null, 2) + "\n");
console.log("wrote", plugins.length, "plugins");
