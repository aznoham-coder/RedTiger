/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Rehydrates the devalue-style payload used by SvelteKit's `__data.json`
 * endpoints (betterdiscord.app). Values are flattened into an array where
 * numbers reference other indexes.
 */
export function unflatten(values: any[]) {
    const hydrated = new Array(values.length);
    const HOLE = -2, NAN = -3, POS_INF = -4, NEG_INF = -5, NEG_ZERO = -6;

    function hydrate(index: number): any {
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

        const value = values[index];
        if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number") return value;

        if (Array.isArray(value)) {
            const array: any[] = [];
            hydrated[index] = array;
            for (const item of value) array.push(typeof item === "number" ? hydrate(item) : item);
            return array;
        }

        const object: Record<string, any> = {};
        hydrated[index] = object;
        for (const key of Object.keys(value)) {
            const item = value[key];
            object[key] = typeof item === "number" ? hydrate(item) : item;
        }
        return object;
    }

    return hydrate(0);
}
