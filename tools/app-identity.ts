import { readdirSync, readFileSync, writeFileSync, mkdirSync, type Dirent } from "node:fs";
import { open, readdir, readFile, stat, type FileHandle } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import {
  appIdKey,
  createAppCatalog,
  GENERIC_EXECUTABLES,
  SOURCE_KINDS,
  validateDataset,
  type AppCatalog,
  type AppIdentityDataset,
  type AppResolution,
  type ItemType
} from "../src/index.ts";
import { APP_IDENTITY_DATASET } from "../src/data/index.ts";
import {
  classifyItem,
  itemTypeOfPath,
  readItemEvidence,
  withProgramVersion,
  type RandomAccessFile,
  type WindowsEnvironment,
  type WindowsItemEvidence
} from "../src/windows/index.ts";
import {
  acceptProposals,
  nameKey,
  programSightings,
  proposeAppleFill,
  proposeMsixFill,
  proposeNewRecords,
  proposeSteam,
  scoopSightings,
  steamSightings,
  type Proposal,
  type ScoopApp,
  type WingetLookup
} from "./enrich.ts";
import { appleClient, deepSeekClient, steamClient } from "./services.ts";

/**
 * Maintenance tool for the app identity dataset (the registry
 * src/data/ids.json and the sources src/data/sources/*.json; rules in
 * docs/maintenance.md).
 *
 *   node tools/app-identity.ts check [--appfilter <file>...]
 *     Validates the dataset; with appfilters, also lists identities whose
 *     Android packages none of the given packs cover (informational).
 *
 *   node tools/app-identity.ts candidates --scoop <bucket-dir>...
 *       --appfilter <file>... [--out <file>]
 *     Proposes Windows↔Android pairs: Scoop manifest shortcuts (exe + display
 *     name) whose normalized name equals an appfilter item `name` (Lawnicons
 *     and Arcticons carry them).
 *
 *   node tools/app-identity.ts winget --index <index.db> [--out <file>]
 *     Cross-references identities with the winget source index (`Public/index.db`
 *     inside https://cdn.winget.microsoft.com/cache/source.msix): `winget`
 *     source entries missing from the index, and winget packages matching an
 *     identity by package family name, command (portable executable), or
 *     normalized name that its `winget` entries do not list yet.
 *
 *   node tools/app-identity.ts scan [--dir <folder>...] [--start-menu] [--out <file>]
 *     Resolves and classifies every item on this machine's desktops (or in
 *     the given folders, each entry one item; with --start-menu also every
 *     shortcut in both Start Menu trees) and prints the coverage of
 *     launchable items and the items per type; the report (evidence, type,
 *     resolution, and the version strings of unresolved programs) holds
 *     local paths, so write it under tmp/.
 *
 *   node tools/app-identity.ts enrich new [--scan <scan.json>] [--scoop <bucket-dir>...] [--index <index.db>]
 *       [--apple] [--concurrency <n>] [--limit <n>] --out <file>
 *   node tools/app-identity.ts enrich msix --index <index.db> --out <file>
 *   node tools/app-identity.ts enrich fill [--limit <n>] --out <file>
 *   node tools/app-identity.ts enrich steam [--scan <scan.json>] [--top] [--appid <id>...] [--limit <n>] --out <file>
 *     Proposals (tools/enrich.ts): identities for programs no entry covers
 *     (seen by scan or listed by Scoop shortcuts; DeepSeek, needs
 *     DEEPSEEK_API_KEY), package family names from the winget index (no
 *     model), App Store ids for existing identities (DeepSeek + iTunes), and
 *     identities for Steam apps that scanned shortcuts launch, Steam's most
 *     played chart lists (--top), or that are given (Steam store + DeepSeek).
 *     The model only chooses among identifiers that the scan, Scoop, the
 *     winget index, Google Play URLs in DeepSeek search hits, or Apple's
 *     iTunes API returned; each proposal lists its failed gates.
 *
 *   node tools/app-identity.ts accept <proposals.json>...
 *     Merges the proposals that passed every gate with high confidence into
 *     the registry and the sources, validates the result, and writes it;
 *     prints what it kept out.
 *
 * Other output is a review list for tmp/, never data: a person checks each
 * candidate before adding it with its `source` and today's `reviewed` date.
 * Scoop buckets (MIT/Unlicense manifests), Lawnicons (Apache-2.0), and the
 * winget index (MIT) are inputs only; nothing from them is copied besides
 * reviewed identifiers.
 */

