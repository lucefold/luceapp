import { PATH_PLACEHOLDERS } from "../path-pattern.ts";

/** Process environment variables (`process.env`-shaped). */
export type WindowsEnvironment = Readonly<Record<string, string | undefined>>;

/** {4234D49B-0245-4DF3-B780-3893943456E1} — the shell AppsFolder (every
 *  installed app, by AUMID). */
export const APPS_FOLDER_CLSID = "{4234D49B-0245-4DF3-B780-3893943456E1}";

/** An app inside AppsFolder: `shell:AppsFolder\<AUMID>` or
 *  `[shell:]::{AppsFolder CLSID}\<AUMID>`, the AUMID quoted or not. */
const APPS_FOLDER_ITEM = new RegExp(`^(?:shell:AppsFolder|(?:shell:)?::${APPS_FOLDER_CLSID.replace(/[{}]/g, "\\$&")})\\\\("[^"\\\\/]+"|[^\\s"\\\\/]+)$`, "i");

const ABSOLUTE_PATH = /^[a-z]:\\|^\\\\/i;

// Windows process.env normally answers directly. Plain objects may use different casing.
function variablesOf(environment: WindowsEnvironment) {
  let keys: string[] | undefined;
  return (name: string): string | undefined => {
    const direct = environment[name];
    if (typeof direct === "string" && direct.length) return direct;
    const wanted = name.toLowerCase();
    keys ??= Object.keys(environment);
    for (const key of keys) {
      if (key.toLowerCase() !== wanted) continue;
      const value = environment[key];
      if (typeof value === "string" && value.length) return value;
    }
    return undefined;
  };
}

function expand(path: string, lookup: ReturnType<typeof variablesOf>): string {
  return path.replace(/%([^%\\/]+)%/g, (whole, name: string) => lookup(name) ?? whole).replace(/\//g, "\\");
}

/** Expands `%Var%` references (unknown ones stay) and uses backslashes. */
export function expandEnvironmentPath(path: string, environment: WindowsEnvironment): string {
  return expand(path, variablesOf(environment));
}

/** True for a full Windows path: a drive path (`C:\…`) or a network path (`\\server\…`). */
export function isAbsolutePath(path: string): boolean {
  return ABSOLUTE_PATH.test(path.replace(/\//g, "\\"));
}

/** True for a Shell parsing name rather than a file-system path:
 *  `::{CLSID}` (This PC, the Recycle Bin, …) or `shell:<Known folder>`. */
export function isShellParsingName(path: string): boolean {
  return /^(?:shell:|::\{)/i.test(path.trim());
}

/** The AUMID of an AppsFolder item named in `text` (a parsing name or
 *  `explorer.exe` arguments), or null. */
export function appsFolderAumid(text: string): string | null {
  const argument = text.trim().replace(/^"([^"]*)"$/, "$1");
  return APPS_FOLDER_ITEM.exec(argument)?.[1]?.replace(/^"|"$/g, "") ?? null;
}

/** `relative` resolved against the absolute folder `base` (`.` and `..`
 *  segments applied, never above the drive or share root); an absolute
 *  `relative` is returned as is. */
export function resolvePath(base: string, relative: string): string {
  const path = relative.replace(/\//g, "\\");
  if (isAbsolutePath(path)) return path;
  const parts = base.replace(/\//g, "\\").replace(/\\+$/, "").split("\\");
  const root = parts[0] === "" ? 4 : 1;
  for (const segment of path.split("\\")) {
    if (segment === "" || segment === ".") continue;
    if (segment !== "..") parts.push(segment);
    else if (parts.length > root) parts.pop();
  }
  return parts.length === 1 ? `${parts[0] ?? ""}\\` : parts.join("\\");
}

/**
 * The full-path forms a program may be identified by: the expanded path, then
 * the same path with each known folder it lies in collapsed to a `%Name%`
 * placeholder, longest folder first (`%LOCALAPPDATA%\X\x.exe`, then
 * `%USERPROFILE%\AppData\Local\X\x.exe`), so a pattern anchored at any of
 * those placeholders matches. Relative paths have no forms.
 */
export function programPathForms(path: string | undefined, environment: WindowsEnvironment): string[] {
  if (path === undefined || path.length === 0) return [];
  const lookup = variablesOf(environment);
  const expanded = expand(path, lookup);
  if (!isAbsolutePath(expanded)) return [];
  const lower = expanded.toLowerCase();
  const forms = PATH_PLACEHOLDERS.flatMap((name) => {
    const value = lookup(name)?.replace(/\//g, "\\").replace(/\\+$/, "");
    return value !== undefined && lower.startsWith(`${value.toLowerCase()}\\`) ? [{ length: value.length, form: `%${name}%${expanded.slice(value.length)}` }] : [];
  })
    .sort((left, right) => right.length - left.length)
    .map((entry) => entry.form);
  return [expanded, ...forms];
}
