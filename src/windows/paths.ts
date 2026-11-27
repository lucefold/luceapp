/** Process environment variables (`process.env`-shaped). */
export type WindowsEnvironment = Readonly<Record<string, string | undefined>>;

/** Folders a portable program path may start with, as `%Name%` placeholders. */
export const PATH_PLACEHOLDERS = [
  "ProgramFiles",
  "ProgramFiles(x86)",
  "LOCALAPPDATA",
  "APPDATA",
  "USERPROFILE",
  "ProgramData",
  "SystemRoot",
  "PUBLIC"
] as const;

function environmentValue(environment: WindowsEnvironment, name: string): string | undefined {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(environment)) {
    if (key.toLowerCase() === wanted && typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}

/** Expands `%Var%` references (unknown ones stay) and uses backslashes. */
export function expandEnvironmentPath(path: string, environment: WindowsEnvironment): string {
  return path.replace(/%([^%\\/]+)%/g, (whole, name: string) => environmentValue(environment, name) ?? whole).replace(/\//g, "\\");
}

/** True for a Shell parsing name rather than a file-system path:
 *  `::{CLSID}` (This PC, the Recycle Bin, …) or `shell:<Known folder>`. */
export function isShellParsingName(path: string): boolean {
  return /^(?:shell:|::\{)/i.test(path.trim());
}

/**
 * The full-path forms a program may be identified by: the expanded path, then
 * the same path with its longest known folder collapsed to a `%Name%`
 * placeholder (`%ProgramFiles%\Vendor\App\app.exe`), so datasets and packs can
 * key portable paths. Relative paths have no forms.
 */
export function programPathForms(path: string | undefined, environment: WindowsEnvironment): string[] {
  if (path === undefined || path.length === 0) return [];
  const expanded = expandEnvironmentPath(path, environment);
  if (!/^[a-z]:\\|^\\\\/i.test(expanded)) return [];
  const forms = [expanded];
  const lower = expanded.toLowerCase();
  const prefixes = PATH_PLACEHOLDERS.map((name) => {
    const value = environmentValue(environment, name)?.replace(/[\\/]+$/, "");
    return value === undefined ? null : { name, value };
  })
    .filter((entry): entry is { name: (typeof PATH_PLACEHOLDERS)[number]; value: string } => entry !== null)
    .sort((left, right) => right.value.length - left.value.length);
  for (const { name, value } of prefixes) {
    if (lower.startsWith(`${value.toLowerCase()}\\`)) {
      forms.push(`%${name}%${expanded.slice(value.length)}`);
      break;
    }
  }
  return forms;
}
