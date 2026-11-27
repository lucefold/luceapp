import { ITEM_TYPES } from "../data/item-types.ts";
import { itemTypeOfExtension, type ItemType } from "../item-type.ts";
import { pathKey, PROGRAM_FILE_PATTERN } from "../keys.ts";
import type { WindowsItemEvidence } from "./evidence.ts";
import { expandEnvironmentPath, type WindowsEnvironment } from "./paths.ts";

/** Known folder paths of one machine (`pathKey` form) → their type. */
export type KnownFolderPaths = ReadonlyMap<string, ItemType>;

const BY_CLSID = new Map(ITEM_TYPES.flatMap((record) => (record.windows?.clsids ?? []).map((clsid) => [clsid.toUpperCase(), record.type] as const)));
const BY_SHELL_NAME = new Map(ITEM_TYPES.flatMap((record) => (record.windows?.shellNames ?? []).map((name) => [name.toLowerCase(), record.type] as const)));
const WEB_URL = /^(?:https?|ftp):/i;
const ABSOLUTE_PATH = /^[a-z]:\\|^\\\\/i;

/**
 * The known folder paths of a machine. `resolve` looks a KNOWNFOLDERID up
 * (`SHGetKnownFolderPath` in a host that can call it) and returns its path, or
 * nothing; a type it resolves no path for falls back to its default paths
 * expanded from `environment` (`%USERPROFILE%\Downloads`), which miss folders
 * the user moved.
 */
export function knownFolderPaths(environment: WindowsEnvironment, resolve?: (knownFolderId: string) => string | null | undefined): KnownFolderPaths {
  const paths = new Map<string, ItemType>();
  for (const record of ITEM_TYPES) {
    const windows = record.windows;
    if (!windows) continue;
    const resolved = (windows.knownFolders ?? []).flatMap((id) => resolve?.(id) ?? []);
    const candidates = resolved.length > 0 ? resolved : (windows.paths ?? []).map((path) => expandEnvironmentPath(path, environment));
    for (const path of candidates) {
      const key = pathKey(path);
      if (ABSOLUTE_PATH.test(path) && !path.includes("%") && !paths.has(key)) paths.set(key, record.type);
    }
  }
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
 * The type of a file-system path: a drive root (`drive/system` for the
 * Windows drive, `drive/network` for a `\\server\share` root), a known folder,
 * a program file (`.exe`, `.msc`, `.cpl`), a folder, or a file by its
 * extension (`file` when the vocabulary has no category for it).
 */
export function itemTypeOfPath(path: string, context: ItemTypeContext): ItemType {
  const expanded = expandEnvironmentPath(path, context.environment).replace(/\\+$/, "");
  if (/^\\\\[^\\]+\\[^\\]+$/.test(expanded)) return "drive/network";
  if (/^[a-z]:$/i.test(expanded)) {
    const systemDrive = /^[a-z]:/i.exec(expandEnvironmentPath("%SystemRoot%", context.environment))?.[0] ?? "C:";
    return expanded.toLowerCase() === systemDrive.toLowerCase() ? "drive/system" : "drive";
  }
  const known = knownFoldersOf(context).get(pathKey(expanded));
  if (known !== undefined) return known;
  if (PROGRAM_FILE_PATTERN.test(expanded)) return "program";
  const extension = /\.([^.\\/]+)$/.exec(expanded)?.[1];
  if (context.directory === true || ((context.directory === undefined || context.directory === null) && extension === undefined)) return "folder";
  return extension === undefined ? "file" : itemTypeOfExtension(extension);
}

/**
 * The type of ONE item from its evidence (the same item `resolve` takes): a
 * shell location by CLSID or `shell:` name (`place` when the vocabulary does
 * not know it), `program` for an item that declares an AUMID or opens a
 * non-web URI (`steam://`, `ms-settings:`), `web` for a web address, else
 * the type of the path it opens (`itemTypeOfPath`). Null when the evidence
 * names nothing it opens. The type is a fallback name for the item, never an
 * identity: a consumer uses the item's app id first.
 */
export function classifyItem(evidence: WindowsItemEvidence, context: ItemTypeContext): ItemType | null {
  if (evidence.shellClsid !== undefined) return BY_CLSID.get(evidence.shellClsid.toUpperCase()) ?? "place";
  if (evidence.shellName !== undefined) return BY_SHELL_NAME.get(evidence.shellName.toLowerCase()) ?? "place";
  if ((evidence.aumids?.length ?? 0) > 0) return "program";
  const url = evidence.urls?.[0];
  if (url !== undefined) return WEB_URL.test(url) ? "web" : "program";
  return evidence.target === undefined ? null : itemTypeOfPath(evidence.target, context);
}