interface Arguments {
  command: string;
  positional: string[];
  scoop: string[];
  appfilter: string[];
  dir: string[];
  appid: string[];
  index: string | undefined;
  scan: string | undefined;
  limit: string | undefined;
  concurrency: string | undefined;
  apple: boolean;
  top: boolean;
  startMenu: boolean;
  out: string | undefined;
}

const LIST_FLAGS = ["scoop", "appfilter", "dir", "appid"] as const;
const VALUE_FLAGS = ["index", "scan", "limit", "concurrency", "out"] as const;
type ListFlag = (typeof LIST_FLAGS)[number];
type ValueFlag = (typeof VALUE_FLAGS)[number];

function parseArguments(argv: readonly string[]): Arguments {
  const parsed: Arguments = {
    command: argv[0] ?? "",
    positional: [],
    scoop: [],
    appfilter: [],
    dir: [],
    appid: [],
    index: undefined,
    scan: undefined,
    limit: undefined,
    concurrency: undefined,
    apple: false,
    top: false,
    startMenu: false,
    out: undefined
  };
  let flag: ListFlag | ValueFlag | null = null;
  for (const value of argv.slice(1)) {
    const name = value.startsWith("--") ? value.slice(2) : null;
    if (name === "apple" || name === "top") {
      parsed[name] = true;
      flag = null;
    } else if (name === "start-menu") {
      parsed.startMenu = true;
      flag = null;
    } else if (name !== null && ((LIST_FLAGS as readonly string[]).includes(name) || (VALUE_FLAGS as readonly string[]).includes(name))) {
      flag = name as ListFlag | ValueFlag;
    } else if (flag !== null && (VALUE_FLAGS as readonly string[]).includes(flag)) {
      parsed[flag as ValueFlag] = value;
      flag = null;
    } else if (flag !== null) {
      parsed[flag as ListFlag].push(value);
    } else if (name === null) {
      parsed.positional.push(value);
    } else {
      throw new Error(`Unexpected argument: ${value}`);
    }
  }
  return parsed;
}

const DATA_DIRECTORY = fileURLToPath(new URL("../src/data/", import.meta.url));

/** Writes the registry and every source as the dataset's JSON files. */
function writeDataset(dataset: AppIdentityDataset): void {
  writeFileSync(join(DATA_DIRECTORY, "ids.json"), `${JSON.stringify(dataset.ids, null, 2)}\n`);
  for (const kind of SOURCE_KINDS) writeFileSync(join(DATA_DIRECTORY, "sources", `${kind}.json`), `${JSON.stringify(dataset.sources[kind] ?? [], null, 2)}\n`);
}

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function writeReview(json: unknown, out: string | undefined, count: number, label: string): void {
  const text = `${JSON.stringify(json, null, 2)}\n`;
  if (!out) {
    process.stdout.write(text);
    return;
  }
  const target = resolve(out);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
  console.log(`${count} ${label} written to ${target} — review each before adding it.`);
}

// ---------------------------------------------------------------------------
// candidates (Scoop × appfilter)
// ---------------------------------------------------------------------------

export interface AppFilterItem {
  packageName: string;
  name: string;
}

export function parseAppFilterItems(xml: string): AppFilterItem[] {
  const items: AppFilterItem[] = [];
  const source = xml.replace(/<!--[\s\S]*?-->/g, "");
  for (const match of source.matchAll(/<item\b([^>]*)\/?>/g)) {
    const attributes = new Map<string, string>();
    for (const attribute of (match[1] ?? "").matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)) attributes.set(attribute[1] ?? "", attribute[2] ?? "");
    const component = /ComponentInfo\{([^/}]+)\//.exec(attributes.get("component") ?? "");
    const name = attributes.get("name");
    if (component?.[1] && name) items.push({ packageName: component[1], name });
  }
  return items;
}

export interface ScoopShortcut {
  app: string;
  exe: string;
  name: string;
}

