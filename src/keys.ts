/** Comparison keys for the identifiers records and evidence carry. */

/** Executable key: the lowercase file name, any directory part dropped
 *  (`C:\Apps\Chrome.EXE` and `chrome.exe` agree). */
export function exeNameKey(value: string): string {
  return (value.trim().split(/[\\/]/).pop() ?? "").toLowerCase();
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

/** Package family names: `<Publisher.Name>_<13-char publisher hash>`. */
export const PACKAGE_FAMILY_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.-]*_[a-z0-9]{13}$/;

const PACKAGED_AUMID_PATTERN = /^([A-Za-z0-9][A-Za-z0-9.-]*_[a-z0-9]{13})![A-Za-z0-9][A-Za-z0-9._-]*$/i;

/** The package family name of a packaged app's AUMID (`PFN!AppId`), or null
 *  for a Win32-declared AUMID. */
export function packageFamilyOfAumid(aumid: string): string | null {
  return PACKAGED_AUMID_PATTERN.exec(aumid.trim())?.[1] ?? null;
}
