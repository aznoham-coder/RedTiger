// Génère themes/github-store.json depuis la recherche GitHub « discord theme ».
// Le catalogue BetterDiscord (themes/store.json) reste la source principale ;
// ce fichier ajoute les thèmes hébergés sur GitHub, avec leurs étoiles, forks,
// abonnés et des aperçus extraits du README / du dépôt.
//
// Utilisation :
//   GITHUB_TOKEN=ghp_xxx node scripts/gen-github-store.mjs
// ou, avec GitHub CLI :
//   $env:GITHUB_TOKEN = (gh auth token); node scripts/gen-github-store.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
const API = "https://api.github.com";
const BRANCH_FALLBACK = "main";

const SEARCH_QUERIES = [
    "topic:discord-theme",
    "topic:betterdiscord-theme",
    "topic:vencord-theme",
    "topic:replugged-theme",
    "topic:powercord-theme",
    "discord theme in:name,description"
];

const THEME_TOPICS = new Set([
    "discord-theme",
    "discord-themes",
    "betterdiscord-theme",
    "betterdiscord-themes",
    "vencord-theme",
    "vencord-themes",
    "replugged-theme",
    "replugged-themes",
    "powercord-theme",
    "powercord-themes"
]);

const BLOCKED_TOPICS = new Set([
    "discord-client",
    "discord-clients",
    "discord-mod",
    "discord-mods",
    "discord-bot",
    "discord-bots",
    "discord-plugins",
    "discord-plugin",
    "client",
    "clients",
    "mod",
    "mods",
    "bot",
    "bots",
    "plugins",
    "plugin",
    "linux",
    "dotfiles",
    "wallpaper",
    "wallpapers",
    "operating-system",
    "os",
    "proxmox",
    "soundcloud",
    "music",
    "vscode-extension",
    "browser-extension",
    "obsidian",
    "hacktoberfest"
]);

const BLOCKED_PATTERNS = [
    /\b(?:discord|discordapp)\s+(?:client|bot|mod|mods|plugin|plugins|api|clone|website|launcher)\b/i,
    /\b(?:client|alternative client|custom client|client mod|discord mod)\b/i,
    /\b(?:proxmox|wallpaper|dotfiles|operating system|linux distro|soundcloud|music player|spotify|vscode|browser extension|obsidian)\b/i,
    /\b(?:awesome list|curated list|resources|collection of plugins)\b/i,
    /\b(?:addons?|plugins?)\s+(?:and|&)\s+themes?\b/i,
    /\b(?:themes?)\s+(?:and|&)\s+(?:plugins?|addons?)\b/i,
    /\b(?:chat app|desktop app|electron app|chat client)\b/i,
    /\b(?:generator|generates|dynamically generates|extract)\b/i,
    /\b(?:status icons|server list|indicators?)\b/i
];

const BLOCKED_NAMES = /(?:^|[-_.])(?:addons?|plugins?|snippets?|resources|templates?|generator|pywal|themer|fonts?|userarea|titlebar|bubble-bar|operagx|themelings|discordcss|classnames|learn|activity)(?:[-_.]|$)|icons?$|themes?[-_]?(?:and|&)[-_]?plugins?|themesandplugins/i;

const BLOCKED_DESCRIPTIONS = /\b(?:collection|addons?|plugins?|snippets?|guide|template|generator|generates|extract|themer|class(?:es|names?)?|sillytavern|android|xposed|proxmox|obsidian|vscode|browser extension|operating system|wallpaper|dotfiles|soundcloud|music player|pywal|ex-theme|moved to)\b/i;

const COLLECTION_NAMES = new Set([
    "themes",
    "discord-theme",
    "discord-themes",
    "betterdiscord-theme",
    "betterdiscord-themes",
    "vencord-themes",
    "themes-folder"
]);

const BLOCKED_IMAGE = /(?:^|[/_.-])(?:icon|icons|logo|logos|badge|badges|favicon|avatar|avatars|sprite)(?:[/_.-]|$)/i;
const BAD_IMAGE_HOST = /(?:shields\.io|badgen\.net|badge|visitor-badge|hits\.se|count\.glypx)/i;

