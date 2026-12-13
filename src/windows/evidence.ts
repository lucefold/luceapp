import type { AppEvidence } from "../catalog.ts";
import { exeNameKey, extensionOf, PROGRAM_FILE_PATTERN, steamAppIdOfUrl } from "../keys.ts";
import { fileUrlPath, parseInternetShortcut, type InternetShortcutInfo } from "./internet-shortcut.ts";
import {
  appsFolderAumid,
  expandEnvironmentPath,
  isAbsolutePath,
  isShellParsingName,
  programPathForms,
  resolvePath,
  type WindowsEnvironment
} from "./paths.ts";
import { peVersionStrings, readPeVersionInfo, type RandomAccessFile } from "./pe-version.ts";
import { parseShellLink, type ShellLinkInfo } from "./shell-link.ts";

/** How an item reaches the program it opens, when not directly. */
export type WindowsLauncher = "squirrel" | "apps-folder" | "web-app" | "steam" | "mmc" | "explorer";

/** App evidence of one desktop item plus what it points at. */
export interface WindowsItemEvidence extends AppEvidence {
  /** What the item opens: the shortcut target (environment variables
   *  expanded), a `file:` URL's path, the program itself, the location
   *  `explorer.exe` is asked to open, or the Shell parsing name of a location
   *  without a file-system path (`::{CLSID}`, `shell:Downloads`). */
  readonly target?: string;
  /** The launcher that was unwrapped to reach the evidence. */
  readonly launcher?: WindowsLauncher;
}

interface EvidenceParts {
  target?: string | undefined;
  urls?: readonly string[];
  arguments?: string | undefined;
  launcher?: WindowsLauncher | undefined;
  aumids?: readonly string[];
  paths?: readonly string[];
  exeNames?: readonly string[];
}

function evidence(parts: EvidenceParts): WindowsItemEvidence {
  const result: { -readonly [Key in keyof WindowsItemEvidence]: WindowsItemEvidence[Key] } = {};
  if (parts.target !== undefined && parts.target.length > 0) result.target = parts.target;
  if (parts.launcher !== undefined) result.launcher = parts.launcher;
  if (parts.aumids && parts.aumids.length > 0) result.aumids = parts.aumids;
  if (parts.paths && parts.paths.length > 0) result.paths = parts.paths;
  if (parts.exeNames && parts.exeNames.length > 0) result.exeNames = parts.exeNames;
  if (parts.urls && parts.urls.length > 0) result.urls = parts.urls;
  if (parts.arguments !== undefined && parts.arguments.trim().length > 0) result.arguments = parts.arguments.trim();
  return result;
}

/** Squirrel `Update.exe --processStart[AndWait] "<App>.exe"`. */
const SQUIRREL_PROCESS_START = /--processStart(?:AndWait)?(?:=|\s+)(?:"([^"]+)"|(\S+))/i;
/** Chromium-family web-app shortcuts (`chrome_proxy.exe --app-id=…`). */
const WEB_APP_ARGUMENT = /(?:^|\s)--app-id[=\s]/i;
/** An MMC console named in `mmc.exe` arguments (`"%windir%\System32\virtmgmt.msc"`). */
const MMC_CONSOLE_ARGUMENT = /(?:"([^"]+\.msc)"|(\S+\.msc))(?=\s|$)/i;
/** Steam `steam.exe -applaunch <appId>` and `steam.exe steam://rungameid/<appId>`. */
const STEAM_APPLAUNCH = /(?:^|\s)-applaunch\s+(\d+)/i;
const STEAM_URL_ARGUMENT = /steam:\/\/[^\s"]+/i;
/** Browsers whose shortcuts open installed web apps (besides `*_proxy.exe`). */
const WEB_APP_HOSTS: ReadonlySet<string> = new Set(["chrome.exe", "msedge.exe", "brave.exe", "vivaldi.exe", "opera.exe", "thorium.exe"]);
/** A leading `explorer.exe` switch (`/e,`, `/n,`, `/root,`, `/select,`). */
const EXPLORER_SWITCH = /^\/([a-z]+)(?:,|\s+|$)/i;
/** A URI with a scheme of two or more characters (a drive letter is one). */
const URI_LOCATION = /^[a-z][a-z0-9+.-]+:/i;

function isWebAppHost(exe: string): boolean {
  return WEB_APP_HOSTS.has(exe) || exe.endsWith("_proxy.exe");
}

/** The program file name of a path, as evidence `exeNames`: none for a Shell
 *  parsing name, a folder, or a file that is not a program. */
function programNames(path: string | undefined): string[] {
  if (path === undefined || isShellParsingName(path)) return [];
  const exe = exeNameKey(path);
  return PROGRAM_FILE_PATTERN.test(exe) ? [exe] : [];
}

/** What `explorer.exe <arguments>` is asked to open, without its switches
 *  (`/select,<item>` opens the folder holding the item); null when it opens
 *  File Explorer itself. */
function explorerLocation(args: string): string | null {
  let rest = args.trim();
  let select = false;
  for (let match = EXPLORER_SWITCH.exec(rest); match; match = EXPLORER_SWITCH.exec(rest)) {
    if (match[1]?.toLowerCase() === "select") select = true;
    rest = rest.slice(match[0].length).trimStart();
  }
  rest = rest.replace(/^"([^"]*)"$/, "$1").trim();
  if (rest.length === 0) return null;
  return select ? rest.replace(/[\\/]+[^\\/]*$/, "") || rest : rest;
}

