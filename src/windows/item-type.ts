import { ITEM_TYPES } from "../data/item-types.ts";
import { itemTypeOfExtension, type ItemType } from "../item-type.ts";
import { extensionOf, pathKey, PROGRAM_FILE_PATTERN } from "../keys.ts";
import { isWebScheme } from "../url-pattern.ts";
import type { WindowsItemEvidence } from "./evidence.ts";
import { appsFolderAumid, expandEnvironmentPath, isAbsolutePath, isShellParsingName, type WindowsEnvironment } from "./paths.ts";

/** Known folder paths of one machine (`pathKey` form) → their type. */
export type KnownFolderPaths = ReadonlyMap<string, ItemType>;

const BY_CLSID = new Map(ITEM_TYPES.flatMap((record) => (record.windows?.clsids ?? []).map((clsid) => [clsid.toUpperCase(), record.type] as const)));
const BY_SHELL_NAME = new Map(ITEM_TYPES.flatMap((record) => (record.windows?.shellNames ?? []).map((name) => [name.toLowerCase(), record.type] as const)));
const URL_SCHEME = /^([a-z][a-z0-9+.-]*):/i;
/** The last segment of a `::{CLSID}` parsing name (`::{A}\::{B}` → B). */
const LAST_CLSID_SEGMENT = /(?:^|\\)::(\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\})$/i;
const SHELL_NAME = /^shell:([^\\]+)(\\.*)?$/i;

/**
 * The known folder paths of a machine: the paths `resolve` reports for each
 * KNOWNFOLDERID (`SHGetKnownFolderPath`, Electron `app.getPath`, in a host
 * that can ask Windows), plus every type's default paths expanded from
 * `environment` (`%USERPROFILE%\Downloads`), which alone miss folders the user
 * or OneDrive moved. A reported path wins over a default that collides with it.
 */
export function knownFolderPaths(environment: WindowsEnvironment, resolve?: (knownFolderId: string) => string | null | undefined): KnownFolderPaths {
  const paths = new Map<string, ItemType>();
  const add = (path: string, type: ItemType): void => {
    const key = pathKey(path);
    if (isAbsolutePath(path) && !path.includes("%") && !paths.has(key)) paths.set(key, type);
  };
  for (const record of ITEM_TYPES) for (const id of record.windows?.knownFolders ?? []) add(resolve?.(id) ?? "", record.type);
  for (const record of ITEM_TYPES) for (const path of record.windows?.paths ?? []) add(expandEnvironmentPath(path, environment), record.type);
  return paths;
}

const defaultKnownFolders = new WeakMap<WindowsEnvironment, KnownFolderPaths>();

function knownFoldersOf(context: ItemTypeContext): KnownFolderPaths {
  if (context.knownFolders) return context.knownFolders;
  let paths = defaultKnownFolders.get(context.environment);
  if (!paths) {
    paths = knownFolderPaths(context.environment);
    defaultKnownFolders.set(context.environment, paths);
  }
  return paths;
}

export interface ItemTypeContext {
  readonly environment: WindowsEnvironment;
  /** The machine's known folders (`knownFolderPaths`); the environment
   *  defaults when absent. */
  readonly knownFolders?: KnownFolderPaths;
  /** Whether the path is a directory, when the caller checked; unknown
   *  (absent or null), a path without an extension counts as a folder. */
  readonly directory?: boolean | null;
}

/**
 * The type of a Shell parsing name: `program` for an app inside AppsFolder
 * (`shell:AppsFolder\<AUMID>`, `::{4234D49B-…}\<AUMID>`); the last
 * `::{CLSID}` segment's type (`::{20D04FE0-…}\::{21EC2020-…}` is Control
 * Panel); a `shell:` known folder by its canonical name; something inside a
 * `shell:` folder by its own name (`shell:Downloads\a.pdf` is a document,
 * `shell:Downloads\Sub` a folder); else `place` — a shell location the
 * vocabulary has no name for, including `shell:` names it does not list.
 */
export function itemTypeOfShellLocation(location: string): ItemType {
  if (appsFolderAumid(location) !== null) return "program";
  const name = location.trim().replace(/^shell:(?=::)/i, "");
  const clsid = LAST_CLSID_SEGMENT.exec(name)?.[1];
  if (clsid !== undefined) return BY_CLSID.get(clsid.toUpperCase()) ?? "place";
  const shell = SHELL_NAME.exec(name);
  if (shell?.[1] === undefined) return "place";
  if (shell[2] !== undefined) {
    const extension = extensionOf(shell[2].replace(/\\+$/, ""));
    return extension === undefined ? "folder" : itemTypeOfExtension(extension);
  }
  return BY_SHELL_NAME.get(shell[1].toLowerCase()) ?? "place";
}

