import { globSegmentProblem, globSegmentSource } from "./glob.ts";
import { pathKey, PROGRAM_FILE_PATTERN } from "./keys.ts";

/** Folders an anchored pattern may start with, as `%Name%` placeholders;
 *  evidence offers each program path in these forms (`programPathForms`). */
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

/**
 * Path patterns: how a `windows-exe` entry recognizes a program by where it
 * is installed. Segments are separated by `\` (or `/`) and compared
 * case-insensitively; the last segment names the program (`.exe`, `.msc`, or
 * `.cpl`).
 *
 * - Suffix pattern (the usual form): `英雄联盟\WeGameLauncher\launcher.exe`
 *   matches a program path ending in those segments, on any drive and under
 *   any install root.
 * - Anchored pattern: starts with a drive (`C:\…`) or a `%Folder%`
 *   placeholder (`%ProgramFiles%\Vendor\app.exe`) and matches the whole path;
 *   evidence offers every path expanded and with its folder collapsed.
 * - `*` inside a segment matches any characters within that segment
 *   (`XiaomiPCManager\*\XiaomiPcManager.exe` for a version folder,
 *   `图吧工具箱*\图吧工具箱*.exe` for a year-named program); a whole `**`
 *   segment matches any number of segments. A program segment that is only a
 *   wildcard (`Windows Kits\10\**\*.exe`) covers a whole install folder.
 */
export interface PathPattern {
  /** The normalized pattern (lowercase, backslashes). */
  readonly key: string;
  /** Whether the pattern starts at a drive or `%Folder%` placeholder. */
  readonly anchored: boolean;
  /** The program file name when the program segment has no wildcard: how
   *  entries are indexed; a pattern without one is tested against every path. */
  readonly exe: string | null;
  /** Whether the program segment is only a wildcard (`*.exe`): the pattern
   *  covers a whole install folder instead of naming a program. */
  readonly wholeFolder: boolean;
  /** Whether a full program path (any form) matches. */
  test(path: string): boolean;
}

