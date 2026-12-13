/*
 * RedTiger, a modification for Discord's desktop app
 * Copyright (c) 2023 Vendicated and contributors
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

export const enum IpcEvents {
    INIT_FILE_WATCHERS = "RedTigerInitFileWatchers",

    OPEN_QUICKCSS = "RedTigerOpenQuickCss",
    GET_QUICK_CSS = "RedTigerGetQuickCss",
    SET_QUICK_CSS = "RedTigerSetQuickCss",
    QUICK_CSS_UPDATE = "RedTigerQuickCssUpdate",

    GET_SETTINGS = "RedTigerGetSettings",
    SET_SETTINGS = "RedTigerSetSettings",

    GET_THEMES_LIST = "RedTigerGetThemesList",
    GET_THEME_DATA = "RedTigerGetThemeData",
    GET_THEME_SYSTEM_VALUES = "RedTigerGetThemeSystemValues",
    THEME_UPDATE = "RedTigerThemeUpdate",

    OPEN_EXTERNAL = "RedTigerOpenExternal",
    OPEN_THEMES_FOLDER = "RedTigerOpenThemesFolder",
    OPEN_SETTINGS_FOLDER = "RedTigerOpenSettingsFolder",

    GET_UPDATES = "RedTigerGetUpdates",
    GET_REPO = "RedTigerGetRepo",
    UPDATE = "RedTigerUpdate",
    BUILD = "RedTigerBuild",

    OPEN_MONACO_EDITOR = "RedTigerOpenMonacoEditor",
    GET_MONACO_THEME = "RedTigerGetMonacoTheme",

    GET_PLUGIN_IPC_METHOD_MAP = "RedTigerGetPluginIpcMethodMap",

    CSP_IS_DOMAIN_ALLOWED = "RedTigerCspIsDomainAllowed",
    CSP_REMOVE_OVERRIDE = "RedTigerCspRemoveOverride",
    CSP_REQUEST_ADD_OVERRIDE = "RedTigerCspRequestAddOverride",

    GET_RENDERER_CSS = "RedTigerGetRendererCss",
    RENDERER_CSS_UPDATE = "RedTigerRendererCssUpdate",
    PRELOAD_GET_RENDERER_JS = "RedTigerPreloadGetRendererJs",

    FETCH_SHOP_CATALOGS = "RedTigerFetchShopCatalogs",
    FETCH_GITHUB_THEME = "RedTigerFetchGithubTheme",
    RESOLVE_GITHUB_THEME_CSS = "RedTigerResolveGithubThemeCss",

    GET_SAFE_MODE = "RedTigerGetSafeMode",
    SET_SAFE_MODE = "RedTigerSetSafeMode",

    FETCH_PLUGIN_CATALOG = "RedTigerFetchPluginCatalog",
    INSTALL_EXTERNAL_PLUGIN = "RedTigerInstallExternalPlugin",
    LIST_EXTERNAL_PLUGINS = "RedTigerListExternalPlugins",
    READ_EXTERNAL_PLUGIN = "RedTigerReadExternalPlugin",
    REMOVE_EXTERNAL_PLUGIN = "RedTigerRemoveExternalPlugin",
    CHECK_EXTERNAL_PLUGIN_UPDATES = "RedTigerCheckExternalPluginUpdates",
    UPDATE_EXTERNAL_PLUGIN = "RedTigerUpdateExternalPlugin",
    GET_PLUGIN_FOLDER = "RedTigerGetPluginFolder",
    WRITE_PLUGIN_FILE = "RedTigerWritePluginFile",

    NET_FETCH = "RedTigerNetFetch",

    SUPPORTS_WINDOWS_MATERIAL = "RedTigerSupportsWindowsMaterial",
}