const IMAGE_HOSTS = [
    "raw.githubusercontent.com",
    "github.com",
    "githubusercontent.com",
    "github.io",
    "githubassets.com",
    "imgur.com",
    "i.ibb.co",
    "i.pinimg.com",
    "files.catbox.moe",
    "cdn.discordapp.com",
    "media.discordapp.net",
    "cdn.jsdelivr.net",
    "betterdiscord.app"
];

const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "RedTiger-GitHubThemeStore/1.0"
};
if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;

async function api(url, options = {}) {
    const response = await fetch(url, { ...options, headers: { ...headers, ...options.headers } });
    if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new Error(`HTTP ${response.status} ${url} ${text.slice(0, 200)}`);
    }
    const remaining = response.headers.get("x-ratelimit-remaining");
    if (remaining) process.stdout.write(`\r[rate ${remaining}] `);
    return response;
}

async function apiJson(url, options) {
    return (await api(url, options)).json();
}

function cleanText(value, max) {
    if (typeof value !== "string") return "";
    const text = value.replace(/\s+/g, " ").trim();
    return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

function isThemeRepo(repo) {
    const topics = (repo.topics ?? []).map(t => t.toLowerCase());
    const name = repo.name ?? "";
    const description = repo.description ?? "";
    const haystack = `${name} ${description} ${topics.join(" ")}`;
    const hasThemeTopic = topics.some(t => THEME_TOPICS.has(t));
    const mentionsTheme = /theme/i.test(haystack) && /discord/i.test(haystack);

    if (!hasThemeTopic && !mentionsTheme) return false;
    if (!description.trim()) return false;
    if (topics.some(t => BLOCKED_TOPICS.has(t))) return false;
    if (repo.archived) return false;
    if (COLLECTION_NAMES.has(name.toLowerCase())) return false;
    if (BLOCKED_NAMES.test(name)) return false;
    if (BLOCKED_DESCRIPTIONS.test(description)) return false;
    if (BLOCKED_PATTERNS.some(re => re.test(haystack))) return false;
    if (/<[a-z][\s\S]*>/i.test(description)) return false;

    return true;
}

function scoreCss(file, repoName) {
    const lower = file.toLowerCase();
    const depth = lower.split("/").length - 1;
    let score = 0;

    if (lower.endsWith(".theme.css")) score += 50;
    if (lower.startsWith("build/")) score += 35;
    if (lower.startsWith("dist/")) score += 30;
    if (lower.startsWith("clients/")) score += 20;
    if (lower.includes(repoName.toLowerCase())) score += 10;
    score -= depth * 10;
    if (/flavou?r|variant|preset|theme\//.test(lower)) score -= 20;
    if (/\.user\.css$/.test(lower)) score -= 25;
    if (/\.min\.css$/.test(lower)) score -= 10;
    if (/\.module\.css$/.test(lower)) score -= 60;

    return score;
}

function pickCss(files, repoName) {
    const candidates = files.filter(file => {
        if (!/\.css$/i.test(file)) return false;
        if (/node_modules|(?:^|\/)docs?\//i.test(file)) return false;
        if (/(?:^|\/)(?:src|modules?|components?|addons?|community|deprecated|examples?|tests?|demos?|dev)\//i.test(file)) return false;
        if (/(?:^|\/)(?:config|variables?|colou?rs?|fonts?|font-face|bootstrap|kernel|hooks|keyframes|common|general|utils?|helpers?|mixins?|reset|normalize|animations?|transitions?)[^/]*\.css$/i.test(file)) return false;
        return true;
    });

    if (candidates.length === 0) return null;

    const best = list => list.sort((a, b) => scoreCss(b, repoName) - scoreCss(a, repoName) || a.length - b.length)[0];

    const themeFiles = candidates.filter(file => /\.theme\.css$/i.test(file));
    if (themeFiles.length > 0) return best(themeFiles);

    const named = candidates.filter(file => {
        const lower = file.toLowerCase();
        const depth = lower.split("/").length - 1;
        const filename = lower.split("/").pop();
        return /(?:^|\/)(?:build|dist|clients?)\//.test(lower)
            || (depth <= 1 && /(?:^|\/)(?:main|index|style|theme|discord|mod)[^/]*\.css$/.test(lower))
            || filename.includes(repoName.toLowerCase());
    });
    if (named.length > 0) return best(named);

    const rootFiles = candidates.filter(file => !file.includes("/"));
    if (rootFiles.length === 1) return rootFiles[0];

    return null;
}

function isAllowedImage(url) {
    try {
        const host = new URL(url).hostname.toLowerCase();
        return IMAGE_HOSTS.some(allowed => host === allowed || host.endsWith(`.${allowed}`));
    } catch {
        return false;
    }
}

function resolveImageUrl(url, fullName, branch) {
    let value = url.trim().replace(/^<|>$/g, "").replace(/&amp;/g, "&");
    if (!value || value.startsWith("data:")) return null;
    if (value.startsWith("//")) value = `https:${value}`;

    const blob = value.match(/^https?:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/([^/]+)\/([^?#]+)(?:\?[^#]*)?$/i);
    if (blob) {
        return `https://raw.githubusercontent.com/${blob[1]}/${blob[2]}/${blob[3]}`;
    }

    if (!/^https?:\/\//i.test(value)) {
        if (value.startsWith("/")) {
            return `https://raw.githubusercontent.com/${fullName}/${branch}${value}`;
        }
        return `https://raw.githubusercontent.com/${fullName}/${branch}/${value.replace(/^\.\//, "")}`;
    }

    return value;
}

function extractImages(readme, files, fullName, branch, thumbnailFallback) {
    const found = [];
    const add = raw => {
        const resolved = resolveImageUrl(raw, fullName, branch);
        if (!resolved) return;
        if (BAD_IMAGE_HOST.test(resolved) || BLOCKED_IMAGE.test(resolved)) return;
        if (!isAllowedImage(resolved)) return;
        if (!/\.(?:png|jpe?g|gif|webp|avif|svg)(?:[?#].*)?$/i.test(resolved) && !/user-attachments|githubassets/i.test(resolved)) return;
        if (!found.includes(resolved)) found.push(resolved);
    };

    for (const match of readme.matchAll(/!\[[^\]]*]\(\s*<?([^)\s>]+)/g)) add(match[1]);
    for (const match of readme.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) add(match[1]);

    if (found.length < 4) {
        const repoImages = files
            .filter(file => /\.(?:png|jpe?g|webp|avif|gif)$/i.test(file))
            .filter(file => !BLOCKED_IMAGE.test(file))
            .filter(file => /(?:^|\/)(?:assets?|images?|previews?|screenshots?|screens|showcase|media|docs?)\//i.test(file) || /(?:preview|screenshot|showcase|banner|cover)/i.test(file))
            .sort((a, b) => {
                const score = file => {
                    let value = 0;
                    if (/preview|screenshot|showcase/i.test(file)) value += 20;
                    if (/banner|cover/i.test(file)) value += 10;
                    value -= (file.split("/").length - 1) * 4;
                    return value;
                };
                return score(b) - score(a);
            })
            .slice(0, 6);

        for (const file of repoImages) {
            add(`https://raw.githubusercontent.com/${fullName}/${branch}/${file}`);
        }
    }

    const images = found.slice(0, 8);
    if (images.length < 2) images.push(thumbnailFallback);

    return [...new Set(images)].slice(0, 8);
}

async function mapLimit(items, limit, fn) {
    const results = new Array(items.length);
    let index = 0;

    async function worker() {
        while (index < items.length) {
            const current = index++;
            results[current] = await fn(items[current], current);
        }
    }

    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}

async function collectSearchResults() {
    const byName = new Map();

    for (const query of SEARCH_QUERIES) {
        const url = `${API}/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=100`;
        try {
            const data = await apiJson(url);
            for (const repo of data.items ?? []) {
                if (!byName.has(repo.full_name)) byName.set(repo.full_name, repo);
            }
            console.log(`search ${query}: ${data.total_count} résultats, ${data.items?.length ?? 0} récupérés`);
        } catch (error) {
            console.warn(`search ${query} échoué: ${error.message}`);
        }
    }

    return [...byName.values()];
}

async function buildEntry(searchRepo) {
    let repo = searchRepo;
    try {
        repo = await apiJson(`${API}/repos/${searchRepo.full_name}`);
    } catch (error) {
        console.warn(`details ${searchRepo.full_name} échoué: ${error.message}`);
    }

    const [owner, name] = repo.full_name.split("/");
    const branch = repo.default_branch || BRANCH_FALLBACK;
    const repoUrl = repo.html_url;

    let files = [];
    try {
        const tree = await apiJson(`${API}/repos/${repo.full_name}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
        files = (tree.tree ?? []).filter(item => item.type === "blob").map(item => item.path);
    } catch (error) {
        console.warn(`tree ${repo.full_name} échoué: ${error.message}`);
    }

    let readme = "";
    try {
        readme = await (await api(`${API}/repos/${repo.full_name}/readme`, {
            headers: { Accept: "application/vnd.github.raw+json" }
        })).text();
    } catch {
        // Un dépôt sans README reste utilisable (aperçu OpenGraph).
    }

    let cssPath = pickCss(files, name);
    let installUrl = cssPath
        ? `https://cdn.jsdelivr.net/gh/${repo.full_name}@${encodeURIComponent(branch)}/${cssPath}`
        : null;

    if (!cssPath) {
        try {
            const release = await apiJson(`${API}/repos/${repo.full_name}/releases/latest`);
            const asset = (release.assets ?? []).find(a => /\.css$/i.test(a.name));
            if (asset) installUrl = asset.browser_download_url;
        } catch {
            // Pas de release : le thème restera consultable mais non installable.
        }
    }

    const openGraph = `https://opengraph.githubassets.com/1/${repo.full_name}`;
    const images = extractImages(readme, files, repo.full_name, branch, openGraph);
    const thumbnail = images[0] || openGraph;

    const topics = (repo.topics ?? [])
        .map(tag => tag.toLowerCase())
        .filter(tag => !["discord", "theme", "themes", "css", "betterdiscord", "vencord", "replugged", "powercord", "stylus", "scss", "sass", "hacktoberfest", "customization"].includes(tag))
        .slice(0, 8);

    return {
        id: repo.full_name,
        name: cleanText(repo.name, 80),
        description: cleanText(repo.description ?? "", 220),
        author: owner,
        repository: repo.full_name,
        pageUrl: repoUrl,
        installUrl,
        cssPath: cssPath ?? undefined,
        branch,
        stars: repo.stargazers_count ?? 0,
        forks: repo.forks_count ?? 0,
        watchers: repo.subscribers_count ?? repo.watchers_count ?? 0,
        issues: repo.open_issues_count ?? 0,
        language: repo.language ?? undefined,
        license: repo.license?.spdx_id && repo.license.spdx_id !== "NOASSERTION" ? repo.license.spdx_id : undefined,
        tags: topics,
        thumbnail,
        images,
        createdAt: Date.parse(repo.created_at) || 0,
        updatedAt: Date.parse(repo.pushed_at ?? repo.updated_at) || 0,
        archived: !!repo.archived,
        homepage: repo.homepage || undefined
    };
}

const all = await collectSearchResults();
console.log(`\n${all.length} dépôts uniques récupérés`);

const filtered = all
    .filter(isThemeRepo)
    .filter(repo => (repo.stargazers_count ?? 0) >= 10)
    .sort((a, b) => (b.stargazers_count ?? 0) - (a.stargazers_count ?? 0))
    .slice(0, 90);

console.log(`${filtered.length} thèmes retenus, récupération des détails…`);

const entries = await mapLimit(filtered, 6, async (repo, index) => {
    try {
        const entry = await buildEntry(repo);
        console.log(`[${index + 1}/${filtered.length}] ${entry.id} ★${entry.stars} ${entry.installUrl ? "installable" : "lecture seule"} (${entry.images.length} image(s))`);
        return entry;
    } catch (error) {
        console.warn(`[${index + 1}/${filtered.length}] ${repo.full_name} ignoré: ${error.message}`);
        return null;
    }
});

const themes = entries
    .filter(Boolean)
    .sort((a, b) => b.stars - a.stars);

const store = {
    generatedAt: new Date().toISOString(),
    source: "https://github.com/search?q=discord+theme&type=repositories",
    count: themes.length,
    themes
};

const outFile = path.join(ROOT, "themes", "github-store.json");
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(store), "utf8");

console.log(`\nthèmes GitHub: ${themes.length}`);
console.log(`taille: ${(fs.statSync(outFile).size / 1024).toFixed(1)} KiB`);
console.log(`installables: ${themes.filter(t => t.installUrl).length}`);
console.log(`avec images: ${themes.filter(t => t.thumbnail).length}`);
for (const theme of themes.slice(0, 10)) {
    console.log(`- ${theme.repository} | ★${theme.stars} | ${theme.tags.join(",")} | ${theme.installUrl ?? "pas de CSS"}`);
}