const DRIVE = /^[a-z]:$/;
const PLACEHOLDER = /^%[^%]+%$/;
const KNOWN_PLACEHOLDERS: ReadonlySet<string> = new Set(PATH_PLACEHOLDERS.map((name) => `%${name.toLowerCase()}%`));
const INVALID_CHARACTERS = /[<>"|?]/;

function hasControlCharacter(value: string): boolean {
  return [...value].some((character) => character.charCodeAt(0) < 0x20);
}

function segmentsOf(pattern: string): string[] {
  return pathKey(pattern).split("\\");
}

/** Problems that make a path pattern unusable (empty when it is valid). */
export function pathPatternProblems(pattern: string): string[] {
  const problems: string[] = [];
  if (pattern.trim().length === 0) return ["path pattern is empty"];
  if (INVALID_CHARACTERS.test(pattern) || hasControlCharacter(pattern)) problems.push("path pattern has characters a Windows path cannot contain");
  if (/^\\\\|^\/\//.test(pattern.trim())) problems.push("path pattern cannot be a network path");
  const segments = segmentsOf(pattern);
  const first = segments[0] ?? "";
  const anchored = DRIVE.test(first) || PLACEHOLDER.test(first);
  if (PLACEHOLDER.test(first) && !KNOWN_PLACEHOLDERS.has(first)) problems.push(`unknown folder placeholder ${first}`);
  const body = anchored ? segments.slice(1) : segments;
  const last = body.at(-1) ?? "";
  if (body.length < 2) problems.push("path pattern needs a folder and the program");
  if (!PROGRAM_FILE_PATTERN.test(last) || last.includes("**")) problems.push("path pattern must end in the program's file name (.exe, .msc, .cpl)");
  for (const segment of body) {
    const globProblem = globSegmentProblem(segment);
    if (segment === "" || segment === "." || segment === "..") problems.push("path pattern has an empty or relative segment");
    else if (globProblem !== null) problems.push(globProblem);
    else if (segment.includes(":") || segment.includes("%")) problems.push(`segment "${segment}" cannot hold a drive or placeholder`);
  }
  if (!anchored && body[0] === "**") problems.push("a suffix pattern already matches under any folder; drop the leading **");
  if (!anchored && body.length >= 2 && !body.slice(0, -1).some((segment) => /[^*]/.test(segment))) problems.push("a suffix pattern needs at least one named folder");
  return [...new Set(problems)];
}

/** Compiles a valid pattern (check it with `pathPatternProblems` first). */
export function compilePathPattern(pattern: string): PathPattern {
  const { matchesKey, ...fields } = compilePathKeyPattern(pattern);
  return { ...fields, test: (path) => matchesKey(pathKey(path)) };
}

/** The catalog compares several patterns against the same normalized path. */
export function compilePathKeyPattern(pattern: string) {
  const segments = segmentsOf(pattern);
  const anchored = DRIVE.test(segments[0] ?? "") || PLACEHOLDER.test(segments[0] ?? "");
  let source = "";
  segments.forEach((segment, index) => {
    if (index === segments.length - 1) source += globSegmentSource(segment, "\\");
    else if (segment === "**") source += "(?:[^\\\\]+\\\\)*";
    else source += `${globSegmentSource(segment, "\\")}\\\\`;
  });
  const expression = new RegExp(`${anchored ? "^" : "(?:^|\\\\)"}${source}$`);
  const last = segments.at(-1) ?? "";
  return {
    key: segments.join("\\"),
    anchored,
    exe: last.includes("*") ? null : last,
    wholeFolder: /^\*(?:\.[^.*]+)?$/.test(last),
    matchesKey: (key: string) => expression.test(key)
  };
}

/** Folders that hold installs rather than name a program; a portable
 *  pattern stops at them. */
const CONTAINER_FOLDERS: ReadonlySet<string> = new Set([
  "program files",
  "program files (x86)",
  "programs",
  "programdata",
  "appdata",
  "local",
  "roaming",
  "users",
  "windowsapps",
  "common files",
  "desktop",
  "downloads",
  "documents",
  "documents and settings"
]);

/** Folders whose children are user profiles: the profile folder names a
 *  person, so a portable pattern never keeps it. */
const USER_ROOTS: ReadonlySet<string> = new Set(["users", "documents and settings"]);

const VERSION_SUFFIX = /^(.*?)v?\d+(?:\.\d+){1,3}$/i;

export interface PortablePathPatternOptions {
  /** Install folders kept above the program (default 2). */
  depth?: number;
}

/**
 * A suffix pattern for a program path that survives other drives and install
 * roots: the program and up to `depth` named folders above it, stopping at
 * drives, placeholders, folders that only hold installs (`Program Files`,
 * `AppData`, user folders), and a user profile (the folder under `Users`,
 * which names a person, not the program — patterns go into a public
 * dataset), with version numbers turned into `*` (a version folder does not
 * count toward `depth`):
 * `D:\Program Files\MI\XiaomiPCManager\5.3.0.334\XiaomiPcManager.exe` →
 * `MI\XiaomiPCManager\*\XiaomiPcManager.exe`. Null when nothing above the
 * program names it (a program directly in `Program Files`, on the desktop, or
 * in a user profile).
 */
export function portablePathPattern(path: string, options: PortablePathPatternOptions = {}): string | null {
  const depth = Math.max(1, options.depth ?? 2);
  const segments = path.trim().replace(/\//g, "\\").split("\\").filter((segment) => segment.length > 0);
  const program = segments.pop();
  if (program === undefined || !PROGRAM_FILE_PATTERN.test(program)) return null;
  const folders: string[] = [];
  let named = 0;
  for (let index = segments.length - 1; index >= 0 && named < depth; index -= 1) {
    const segment = segments[index] ?? "";
    const key = segment.toLowerCase();
    if (DRIVE.test(key) || PLACEHOLDER.test(key) || CONTAINER_FOLDERS.has(key) || USER_ROOTS.has(segments[index - 1]?.toLowerCase() ?? "")) break;
    const version = VERSION_SUFFIX.exec(segment);
    const folder = version ? `${version[1] ?? ""}*` : segment;
    folders.unshift(folder);
    if (/[^*]/.test(folder)) named += 1;
  }
  while (folders[0] !== undefined && !/[^*]/.test(folders[0])) folders.shift();
  return named === 0 ? null : [...folders, program].join("\\");
}
