import type { AppEvidence } from "../catalog.ts";
import { exeNameKey, PROGRAM_FILE_PATTERN, steamAppIdOfUrl } from "../keys.ts";
import { fileUrlPath, parseInternetShortcut, type InternetShortcutInfo } from "./internet-shortcut.ts";
import { expandEnvironmentPath, programPathForms, type WindowsEnvironment } from "./paths.ts";
import { readPeVersionInfo, type RandomAccessFile } from "./pe-version.ts";
import { parseShellLink, type ShellLinkInfo } from "./shell-link.ts";

/** How an item reaches the program it opens, when not directly. */
export type WindowsLauncher = "squirrel" | "apps-folder" | "web-app" | "steam" | "mmc" | "explorer";

/** App evidence of one desktop item plus what it points at. */
export interface WindowsItemEvidence extends AppEvidence {
  /** The shortcut target (environment variables expanded), a `file:` URL's
   *  path, the program itself, or the path `explorer.exe` is asked to open. */
  readonly target?: string;
  /** The launcher that was unwrapped to reach the evidence. */
  readonly launcher?: WindowsLauncher;
  /** The shell location the item opens by CLSID (`{…}`, uppercase): a
   *  shortcut whose ID list starts at This PC, the Recycle Bin, …, or
   *  `explorer.exe shell:::{…}`. */
  readonly shellClsid?: string;
  /** The known folder the item opens by canonical name (`explorer.exe
   *  shell:Downloads`). */
  readonly shellName?: string;
}

interface EvidenceParts {
  target?: string | undefined;
  urls?: readonly string[];
  arguments?: string | undefined;
  launcher?: WindowsLauncher | undefined;
  aumids?: readonly string[];
  paths?: readonly string[];
  exeNames?: readonly string[];
  shellClsid?: string | undefined;
  shellName?: string | undefined;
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
  if (parts.shellClsid !== undefined) result.shellClsid = parts.shellClsid;
  if (parts.shellName !== undefined) result.shellName = parts.shellName;
  return result;
}

/** `explorer.exe shell:AppsFolder\<AUMID>` (by name or by the AppsFolder CLSID). */
const APPS_FOLDER_ARGUMENT = /shell:(?:AppsFolder|::\{4234D49B-0245-4DF3-B780-3893943456E1\})\\("[^"]+"|[^\s"]+)/i;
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
const EXPLORER_SWITCH = /^\/[a-z]+(?:,|\s+|$)/i;
/** `::{CLSID}` or `shell:::{CLSID}`, possibly nested (`::{A}\::{B}`: the last one). */
const SHELL_CLSID_LOCATION = /^(?:shell:)?::\{[^}]*\}(?:\\::\{[^}]*\})*$/i;
const LAST_CLSID = /\{([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\}$/i;
/** `shell:<Known folder canonical name>`, with no sub-path. */
const SHELL_NAME_LOCATION = /^shell:([^\\/:]+)$/i;
/** A URI with a scheme of two or more characters (a drive letter is one). */
const URI_LOCATION = /^[a-z][a-z0-9+.-]+:/i;

function isWebAppHost(exe: string): boolean {
  return WEB_APP_HOSTS.has(exe) || exe.endsWith("_proxy.exe");
}

/** What `explorer.exe <arguments>` is asked to open, without its switches;
 *  null when it opens File Explorer itself. */
function explorerLocation(args: string): string | null {
  let rest = args.trim();
  for (let match = EXPLORER_SWITCH.exec(rest); match; match = EXPLORER_SWITCH.exec(rest)) rest = rest.slice(match[0].length).trimStart();
  rest = rest.replace(/^"([^"]*)"$/, "$1").trim();
  return rest.length > 0 ? rest : null;
}

/** Evidence of `explorer.exe <location>`: the location, never File Explorer. */
function explorerEvidence(location: string, aumids: readonly string[], environment: WindowsEnvironment): WindowsItemEvidence {
  const launcher = "explorer";
  if (SHELL_CLSID_LOCATION.test(location)) {
    const clsid = LAST_CLSID.exec(location)?.[1];
    return evidence({ launcher, aumids, shellClsid: clsid === undefined ? undefined : `{${clsid.toUpperCase()}}` });
  }
  const shellName = SHELL_NAME_LOCATION.exec(location)?.[1];
  if (shellName !== undefined) return evidence({ launcher, aumids, shellName });
  if (URI_LOCATION.test(location) && !/^shell:/i.test(location)) return evidence({ launcher, aumids, urls: [location] });
  const opened = expandEnvironmentPath(location, environment);
  return evidence({ target: opened, launcher, aumids, paths: programPathForms(opened, environment), exeNames: [exeNameKey(opened)] });
}

/**
 * Evidence of a shortcut. Launchers are unwrapped so the evidence names the
 * program the user means: Squirrel shortcuts name the started executable
 * first (then `Update.exe`); AppsFolder shortcuts through `explorer.exe`
 * carry the app's AUMID and no File Explorer identity, and so does any other
 * `explorer.exe <location>` shortcut, which carries the location it opens (a
 * shell CLSID, a `shell:` known folder name, a URI, or a path); Chromium-family
 * web-app shortcuts (`--app-id=`) carry no browser identity, so a web app
 * never resolves to its browser; Steam shortcuts that launch a game through
 * `steam.exe` carry the game's `steam://rungameid/` URL and no Steam identity;
 * `mmc.exe <console>.msc` names the console first. Other shortcuts keep their
 * arguments, which `windows-exe` `args` conditions match (what a generic host
 * such as `pythonw.exe` or `cmd.exe` runs). Environment variables in the
 * target (`%comspec%`) are expanded before its file name is taken. A
 * shortcut without a file-system target keeps the shell folder its ID list
 * starts at (`shellClsid`).
 */
export function shortcutEvidence(link: ShellLinkInfo, environment: WindowsEnvironment): WindowsItemEvidence {
  const target = link.targetPath === undefined ? undefined : expandEnvironmentPath(link.targetPath, environment);
  const args = link.arguments ?? "";
  const aumids = link.appUserModelId !== undefined && link.appUserModelId.length > 0 ? [link.appUserModelId] : [];
  const exe = target === undefined ? "" : exeNameKey(target);

  const appsFolder = exe === "explorer.exe" ? APPS_FOLDER_ARGUMENT.exec(args) : null;
  if (appsFolder?.[1]) {
    const aumid = appsFolder[1].replace(/^"|"$/g, "");
    return evidence({ target, launcher: "apps-folder", aumids: [...aumids, aumid] });
  }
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
    const consoleName = exeNameKey(expandEnvironmentPath(consolePath, environment));
    return evidence({ target, launcher: "mmc", aumids, paths: programPathForms(consolePath, environment), exeNames: [consoleName, exe], arguments: args });
  }

  const paths = programPathForms(target, environment);
  const processStart = SQUIRREL_PROCESS_START.exec(args);
  const started = processStart?.[1] ?? processStart?.[2];
  if (started) {
    const startedExe = exeNameKey(started);
    const exeNames = exe.length > 0 && exe !== startedExe ? [startedExe, exe] : [startedExe];
    return evidence({ target, launcher: "squirrel", aumids, paths, exeNames });
  }
  return evidence({ target, aumids, paths, exeNames: exe.length > 0 ? [exe] : [], arguments: args, shellClsid: link.shellFolderClsid });
}

