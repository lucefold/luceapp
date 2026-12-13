import { builtinResolution, createAppCatalog, type AppCatalog, type AppResolution } from "../catalog.ts";
import type { AppId } from "../id.ts";
import { extensionOf, pathKey, PROGRAM_FILE_PATTERN } from "../keys.ts";
import { BUILTIN_IDS, fileIdOfName } from "../providers.ts";
import { isWebScheme } from "../url-pattern.ts";
import { programEvidence, type WindowsItemEvidence } from "./evidence.ts";
import { appsFolderAumid, expandEnvironmentPath, isAbsolutePath, isShellParsingName, type WindowsEnvironment } from "./paths.ts";

/** Known folder paths of one machine (`pathKey` form) → their built-in ids. */
export type KnownFolderPaths = ReadonlyMap<string, AppId>;

const BY_CLSID = new Map(BUILTIN_IDS.flatMap((record) => (record.windows?.clsids ?? []).map((clsid) => [clsid.toUpperCase(), record.id] as const)));
const BY_SHELL_NAME = new Map(BUILTIN_IDS.flatMap((record) => (record.windows?.shellNames ?? []).map((name) => [name.toLowerCase(), record.id] as const)));
const URL_SCHEME = /^([a-z][a-z0-9+.-]*):/i;
/** The last segment of a `::{CLSID}` parsing name (`::{A}\::{B}` → B). */
const LAST_CLSID_SEGMENT = /(?:^|\\)::(\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\})$/i;
const SHELL_NAME = /^shell:([^\\]+)(\\.*)?$/i;
const BUILTIN_CATALOG = createAppCatalog({ ids: [], sources: {} });

/** Paths reported for KNOWNFOLDERIDs take precedence over environment defaults
 *  when Windows or OneDrive has moved a folder. */
export function knownFolderPaths(environment: WindowsEnvironment, resolve?: (knownFolderId: string) => string | null | undefined): KnownFolderPaths {
  const paths = new Map<string, AppId>();
  const add = (path: string, id: AppId): void => {
    const key = pathKey(path);
    if (isAbsolutePath(path) && !path.includes("%") && !paths.has(key)) paths.set(key, id);
  };
  for (const record of BUILTIN_IDS) for (const id of record.windows?.knownFolders ?? []) add(resolve?.(id) ?? "", record.id);
  for (const record of BUILTIN_IDS) for (const path of record.windows?.paths ?? []) add(expandEnvironmentPath(path, environment), record.id);
  return paths;
}

const defaultKnownFolders = new WeakMap<WindowsEnvironment, KnownFolderPaths>();

function knownFoldersOf(context: PathContext): KnownFolderPaths {
  if (context.knownFolders) return context.knownFolders;
  let paths = defaultKnownFolders.get(context.environment);
  if (!paths) {
    paths = knownFolderPaths(context.environment);
    defaultKnownFolders.set(context.environment, paths);
  }
  return paths;
}

export interface PathContext {
  readonly environment: WindowsEnvironment;
  /** Defaults to the paths derived from the environment. */
  readonly knownFolders?: KnownFolderPaths;
  /** Whether the path (for `resolveEntry`, the entry itself) is a directory.
   *  When unknown, a path without an extension counts as a folder. */
  readonly directory?: boolean | null;
}

export interface ItemContext extends PathContext {
  /** Products to resolve first. Without one, only built-in IDs resolve. */
  readonly catalog?: AppCatalog;
}

export interface EntryContext extends ItemContext {
  /** Checks a local path, including a shortcut target. Null when unavailable. */
  readonly isDirectory: (path: string) => Promise<boolean | null>;
}

function leafId(path: string, directory?: boolean | null): AppId {
  return (directory ?? extensionOf(path) === undefined) ? "Folder.Default" : fileIdOfName(path);
}

/** Built-in id of a Shell parsing name, including AppsFolder items and files inside known folders. */
export function idOfShellLocation(location: string): AppId {
  if (appsFolderAumid(location) !== null) return "Shell.Program";
  const name = location.trim().replace(/^shell:(?=::)/i, "").replace(/\\+$/, "");
  const clsid = LAST_CLSID_SEGMENT.exec(name)?.[1];
  if (clsid !== undefined) return BY_CLSID.get(clsid.toUpperCase()) ?? "Shell.Default";
  const shell = SHELL_NAME.exec(name);
  if (shell?.[1] === undefined) return "Shell.Default";
  if (shell[2] !== undefined) return leafId(shell[2]);
  return BY_SHELL_NAME.get(shell[1].toLowerCase()) ?? "Shell.Default";
}