/** Evidence of an item that opens `path` (a file-system path or a Shell
 *  parsing name): its path forms and program file name. */
function pathEvidence(path: string, parts: EvidenceParts, environment: WindowsEnvironment): WindowsItemEvidence {
  return evidence({ ...parts, target: path, paths: programPathForms(path, environment), exeNames: programNames(path) });
}

/** Evidence of `explorer.exe <location>`: the location, never File Explorer. */
function explorerEvidence(location: string, aumids: readonly string[], environment: WindowsEnvironment): WindowsItemEvidence {
  const filePath = /^file:/i.test(location) ? fileUrlPath(location) : null;
  if (filePath === null && URI_LOCATION.test(location) && !isShellParsingName(location)) return evidence({ launcher: "explorer", aumids, urls: [location] });
  return pathEvidence(expandEnvironmentPath(filePath ?? location, environment), { launcher: "explorer", aumids }, environment);
}

/**
 * Evidence of a shortcut. Launchers are unwrapped so the evidence names the
 * program the user means: Squirrel shortcuts name the started executable
 * first (then `Update.exe`); AppsFolder shortcuts (through `explorer.exe` or
 * straight to the `shell:AppsFolder\<AUMID>` item) carry the app's AUMID and
 * no File Explorer identity, and so does any other
 * `explorer.exe <location>` shortcut, which carries the location it opens (a
 * path, a Shell parsing name such as `::{CLSID}` or `shell:Downloads`, or a
 * URI); Chromium-family web-app shortcuts (`--app-id=`) carry no browser
 * identity, so a web app never resolves to its browser; Steam shortcuts that
 * launch a game through `steam.exe` carry the game's `steam://rungameid/` URL
 * and no Steam identity; `mmc.exe <console>.msc` names the console first.
 * Other shortcuts keep their arguments, which `windows-exe` `args` conditions
 * match (what a generic host such as `pythonw.exe` or `cmd.exe` runs).
 * Environment variables in the target (`%comspec%`) are expanded before its
 * file name is taken; `exeNames` only ever hold program file names.
 */
export function shortcutEvidence(link: ShellLinkInfo, environment: WindowsEnvironment): WindowsItemEvidence {
  const target = link.targetPath === undefined ? undefined : expandEnvironmentPath(link.targetPath, environment);
  const args = link.arguments ?? "";
  const aumids = link.appUserModelId !== undefined && link.appUserModelId.length > 0 ? [link.appUserModelId] : [];
  const exe = target === undefined || isShellParsingName(target) ? "" : exeNameKey(target);

  const appsFolder = exe === "explorer.exe" ? appsFolderAumid(args) : target !== undefined && isShellParsingName(target) ? appsFolderAumid(target) : null;
  if (appsFolder) return evidence({ target, launcher: "apps-folder", aumids: [...aumids, appsFolder] });
  const explorerOpens = exe === "explorer.exe" ? explorerLocation(args) : null;
  if (explorerOpens !== null) return explorerEvidence(explorerOpens, aumids, environment);
  if (isWebAppHost(exe) && WEB_APP_ARGUMENT.test(args)) return evidence({ target, launcher: "web-app", aumids });
  if (exe === "steam.exe") {
    const appLaunch = STEAM_APPLAUNCH.exec(args)?.[1];
    const url = appLaunch !== undefined ? `steam://rungameid/${appLaunch}` : STEAM_URL_ARGUMENT.exec(args)?.[0];
    if (url !== undefined && steamAppIdOfUrl(url) !== null) return evidence({ target, launcher: "steam", urls: [url] });
  }

  const mmcConsole = exe === "mmc.exe" ? MMC_CONSOLE_ARGUMENT.exec(args) : null;
  const consolePath = mmcConsole?.[1] ?? mmcConsole?.[2];
  if (consolePath) {
    const exeNames = [...programNames(expandEnvironmentPath(consolePath, environment)), exe];
    return evidence({ target, launcher: "mmc", aumids, paths: programPathForms(consolePath, environment), exeNames, arguments: args });
  }

  const paths = programPathForms(target, environment);
  const processStart = SQUIRREL_PROCESS_START.exec(args);
  const started = processStart?.[1] ?? processStart?.[2];
  if (started) {
    const exeNames = [...new Set([...programNames(started), ...programNames(target)])];
    return evidence({ target, launcher: "squirrel", aumids, paths, exeNames });
  }
  return evidence({ target, aumids, paths, exeNames: programNames(target), arguments: args });
}