function shortcutsOf(manifest: unknown): unknown[] {
  if (typeof manifest !== "object" || manifest === null) return [];
  const record = manifest as Record<string, unknown>;
  const direct: unknown[] = Array.isArray(record.shortcuts) ? record.shortcuts : [];
  const architecture = record.architecture as Record<string, Record<string, unknown>> | undefined;
  const nested = Object.values(architecture ?? {}).flatMap((entry): unknown[] => (Array.isArray(entry?.shortcuts) ? entry.shortcuts : []));
  return [...direct, ...nested];
}

export function scoopShortcuts(app: string, manifest: unknown): ScoopShortcut[] {
  const result: ScoopShortcut[] = [];
  for (const shortcut of shortcutsOf(manifest)) {
    if (!Array.isArray(shortcut) || typeof shortcut[0] !== "string" || typeof shortcut[1] !== "string") continue;
    const exe = basename(shortcut[0].replace(/\\/g, "/")).toLowerCase();
    if (!exe.endsWith(".exe")) continue;
    result.push({ app, exe, name: shortcut[1] });
  }
  return result;
}

export interface IdentityCandidate {
  exe: string;
  scoopApp: string;
  shortcutName: string;
  appFilterName: string;
  android: string[];
}

export function proposeCandidates(
  shortcuts: readonly ScoopShortcut[],
  items: readonly AppFilterItem[],
  knownExecutables: ReadonlySet<string>
): IdentityCandidate[] {
  const byName = new Map<string, { name: string; packages: Set<string> }>();
  for (const item of items) {
    const key = nameKey(item.name);
    if (key.length < 3) continue;
    const entry = byName.get(key) ?? { name: item.name, packages: new Set<string>() };
    entry.packages.add(item.packageName);
    byName.set(key, entry);
  }
  const candidates = new Map<string, IdentityCandidate>();
  for (const shortcut of shortcuts) {
    if (knownExecutables.has(shortcut.exe) || GENERIC_EXECUTABLES.has(shortcut.exe) || candidates.has(shortcut.exe)) continue;
    const match = byName.get(nameKey(shortcut.name)) ?? byName.get(nameKey(shortcut.app));
    if (!match) continue;
    candidates.set(shortcut.exe, {
      exe: shortcut.exe,
      scoopApp: shortcut.app,
      shortcutName: shortcut.name,
      appFilterName: match.name,
      android: [...match.packages].sort()
    });
  }
  return [...candidates.values()].sort((left, right) => left.exe.localeCompare(right.exe));
}