/** Evidence of a program file itself. */
export function programEvidence(path: string, environment: WindowsEnvironment): WindowsItemEvidence {
  const exe = exeNameKey(path);
  return evidence({ target: path, paths: programPathForms(path, environment), exeNames: PROGRAM_FILE_PATTERN.test(exe) ? [exe] : [] });
}

/** Evidence of an internet shortcut: a `file:` URL is a program path, any
 *  other URL is kept as is (`urls`). */
export function internetShortcutEvidence(info: InternetShortcutInfo, environment: WindowsEnvironment): WindowsItemEvidence {
  if (info.url === undefined) return {};
  const path = fileUrlPath(info.url);
  return path === null ? evidence({ urls: [info.url] }) : programEvidence(path, environment);
}

/**
 * Evidence of a launchable item by its extension: a program file (`.exe`,
 * `.msc`, `.cpl`), or a shortcut (`.lnk`, `.url`) whose bytes `readFile` returns. Null when the
 * item carries no app evidence — another file type, or a shortcut that cannot
 * be read or parsed. Never throws.
 */
export async function readItemEvidence(
  path: string,
  readFile: (path: string) => Promise<Uint8Array>,
  environment: WindowsEnvironment
): Promise<WindowsItemEvidence | null> {
  const extension = /\.([^.\\/]+)$/.exec(path)?.[1]?.toLowerCase();
  if (PROGRAM_FILE_PATTERN.test(path)) return programEvidence(path, environment);
  if (extension !== "lnk" && extension !== "url") return null;
  try {
    const bytes = await readFile(path);
    if (extension === "lnk") {
      const info = parseShellLink(bytes);
      return info ? shortcutEvidence(info, environment) : null;
    }
    const info = parseInternetShortcut(bytes);
    return info ? internetShortcutEvidence(info, environment) : null;
  } catch {
    return null;
  }
}

/**
 * The program file whose PE version strings belong to an item's evidence:
 * its `.exe` target, unless the item goes through a launcher (the target
 * would be the launcher, whose strings describe the launcher, not the
 * program). Null when there is none.
 */
export function programVersionTarget(evidence: WindowsItemEvidence): string | null {
  const target = evidence.target;
  return target !== undefined && evidence.launcher === undefined && /\.exe$/i.test(target) ? target : null;
}

/**
 * The evidence with the PE version strings (CompanyName, ProductName,
 * OriginalFilename) of the program it targets, which `windows-exe`
 * conditions match and which recognize a renamed executable. `open` returns
 * random access to a program file, or null when it cannot be read; the
 * evidence comes back unchanged when the target is not an `.exe`, the item
 * goes through a launcher (the target would be the launcher, whose strings
 * describe the launcher, not the program), the file cannot be opened, or it
 * has no version resource. Never throws.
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
    if (!info) return evidence;
    const version = {
      ...(info.companyName !== undefined ? { companyName: info.companyName } : {}),
      ...(info.productName !== undefined ? { productName: info.productName } : {}),
      ...(info.originalFilename !== undefined ? { originalFilename: info.originalFilename } : {})
    };
    return Object.keys(version).length > 0 ? { ...evidence, version } : evidence;
  } catch {
    return evidence;
  }
}