/** Evidence of a file an item opens directly: a program file itself, or the
 *  file a `file:` URL names (only a program file has `exeNames`). */
export function programEvidence(path: string, environment: WindowsEnvironment): WindowsItemEvidence {
  return pathEvidence(path, {}, environment);
}

/** Evidence of an internet shortcut: a `file:` URL is a program path, any
 *  other URL is kept as is (`urls`). */
export function internetShortcutEvidence(info: InternetShortcutInfo, environment: WindowsEnvironment): WindowsItemEvidence {
  if (info.url === undefined) return {};
  const path = fileUrlPath(info.url);
  return path === null ? evidence({ urls: [info.url] }) : programEvidence(path, environment);
}

/** The shortcut with a target that is only its RelativePath resolved against
 *  the `.lnk` file's folder, so the evidence names an absolute path. */
function withResolvedTarget(link: ShellLinkInfo, linkPath: string, environment: WindowsEnvironment): ShellLinkInfo {
  const { targetPath, relativePath } = link;
  if (relativePath === undefined || targetPath !== relativePath || !isAbsolutePath(linkPath)) return link;
  if (isAbsolutePath(expandEnvironmentPath(relativePath, environment))) return link;
  return { ...link, targetPath: resolvePath(linkPath.replace(/[\\/][^\\/]*$/, ""), relativePath) };
}

/**
 * Evidence of a launchable item: an AppsFolder item (`shell:AppsFolder\<AUMID>`,
 * its AUMID, nothing read), or by its extension a program file (`.exe`,
 * `.msc`, `.cpl`) or a shortcut (`.lnk`, `.url`) whose bytes `readFile`
 * returns; a shortcut that only carries a RelativePath has it resolved
 * against the shortcut's own folder. Null when the item carries no app
 * evidence — another Shell location or file type, or a shortcut that cannot
 * be read or parsed.
 * Never throws.
 */
export async function readItemEvidence(
  path: string,
  readFile: (path: string) => Promise<Uint8Array>,
  environment: WindowsEnvironment
): Promise<WindowsItemEvidence | null> {
  if (isShellParsingName(path)) {
    const aumid = appsFolderAumid(path);
    return aumid === null ? null : evidence({ target: path, launcher: "apps-folder", aumids: [aumid] });
  }
  const extension = extensionOf(path)?.toLowerCase();
  if (PROGRAM_FILE_PATTERN.test(path)) return programEvidence(path, environment);
  if (extension !== "lnk" && extension !== "url") return null;
  try {
    const bytes = await readFile(path);
    if (extension === "lnk") {
      const info = parseShellLink(bytes);
      return info ? shortcutEvidence(withResolvedTarget(info, path, environment), environment) : null;
    }
    const info = parseInternetShortcut(bytes);
    return info ? internetShortcutEvidence(info, environment) : null;
  } catch {
    return null;
  }
}

/**
 * The program file whose PE version strings belong to an item's evidence:
 * its target when that is an absolute `.exe` path the item reaches directly
 * or opens through `explorer.exe <program>`; never through another launcher
 * (the target would be the launcher, whose strings describe the launcher, not
 * the program). Null when there is none.
 */
export function programVersionTarget(evidence: WindowsItemEvidence): string | null {
  const target = evidence.target;
  if (target === undefined || !isAbsolutePath(target) || !/\.exe$/i.test(target)) return null;
  return evidence.launcher === undefined || evidence.launcher === "explorer" ? target : null;
}

/**
 * The evidence with the PE version strings (CompanyName, ProductName,
 * OriginalFilename) of its `programVersionTarget`, which `windows-exe`
 * conditions match and which recognize a renamed executable. `open` returns
 * random access to a program file, or null when it cannot be read; the
 * evidence comes back unchanged when there is no such target, the file
 * cannot be opened, or it has no version resource. Never throws.
 */
export async function withProgramVersion(
  evidence: WindowsItemEvidence,
  open: (path: string) => Promise<RandomAccessFile | null>
): Promise<WindowsItemEvidence> {
  const target = programVersionTarget(evidence);
  if (target === null) return evidence;
  try {
    const file = await open(target);
    const info = file ? await readPeVersionInfo(file) : null;
    const version = info ? peVersionStrings(info) : undefined;
    return version ? { ...evidence, version } : evidence;
  } catch {
    return evidence;
  }
}