/** The manifests of Scoop bucket directories (a bucket repository or its bucket/ folder). */
export function readScoopApps(directories: readonly string[]): ScoopApp[] {
  const apps: ScoopApp[] = [];
  for (const directory of directories) {
    const bucket = readdirSync(directory).includes("bucket") ? join(directory, "bucket") : directory;
    for (const file of readdirSync(bucket).filter((name) => name.endsWith(".json")).sort()) {
      try {
        const manifest = JSON.parse(readFileSync(join(bucket, file), "utf8")) as { description?: unknown; homepage?: unknown };
        const app = file.slice(0, -5);
        const shortcuts = scoopShortcuts(app, manifest).map(({ exe, name }) => ({ exe, name }));
        if (shortcuts.length === 0) continue;
        apps.push({
          app,
          shortcuts,
          ...(typeof manifest.description === "string" ? { description: manifest.description } : {}),
          ...(typeof manifest.homepage === "string" ? { homepage: manifest.homepage } : {})
        });
      } catch (error) {
        console.warn(`skipped ${join(bucket, file)}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  return apps;
}

function readScoopBuckets(directories: readonly string[]): ScoopShortcut[] {
  const shortcuts: ScoopShortcut[] = [];
  for (const directory of directories) {
    const bucket = readdirSync(directory).includes("bucket") ? join(directory, "bucket") : directory;
    for (const file of readdirSync(bucket).filter((name) => name.endsWith(".json"))) {
      try {
        shortcuts.push(...scoopShortcuts(file.slice(0, -5), JSON.parse(readFileSync(join(bucket, file), "utf8")) as unknown));
      } catch (error) {
        console.warn(`skipped ${join(bucket, file)}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  return shortcuts;
}

// ---------------------------------------------------------------------------
// winget (source index cross-reference)
// ---------------------------------------------------------------------------

/** What the winget index knows that can point at a record. */
export interface WingetIndex {
  /** Every package id in the index, lowercase. */
  ids: ReadonlySet<string>;
  /** Package ids by lowercase package family name. */
  byFamily(family: string): readonly string[];
  /** Package ids by lowercase command (portable executable stem). */
  byCommand(command: string): readonly string[];
  /** Package ids by normalized package name (`nameKey`). */
  byName(key: string): readonly string[];
  /** Latest display name and normalized publisher of a package id. */
  describe(id: string): { name: string; publisher: string } | null;
  /** Package family names any version of a package id lists. */
  familiesOf(id: string): readonly string[];
}

/** winget packages that may be a scanned program: by command, then by name. */
export function wingetLookup(index: WingetIndex): WingetLookup {
  return {
    candidates: (exes, names) => {
      const ids = new Set([
        ...exes.flatMap((exe) => index.byCommand(exe.replace(/\.exe$/i, "").toLowerCase())),
        ...names.flatMap((name) => index.byName(nameKey(name)))
      ]);
      return [...ids].slice(0, 12).flatMap((id) => {
        const info = index.describe(id);
        return info ? [{ id, ...info }] : [];
      });
    },
    families: (id) => index.familiesOf(id)
  };
}

export interface WingetReview {
  id: string;
  /** `xref.winget` ids the index does not contain. */
  missing: string[];
  /** Index packages matching the record and not listed yet, with why. */
  candidates: { winget: string; why: string[] }[];
}

export function reviewWinget(dataset: AppIdentityDataset, index: WingetIndex): WingetReview[] {
  const reviews: WingetReview[] = [];
  const of = <T extends { id: string }>(entries: readonly T[] | undefined, id: string) => (entries ?? []).filter((entry) => appIdKey(entry.id) === appIdKey(id));
  for (const record of dataset.ids) {
    const packages = of(dataset.sources.winget, record.id).map((entry) => entry.packageId);
    const listed = new Set(packages.map((id) => id.toLowerCase()));
    const missing = packages.filter((id) => !index.ids.has(id.toLowerCase()));
    const found = new Map<string, Set<string>>();
    const add = (ids: readonly string[], why: string) => {
      for (const id of ids) {
        if (listed.has(id.toLowerCase())) continue;
        const reasons = found.get(id) ?? new Set<string>();
        reasons.add(why);
        found.set(id, reasons);
      }
    };
    for (const entry of of(dataset.sources["windows-app"], record.id)) if (entry.msix) add(index.byFamily(entry.msix.toLowerCase()), `msix:${entry.msix}`);
    for (const entry of of(dataset.sources["windows-exe"], record.id)) if (entry.exe !== undefined) add(index.byCommand(entry.exe.replace(/\.exe$/, "")), `command:${entry.exe}`);
    add(index.byName(nameKey(record.name)), "name");
    const candidates = [...found.entries()].map(([winget, why]) => ({ winget, why: [...why] })).sort((left, right) => left.winget.localeCompare(right.winget));
    if (missing.length > 0 || candidates.length > 0) reviews.push({ id: record.id, missing, candidates });
  }
  return reviews;
}

/** Runs `use` over a winget source index (`Public/index.db`, schema v1). */
async function withWingetIndex<T>(file: string, use: (index: WingetIndex) => T | Promise<T>): Promise<T> {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return await use(readWingetIndex(db));
  } finally {
    db.close();
  }
}

function readWingetIndex(db: DatabaseSync): WingetIndex {
  const ids = new Set(db.prepare("select id from ids").all().map((row) => String(row.id).toLowerCase()));
  const query = (sql: string) => {
    const statement = db.prepare(sql);
    return (value: string) => statement.all(value).map((row) => String(row.id));
  };
  const familiesStatement = db.prepare(
    "select distinct p.pfn as pfn from ids i join manifest m on m.id = i.rowid join pfns_map pm on pm.manifest = m.rowid join pfns p on p.rowid = pm.pfn where lower(i.id) = lower(?)"
  );
  const familiesOf = (id: string) => familiesStatement.all(id).map((row) => String(row.pfn));
  const byFamily = query(
    "select distinct i.id as id from pfns p join pfns_map pm on pm.pfn = p.rowid join manifest m on m.rowid = pm.manifest join ids i on i.rowid = m.id where lower(p.pfn) = ?"
  );
  const byCommand = query(
    "select distinct i.id as id from commands c join commands_map cm on cm.command = c.rowid join manifest m on m.rowid = cm.manifest join ids i on i.rowid = m.id where lower(c.command) = ?"
  );
  const normalizedNames = new Map<string, Set<string>>();
  const info = new Map<string, { name: string; publisher: string }>();
  const rows = db
    .prepare(
      "select n.name as name, i.id as id, coalesce(np.norm_publisher, '') as publisher from manifest m join names n on n.rowid = m.name join ids i on i.rowid = m.id left join norm_publishers_map npm on npm.manifest = m.rowid left join norm_publishers np on np.rowid = npm.norm_publisher order by m.rowid"
    )
    .all();
  for (const row of rows) {
    const id = String(row.id);
    const key = nameKey(String(row.name));
    const entry = normalizedNames.get(key) ?? new Set<string>();
    entry.add(id);
    normalizedNames.set(key, entry);
    info.set(id, { name: String(row.name), publisher: String(row.publisher) });
  }
  return { ids, byFamily, byCommand, byName: (key) => [...(normalizedNames.get(key) ?? [])], describe: (id) => info.get(id) ?? null, familiesOf };
}

// ---------------------------------------------------------------------------
// scan (real machine)
// ---------------------------------------------------------------------------

export interface ScanItem {
  file: string;
  /** The item's type (`classifyItem`), null when nothing it opens is known. */
  type: ItemType | null;
  /** The item's evidence, with its program's PE version strings. */
  evidence: WindowsItemEvidence;
  identity: Pick<AppResolution, "id" | "source" | "rule" | "strength" | "conditions"> | null;
}

export interface ScanReport {
  scanned: number;
  /** Items that launch software or a site: type `program` or `web`. */
  launchable: number;
  resolved: number;
  /** Items per type (`none` when the type is unknown). */
  byType: Record<string, number>;
  byRule: Record<string, number>;
  byLauncher: Record<string, number>;
  urls: number;
  /** Executable names that more than one distinct program path uses. */
  sharedExecutables: { exe: string; paths: string[] }[];
  items: ScanItem[];
}

/** A folder to scan: a desktop shows each entry as one item (`items`); a
 *  Start Menu tree holds shortcuts at any depth (`shortcuts`). */
export interface ScanFolder {
  path: string;
  layout: "items" | "shortcuts";
}

const SHORTCUT_TREE_EXTENSIONS = new Set([".lnk", ".url", ".exe"]);
/** Hidden folder metadata Windows never shows as desktop items. */
const HIDDEN_ENTRIES = new Set(["desktop.ini", "thumbs.db"]);

/** The folders a Windows user launches programs from: the desktops, and
 *  with `startMenu` both Start Menu trees. */
export function defaultScanFolders(environment: WindowsEnvironment, options: { startMenu?: boolean } = {}): ScanFolder[] {
  const folders: ScanFolder[] = [];
  const add = (layout: ScanFolder["layout"], base: string | undefined, ...parts: string[]) => {
    if (base) folders.push({ path: join(base, ...parts), layout });
  };
  add("items", environment.USERPROFILE, "Desktop");
  add("items", environment.OneDrive, "Desktop");
  add("items", environment.PUBLIC, "Desktop");
  if (options.startMenu === true) {
    add("shortcuts", environment.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs");
    add("shortcuts", environment.ProgramData, "Microsoft", "Windows", "Start Menu", "Programs");
  }
  return folders;
}

interface ScanEntry {
  path: string;
  directory: boolean;
}

async function listEntries(folder: ScanFolder, path = folder.path, depth = 0): Promise<ScanEntry[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(path, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: ScanEntry[] = [];
  for (const entry of entries) {
    const child = join(path, entry.name);
    if (folder.layout === "items") {
      if (!HIDDEN_ENTRIES.has(entry.name.toLowerCase())) found.push({ path: child, directory: entry.isDirectory() });
    } else if (entry.isDirectory() && depth < 6) found.push(...(await listEntries(folder, child, depth + 1)));
    else if (entry.isFile() && SHORTCUT_TREE_EXTENSIONS.has(extname(entry.name).toLowerCase())) found.push({ path: child, directory: false });
  }
  return found;
}

/** Evidence of a file with its program's version strings (local programs only). */
async function scanEvidence(file: string, environment: WindowsEnvironment): Promise<WindowsItemEvidence> {
  const evidence = (await readItemEvidence(file, async (path) => new Uint8Array(await readFile(path)), environment)) ?? {};
  const handles: FileHandle[] = [];
  try {
    return await withProgramVersion(evidence, async (path): Promise<RandomAccessFile | null> => {
      if (path.startsWith("\\\\")) return null;
      const handle = await open(path, "r");
      handles.push(handle);
      const { size } = await handle.stat();
      return {
        size,
        read: async (offset, length) => {
          const buffer = new Uint8Array(length);
          const { bytesRead } = await handle.read(buffer, 0, length, offset);
          return buffer.subarray(0, bytesRead);
        }
      };
    });
  } finally {
    await Promise.all(handles.map((handle) => handle.close()));
  }
}

/** Whether a local path is a directory; null when it cannot be checked. */
async function isDirectory(path: string | undefined): Promise<boolean | null> {
  if (path === undefined || !/^[a-z]:\\/i.test(path)) return null;
  return stat(path).then(
    (info) => info.isDirectory(),
    () => null
  );
}

/** The type of one entry: what a shortcut opens, else the entry itself. */
async function scanItemType(entry: ScanEntry, evidence: WindowsItemEvidence, environment: WindowsEnvironment): Promise<ItemType | null> {
  if (entry.directory || !/\.(?:lnk|url)$/i.test(entry.path)) return itemTypeOfPath(entry.path, { environment, directory: entry.directory });
  return classifyItem(evidence, { environment, directory: await isDirectory(evidence.target) });
}

/** Resolves and classifies every item in the given folders. */
export async function scanFolders(
  folders: readonly ScanFolder[],
  environment: WindowsEnvironment,
  catalog: AppCatalog = createAppCatalog(APP_IDENTITY_DATASET)
): Promise<ScanReport> {
  const byPath = new Map<string, ScanEntry>();
  for (const entry of (await Promise.all(folders.map((folder) => listEntries(folder)))).flat()) byPath.set(entry.path, entry);
  const entries = [...byPath.values()].sort((left, right) => left.path.localeCompare(right.path));
  const items: ScanItem[] = [];
  for (const entry of entries) {
    const evidence = entry.directory ? {} : await scanEvidence(entry.path, environment);
    const resolution = catalog.resolve(evidence);
    items.push({
      file: entry.path,
      type: await scanItemType(entry, evidence, environment),
      evidence,
      identity: resolution
        ? { id: resolution.id, source: resolution.source, rule: resolution.rule, strength: resolution.strength, conditions: resolution.conditions }
        : null
    });
  }
  const count = (values: readonly (string | undefined)[]) => {
    const counts: Record<string, number> = {};
    for (const value of values) if (value !== undefined) counts[value] = (counts[value] ?? 0) + 1;
    return counts;
  };
  const pathsByExe = new Map<string, Set<string>>();
  for (const item of items) {
    const exe = item.evidence.exeNames?.[0];
    const path = item.evidence.paths?.[0];
    if (item.type !== "program" || exe === undefined || path === undefined) continue;
    const paths = pathsByExe.get(exe) ?? new Set<string>();
    paths.add(path.toLowerCase());
    pathsByExe.set(exe, paths);
  }
  return {
    scanned: items.length,
    launchable: items.filter((item) => item.type === "program" || item.type === "web").length,
    resolved: items.filter((item) => item.identity !== null).length,
    byType: count(items.map((item) => item.type ?? "none")),
    byRule: count(items.map((item) => item.identity?.rule)),
    byLauncher: count(items.map((item) => item.evidence.launcher)),
    urls: items.filter((item) => (item.evidence.urls?.length ?? 0) > 0).length,
    sharedExecutables: [...pathsByExe.entries()]
      .filter(([, paths]) => paths.size > 1)
      .map(([exe, paths]) => ({ exe, paths: [...paths].sort() }))
      .sort((left, right) => left.exe.localeCompare(right.exe)),
    items
  };
}

// ---------------------------------------------------------------------------

async function main(): Promise<number> {
  const args = parseArguments(process.argv.slice(2));
  if (args.command === "check") {
    const problems = validateDataset(APP_IDENTITY_DATASET, { today: today() });
    for (const problem of problems) console.error(`✗ ${problem}`);
    if (args.appfilter.length > 0) {
      const covered = new Set(args.appfilter.flatMap((file) => parseAppFilterItems(readFileSync(file, "utf8")).map((item) => item.packageName)));
      const packagesById = new Map<string, string[]>();
      for (const entry of APP_IDENTITY_DATASET.sources.android ?? []) packagesById.set(entry.id, [...(packagesById.get(entry.id) ?? []), entry.package]);
      const uncovered = [...packagesById].filter(([, packages]) => !packages.some((name) => covered.has(name)));
      console.log(`${packagesById.size - uncovered.length}/${packagesById.size} identities with Android ids are covered by the given appfilters.`);
      for (const [id, packages] of uncovered) console.log(`  uncovered: ${id} (${packages.join(", ")})`);
    }
    const counts = SOURCE_KINDS.map((kind) => `${kind} ${APP_IDENTITY_DATASET.sources[kind]?.length ?? 0}`).join(", ");
    console.log(problems.length === 0 ? `✓ ${APP_IDENTITY_DATASET.ids.length} identities and their sources pass (${counts}).` : `${problems.length} problem(s).`);
    return problems.length === 0 ? 0 : 1;
  }
  if (args.command === "candidates") {
    if (args.scoop.length === 0 || args.appfilter.length === 0) throw new Error("candidates needs --scoop <bucket-dir>... and --appfilter <file>...");
    const known = new Set((APP_IDENTITY_DATASET.sources["windows-exe"] ?? []).flatMap((entry) => (entry.exe !== undefined ? [entry.exe] : [])));
    const items = args.appfilter.flatMap((file) => parseAppFilterItems(readFileSync(file, "utf8")));
    const candidates = proposeCandidates(readScoopBuckets(args.scoop), items, known);
    writeReview(candidates, args.out, candidates.length, "candidate(s)");
    return 0;
  }
  if (args.command === "winget") {
    if (args.index === undefined) throw new Error("winget needs --index <index.db> (Public/index.db from the winget source.msix)");
    const reviews = await withWingetIndex(args.index, (index) => reviewWinget(APP_IDENTITY_DATASET, index));
    writeReview(reviews, args.out, reviews.length, "record review(s)");
    return 0;
  }
  if (args.command === "scan") {
    const folders = args.dir.length > 0 ? args.dir.map((path) => ({ path, layout: "items" as const })) : defaultScanFolders(process.env, { startMenu: args.startMenu });
    const report = await scanFolders(folders, process.env);
    const percent = report.launchable === 0 ? 0 : Math.round((report.resolved / report.launchable) * 100);
    console.log(
      `${report.resolved}/${report.launchable} launchable items resolved (${percent}%) in ${folders.length} folder(s); ${report.scanned - report.launchable} other item(s).`
    );
    console.log(`  by type: ${JSON.stringify(report.byType)}`);
    console.log(`  by rule: ${JSON.stringify(report.byRule)}; launchers: ${JSON.stringify(report.byLauncher)}; URLs: ${report.urls}`);
    console.log(`  executables shared by several programs: ${report.sharedExecutables.map((entry) => entry.exe).join(", ") || "none"}`);
    if (args.out) writeReview(report, args.out, report.items.length, "scanned item(s)");
    return 0;
  }
  if (args.command === "enrich") {
    const mode = args.positional[0];
    if (!args.out) throw new Error("enrich needs --out <file> (under tmp/)");
    const limit = args.limit === undefined ? Number.POSITIVE_INFINITY : Number(args.limit);
    const progress = (done: number, total: number, label: string) => {
      if (done % 10 === 0 || done === total) console.log(`  ${done}/${total} ${label}`);
    };
    let proposals: Proposal[];
    if (mode === "fill") {
      proposals = await proposeAppleFill({ ...APP_IDENTITY_DATASET, ids: APP_IDENTITY_DATASET.ids.slice(0, limit) }, { deepseek: deepSeekClient(), apple: appleClient() }, progress);
    } else if (mode === "msix") {
      if (args.index === undefined) throw new Error("enrich msix needs --index <index.db>");
      proposals = await withWingetIndex(args.index, (index) => proposeMsixFill(APP_IDENTITY_DATASET, wingetLookup(index)));
    } else if (mode === "new") {
      if (args.scan === undefined && args.scoop.length === 0) throw new Error("enrich new needs --scan <scan.json> and/or --scoop <bucket-dir>...");
      const catalog = createAppCatalog(APP_IDENTITY_DATASET);
      const scanned = args.scan === undefined ? [] : programSightings((JSON.parse(readFileSync(args.scan, "utf8")) as ScanReport).items, catalog);
      const listed = scoopSightings(readScoopApps(args.scoop), catalog);
      const claimed = new Set(scanned.flatMap((sighting) => sighting.exes));
      const sightings = [...scanned, ...listed.filter((sighting) => !sighting.exes.some((exe) => claimed.has(exe)))].slice(0, limit);
      console.log(`  ${sightings.length} program(s) to propose (${scanned.length} scanned, ${listed.length} from Scoop)`);
      const deepseek = deepSeekClient();
      const options = { ...(args.apple ? { apple: appleClient() } : {}), concurrency: args.concurrency === undefined ? 6 : Number(args.concurrency) };
      const run = (winget: WingetLookup) => proposeNewRecords(sightings, { deepseek, winget, catalog }, options, progress);
      proposals =
        args.index === undefined
          ? await run({ candidates: () => [], families: () => [] })
          : await withWingetIndex(args.index, (index) => run(wingetLookup(index)));
    } else if (mode === "steam") {
      const catalog = createAppCatalog(APP_IDENTITY_DATASET);
      const steam = steamClient();
      const scanned = args.scan === undefined ? [] : steamSightings((JSON.parse(readFileSync(args.scan, "utf8")) as ScanReport).items, catalog);
      const appIds = [...new Set([...scanned, ...args.appid, ...(args.top ? await steam.mostPlayed() : [])])].slice(0, limit);
      if (appIds.length === 0) throw new Error("enrich steam needs --scan <scan.json>, --top, and/or --appid <id>...");
      console.log(`  ${appIds.length} Steam app(s) to look up`);
      const options = { concurrency: args.concurrency === undefined ? 6 : Number(args.concurrency) };
      proposals = await proposeSteam(appIds, { deepseek: deepSeekClient(), steam, catalog }, options, progress);
    } else {
      throw new Error('enrich needs a mode: "new", "msix", "fill", or "steam"');
    }
    const passing = proposals.filter((proposal) => proposal.failed.length === 0 && proposal.confidence === "high").length;
    writeReview(proposals, args.out, proposals.length, `proposal(s), ${passing} passing,`);
    return 0;
  }
  if (args.command === "accept") {
    if (args.positional.length === 0) throw new Error("accept needs <proposals.json>...");
    const proposals = args.positional.flatMap((file) => JSON.parse(readFileSync(file, "utf8")) as Proposal[]);
    const result = acceptProposals(APP_IDENTITY_DATASET, proposals, today());
    const problems = validateDataset(result.dataset, { today: today() });
    if (problems.length > 0) {
      for (const problem of problems) console.error(`✗ ${problem}`);
      console.error("Nothing written: the merged dataset would not validate.");
      return 1;
    }
    writeDataset(result.dataset);
    const counts = SOURCE_KINDS.map((kind) => `${kind} ${result.dataset.sources[kind]?.length ?? 0}`).join(", ");
    console.log(`accepted ${result.accepted.length}, kept out ${result.rejected.length}; ${result.dataset.ids.length} identities (${counts}) written to ${DATA_DIRECTORY}`);
    return 0;
  }
  console.error(
    "Usage: node tools/app-identity.ts check [--appfilter <file>...] | candidates --scoop <dir>... --appfilter <file>... [--out <file>] | winget --index <index.db> [--out <file>] | scan [--dir <folder>...] [--start-menu] [--out <file>] | enrich fill|new|steam [--scan <scan.json>] [--top] [--appid <id>...] [--index <index.db>] [--limit <n>] --out <file> | accept <proposals.json>..."
  );
  return 2;
}

if (import.meta.main) process.exitCode = await main();
