/** Comparison keys for the identifiers source entries and evidence carry. */

/** Executable key: the lowercase file name, any directory part dropped
 *  (`C:\Apps\Chrome.EXE` and `chrome.exe` agree). */
export function exeNameKey(value: string): string {
  const path = value.trim();
  return path.slice(Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/")) + 1).toLowerCase();
}

/** Program files a `windows-exe` entry may name: executables, plus the MMC
 *  consoles (`.msc`) and Control Panel applets (`.cpl`) Windows opens as tools. */
export const PROGRAM_FILE_PATTERN = /\.(?:exe|msc|cpl)$/i;

/** The extension of a path's last segment (without the dot, as written), or
 *  undefined when it has none. */
export function extensionOf(path: string): string | undefined {
  return /\.([^.\\/]+)$/.exec(path.trim())?.[1];
}

/** Key of a case-insensitive identifier: AppUserModelID, package family
 *  name, Android package, iOS or macOS id. */
export function identifierKey(value: string): string {
  return value.trim().toLowerCase();
}

/** Full-path key: lowercase, backslashes, no repeated or trailing separators.
 *  `%Folder%` placeholders are kept (lowercased), so either path form of the
 *  evidence matches either form of a record. */
export function pathKey(value: string): string {
  return value.trim().replace(/\//g, "\\").replace(/\\{2,}/g, "\\").replace(/\\$/, "").toLowerCase();
}

/** Package family name grammar: `<Publisher.Name>_<13-char publisher hash>`;
 *  a packaged app's AUMID adds `!<AppId>`. */
const PACKAGE_FAMILY_NAME = "[A-Za-z0-9][A-Za-z0-9.-]*_[a-z0-9]{13}";
const PACKAGE_APP_ID = "[A-Za-z0-9][A-Za-z0-9._-]*";

/** Package family names: `<Publisher.Name>_<13-char publisher hash>`. */
export const PACKAGE_FAMILY_NAME_PATTERN = new RegExp(`^${PACKAGE_FAMILY_NAME}$`);
const PACKAGED_AUMID_PATTERN = new RegExp(`^(${PACKAGE_FAMILY_NAME})!${PACKAGE_APP_ID}$`, "i");
const PACKAGED_AUMID_IN_TEXT = new RegExp(`${PACKAGE_FAMILY_NAME}!${PACKAGE_APP_ID}`);

/** Containment key of condition text and the evidence it is matched against
 *  (PE version strings, launch arguments): NFKC, spacing collapsed, lowercase. */
export function conditionKey(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** True for a decimal Steam app id (a positive 32-bit integer). */
export function isSteamAppId(value: string): boolean {
  return /^[1-9]\d{0,9}$/.test(value) && Number(value) <= 0xffffffff;
}

const STEAM_LAUNCH_URL = /^steam:\/\/(?:rungameid|run|launch)\/(\d+)(?:[/?#]|$)/i;

/**
 * The Steam app a launch URL starts (`steam://rungameid/570`,
 * `steam://run/570`, `steam://launch/570`), or null. Game ids above 32 bits
 * (mods and non-Steam shortcuts) and store pages are not apps.
 */
export function steamAppIdOfUrl(url: string): string | null {
  const id = STEAM_LAUNCH_URL.exec(url.trim())?.[1];
  return id !== undefined && isSteamAppId(id) ? id : null;
}

/** The package family name of a packaged app's AUMID (`PFN!AppId`), or null
 *  for a Win32-declared AUMID. */
export function packageFamilyOfAumid(aumid: string): string | null {
  return PACKAGED_AUMID_PATTERN.exec(aumid.trim())?.[1] ?? null;
}

/** The first packaged app AUMID (`PFN!AppId`) inside `text`, or null. */
export function findPackagedAumid(text: string): string | null {
  return PACKAGED_AUMID_IN_TEXT.exec(text)?.[0] ?? null;
}
