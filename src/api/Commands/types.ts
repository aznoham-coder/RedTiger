/*
 * RedTiger, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Command } from "@redtiger/discord-types";
export { ApplicationCommandInputType, ApplicationCommandOptionType, ApplicationCommandType } from "@redtiger/discord-types/enums";

export interface RedTigerCommand extends Command {
    isRedTigerCommand?: boolean;
    rootCommand?: RedTigerCommand;
}