/** `\\?\C:\…` and `\\.\C:\…` are the same paths as `C:\…`; `\\?\UNC\server\share` is `\\server\share`. */
function withoutDevicePrefix(path: string): string {
  return path.replace(/^\\\\[?.]\\UNC\\/i, "\\\\").replace(/^\\\\[?.]\\(?=[a-z]:)/i, "");
}

/**
 * The type of a path: a Shell parsing name (`::{CLSID}`, `shell:Downloads`),
 * a drive root (`drive/system` for the Windows drive, `drive/network` for a
 * `\\server\share` root), a known folder, a folder, or a file by its
 * extension (`itemTypeOfExtension`: `program` for `.exe`, `.msc`, `.cpl`;
 * `file` when the vocabulary has no category for it).
 */
export function itemTypeOfPath(path: string, context: ItemTypeContext): ItemType {
  const expanded = withoutDevicePrefix(expandEnvironmentPath(path.trim(), context.environment)).replace(/\\+$/, "");
  if (isShellParsingName(expanded)) return itemTypeOfShellLocation(expanded);
  if (/^\\\\[^\\]+\\[^\\]+$/.test(expanded)) return "drive/network";
  if (/^[a-z]:$/i.test(expanded)) {
    const systemDrive = /^[a-z]:/i.exec(expandEnvironmentPath("%SystemDrive%", context.environment))?.[0] ?? /^[a-z]:/i.exec(expandEnvironmentPath("%SystemRoot%", context.environment))?.[0] ?? "C:";
    return expanded.toLowerCase() === systemDrive.toLowerCase() ? "drive/system" : "drive";
  }
  const known = knownFoldersOf(context).get(pathKey(expanded));
  if (known !== undefined) return known;
  const extension = extensionOf(expanded);
  if (context.directory === true || ((context.directory === undefined || context.directory === null) && extension === undefined)) return "folder";
  return extension === undefined ? "file" : itemTypeOfExtension(extension);
}

/**
 * The type of ONE item from its evidence (the same item `resolve` takes):
 * `program` for an item that declares an AUMID or opens a non-web URI
 * (`steam://`, `ms-settings:`), `web` for a web address (`isWebScheme`), else
 * the type of what it opens (`itemTypeOfPath`). Null when the evidence names
 * nothing it opens. The type is a fallback name for the item, never an
 * identity: a consumer uses the item's app id first.
 */
export function classifyItem(evidence: WindowsItemEvidence, context: ItemTypeContext): ItemType | null {
  if ((evidence.aumids?.length ?? 0) > 0) return "program";
  const url = evidence.urls?.[0];
  if (url !== undefined) return isWebScheme(URL_SCHEME.exec(url)?.[1] ?? "") ? "web" : "program";
  return evidence.target === undefined ? null : itemTypeOfPath(evidence.target, context);
}

export interface EntryTypeContext extends Omit<ItemTypeContext, "directory"> {
  /** Whether a local path is a directory (null when it cannot be checked). */
  readonly isDirectory: (path: string) => Promise<boolean | null>;
}

/**
 * The type of one file-system entry as the user sees it — a desktop item: a
 * shortcut (`.lnk`, `.url`) by what it opens, from its `evidence`
 * (`readItemEvidence`; null when it could not be read, which has no type),
 * anything else by its own path. Asks `isDirectory` about an entry that is
 * not a shortcut, a program file, or a Shell parsing name, and about a
 * shortcut target without an extension (the only targets whose type depends
 * on it).
 */
export async function classifyEntry(path: string, evidence: WindowsItemEvidence | null, context: EntryTypeContext): Promise<ItemType | null> {
  const { isDirectory, ...base } = context;
  if (!/\.(?:lnk|url)$/i.test(path)) {
    const known = isShellParsingName(path) || PROGRAM_FILE_PATTERN.test(path);
    return itemTypeOfPath(path, { ...base, directory: known ? null : await isDirectory(path) });
  }
  if (evidence === null) return null;
  const target = evidence.target;
  const probe = target !== undefined && !isShellParsingName(target) && extensionOf(target) === undefined;
  return classifyItem(evidence, { ...base, directory: probe ? await isDirectory(target) : null });
}
