/*
 * RedTiger, a modification for Discord's desktop app
 * Copyright (c) 2022 Vendicated and contributors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

import { resolveLang } from "@plugins/shikiCodeblocks.desktop/api/languages";
import { HighlighterProps } from "@plugins/shikiCodeblocks.desktop/components/Highlighter";
import { HighlighterSetting } from "@plugins/shikiCodeblocks.desktop/types";
import { classNameFactory } from "@utils/css";
import { filters, mapMangledModuleLazy } from "@webpack";

export const cl = classNameFactory("vc-shiki-");

export const arboriumLanguages = mapMangledModuleLazy('jldoctest:"julia"', {
    resolveLang: filters.byCode(/!\i.test\(/, ".toLowerCase();")
});
export const arboriumGrammars = mapMangledModuleLazy(".createSession();try{", {
    getGrammar: filters.byCode(/return null==\i&&/, /\i\.set\(\i/)
});

/**
 * Discord modifie régulièrement ses modules internes (minifiés). Sur les builds
 * récentes, les modules arborium ne sont plus toujours localisés, ce qui faisait
 * planter le renderer avec `arboriumLanguages.resolveLang is not a function`.
 * Ces helpers rendent chaque accès défensif : en cas d'absence, on retombe
 * simplement sur le surligneur Shiki au lieu de casser toute l'interface.
 */
export const getArboriumLanguages = () => {
    try {
        const mod = arboriumLanguages;
        return mod && typeof mod.resolveLang === "function" ? mod : null;
    } catch {
        return null;
    }
};

export const getArboriumGrammars = () => {
    try {
        const mod = arboriumGrammars;
        return mod && typeof mod.getGrammar === "function" ? mod : null;
    } catch {
        return null;
    }
};

export const resolveArboriumLang = (lang: string) => {
    try {
        return getArboriumLanguages()?.resolveLang(lang) ?? null;
    } catch {
        return null;
    }
};

export const getArboriumGrammar = async (lang: any) => {
    try {
        const mod = getArboriumGrammars();
        if (!mod) return null;
        return await mod.getGrammar(lang);
    } catch {
        return null;
    }
};

export const shouldUseArborium = ({
    lang,
    tryDiscordHighlighter,
}: {
    lang: HighlighterProps["lang"],
    tryDiscordHighlighter: HighlighterSetting,
}) => {
    const hasArborium = getArboriumLanguages() != null;
    const arboriumLang = lang ? resolveArboriumLang(lang) : null;
    const shikiLang = lang ? resolveLang(lang) : null;
    const langName = shikiLang?.name;

    switch (tryDiscordHighlighter) {
        case HighlighterSetting.Always:
            return hasArborium;
        case HighlighterSetting.Primary:
            return hasArborium && (!!arboriumLang || lang === "");
        case HighlighterSetting.Secondary:
            return hasArborium && !langName && !!arboriumLang;
        case HighlighterSetting.Never:
            return false;
        default: return false;
    }
};
