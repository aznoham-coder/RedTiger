/*
 * RedTiger, a modification for Discord's desktop app
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./checkNodeVersion.js";

import { execFileSync } from "child_process";
import { existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const BASE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const FILE_DIR = join(BASE_DIR, "dist");

function getFilename() {
    switch (process.platform) {
        case "win32":
            return "RedTigerInstaller.exe";
        case "darwin":
            return "RedTigerInstaller";
        case "linux":
            return "RedTigerInstaller-linux";
        default:
            throw new Error("Unsupported platform: " + process.platform);
    }
}

function ensureBinary() {
    const filename = getFilename();
    const outputFile = join(FILE_DIR, filename);
    if (existsSync(outputFile)) {
        console.log("Using local installer: " + outputFile);
        return outputFile;
    }
    throw new Error("Installer executable not found: " + outputFile + ". The Windows build is dist/RedTigerInstaller.exe.");
}

const installerBin = ensureBinary();

console.log("Now running Installer...");

const argStart = process.argv.indexOf("--");
const args = argStart === -1 ? [] : process.argv.slice(argStart + 1);

try {
    execFileSync(installerBin, args, {
        stdio: "inherit",
        env: {
            ...process.env,
            REDTIGER_USER_DATA_DIR: BASE_DIR,
            REDTIGER_DEV_INSTALL: "1",
            VENCORD_USER_DATA_DIR: BASE_DIR,
            VENCORD_DEV_INSTALL: "1"
        }
    });
} catch {
    console.error("Something went wrong. Please check the logs above.");
}