/** `\\?\C:\…` and `\\.\C:\…` are the same paths as `C:\…`; `\\?\UNC\server\share` is `\\server\share`. */
function expandedPath(path: string, environment: WindowsEnvironment): string {
  return expandEnvironmentPath(path.trim(), environment).replace(/^\\\\[?.]\\UNC\\/i, "\\\\").replace(/^\\\\[?.]\\(?=[a-z]:)/i, "").replace(/\\+$/, "");
}

function locationId(path: string, context: PathContext): AppId | undefined {
  if (isShellParsingName(path)) return idOfShellLocation(path);
  if (/^\\\\[^\\]+\\[^\\]+$/.test(path)) return "Drive.Network";
  if (/^[a-z]:$/i.test(path)) {
    const systemDrive = /^[a-z]:/i.exec(expandEnvironmentPath("%SystemDrive%", context.environment))?.[0] ?? /^[a-z]:/i.exec(expandEnvironmentPath("%SystemRoot%", context.environment))?.[0] ?? "C:";
    return path.toLowerCase() === systemDrive.toLowerCase() ? "Drive.System" : "Drive.Default";
  }
  return knownFoldersOf(context).get(pathKey(path));
}

/** The built-in id of a Shell location, drive, folder, or file. */
export function idOfPath(path: string, context: PathContext): AppId {
  const expanded = expandedPath(path, context.environment);
  return locationId(expanded, context) ?? leafId(expanded, context.directory);
}

function resolveLaunch(evidence: WindowsItemEvidence, context: ItemContext): AppResolution | null {
  const { target, fileName, extension, ...facts } = evidence;
  const aumid = target && isShellParsingName(target) ? appsFolderAumid(target) : null;
  const direct = !facts.launcher || facts.launcher === "explorer";
  const program = direct && target && !facts.exeNames && PROGRAM_FILE_PATTERN.test(target)
    ? programEvidence(target, context.environment) : undefined;
  const catalog = context.catalog ?? BUILTIN_CATALOG;
  const app = catalog.resolve({
    ...program, ...facts,
    ...(aumid ? { aumids: [...new Set([...(facts.aumids ?? []), aumid])] } : {})
  });
  if (app) return app;
  if (aumid || facts.aumids?.length) return builtinResolution("Shell.Program");
  const url = facts.urls?.[0];
  if (url !== undefined) return builtinResolution(isWebScheme(URL_SCHEME.exec(url)?.[1] ?? "") ? "Shell.Web" : "Shell.Program");
  if (!target && facts.exeNames?.length) return builtinResolution("Shell.Program");
  if (!target && (fileName || extension) && !/\.(?:lnk|url)$/i.test(fileName ?? "")) return catalog.resolve(evidence);
  return null;
}

/** Resolves the product first, then the built-in id of what the item opens. */
export function resolveItem(evidence: WindowsItemEvidence, context: ItemContext): AppResolution | null {
  if (context.directory && evidence.target) return builtinResolution(idOfPath(evidence.target, context));
  return resolveLaunch(evidence, context) ?? (evidence.target ? builtinResolution(idOfPath(evidence.target, context)) : null);
}

/** Resolves a shortcut by what it opens, any other entry by its own path.
 *  A shortcut without usable evidence has no resolution. */
export async function resolveEntry(path: string, evidence: WindowsItemEvidence | null, context: EntryContext): Promise<AppResolution | null> {
  if (context.directory) return builtinResolution(idOfPath(path, context));
  if (isShellParsingName(path)) return resolveItem({ ...evidence, target: path }, context);
  const shortcut = /\.(?:lnk|url)$/i.test(path);
  const target = shortcut ? evidence?.target : path;
  const item = shortcut ? evidence : { ...evidence, target: path };
  if (item && (evidence || PROGRAM_FILE_PATTERN.test(path))) {
    const launch = resolveLaunch(item, context);
    if (launch) return launch;
  }
  if (!target) return null;
  const expanded = expandedPath(target, context.environment);
  const known = locationId(expanded, context);
  if (known !== undefined) return builtinResolution(known);
  let directory: boolean | null | undefined = shortcut ? null : context.directory;
  if (directory == null && !evidence?.version && !PROGRAM_FILE_PATTERN.test(expanded) && /^[a-z]:\\/i.test(expanded)) directory = await context.isDirectory(expanded);
  return builtinResolution(leafId(expanded, directory));
}
