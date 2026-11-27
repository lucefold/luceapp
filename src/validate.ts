import { appIdKey, isAppId } from "./id.ts";
import { conditionKey, exeNameKey, identifierKey, isSteamAppId, PACKAGE_FAMILY_NAME_PATTERN, packageFamilyOfAumid, PROGRAM_FILE_PATTERN } from "./keys.ts";
import { compilePathPattern, pathPatternProblems } from "./path-pattern.ts";
import { compileUrlPattern, urlPatternProblems } from "./url-pattern.ts";
import { MAPPING_SOURCES, mappedValue, type AppIdentityDataset, type Provenance, type WindowsExeEntry } from "./model.ts";

/**
 * Executable names that never identify one product on their own: shared
 * updaters and installers, generic names many vendors use, and runtime
 * hosts. A `windows-exe` entry may use one only with a condition (company,
 * product, or args) or as the program of a path pattern.
 */
export const GENERIC_EXECUTABLES: ReadonlySet<string> = new Set([
  "update.exe",
  "launcher.exe",
  "setup.exe",
  "install.exe",
  "installer.exe",
  "uninstall.exe",
  "uninst.exe",
  "unins000.exe",
  "app.exe",
  "start.exe",
  "run.exe",
  "main.exe",
  "client.exe",
  "helper.exe",
  "electron.exe",
  "java.exe",
  "javaw.exe",
  "python.exe",
  "pythonw.exe",
  "node.exe",
  "cmd.exe",
  "rundll32.exe",
  "game.exe",
  "server.exe",
  "service.exe",
  "console.exe",
  "nw.exe",
  "exe.exe",
  "auth.exe",
  "chrome_proxy.exe",
  "msedge_proxy.exe"
]);

/**
 * AppUserModelIDs that never identify one product: framework defaults that
 * unconfigured Electron builds declare.
 */
export const GENERIC_AUMIDS: ReadonlySet<string> = new Set(["com.electron.app", "electron.app.electron"]);

const ORIGIN_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ANDROID_PACKAGE = /^[A-Za-z][\w]*(?:\.[A-Za-z0-9_][\w]*)+$/;
const IOS_APP_ID = /^\d{6,12}$/;
const BUNDLE_ID = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const WINGET_ID = /^[^.\s]+(?:\.[^.\s]+)+$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface ValidateOptions {
  /** Review dates after this ISO date are rejected. */
  today: string;
}

/** What a `windows-exe` entry matches on plus the conditions it names, as a
 *  comparable key (an absent condition differs from an empty `args`). */
function exeConditionKey(entry: WindowsExeEntry): string {
  const condition = (value: string | undefined) => (value === undefined ? null : conditionKey(value));
  return JSON.stringify([
    entry.path !== undefined ? `path:${compilePathPattern(entry.path).key}` : `exe:${entry.exe ?? ""}`,
    condition(entry.company),
    condition(entry.product),
    condition(entry.args)
  ]);
}

/** Whether a `windows-exe` entry names a company, product, or args condition. */
export function hasExeCondition(entry: WindowsExeEntry): boolean {
  return entry.company !== undefined || entry.product !== undefined || entry.args !== undefined;
}

/**
 * Checks a dataset's invariants and returns one message per problem (empty
 * when the dataset is valid): the registry (id grammar, unique ids and
 * aliases, resolvable variants), every entry's provenance and reference to a
 * registered id, and each source's own rules.
 */
export function validateDataset(dataset: AppIdentityDataset, options: ValidateOptions): string[] {
  const problems: string[] = [];
  const checkProvenance = (where: string, entry: Provenance) => {
    if (!ORIGIN_SLUG.test(entry.origin)) problems.push(`${where}: origin "${entry.origin}" must be a lowercase slug`);
    if (!ISO_DATE.test(entry.reviewed) || Number.isNaN(Date.parse(entry.reviewed))) problems.push(`${where}: reviewed must be YYYY-MM-DD`);
    else if (entry.reviewed > options.today) problems.push(`${where}: reviewed date ${entry.reviewed} is in the future`);
  };

  // Registry
  const idOwner = new Map<string, string>();
  for (const identity of dataset.ids) {
    for (const id of [identity.id, ...(identity.aliases ?? [])]) {
      if (!isAppId(id)) problems.push(`"${identity.id}": "${id}" is not an app id`);
      const owner = idOwner.get(appIdKey(id));
      if (owner !== undefined) problems.push(`"${identity.id}": id "${id}" is already used by "${owner}"`);
      idOwner.set(appIdKey(id), identity.id);
    }
  }
  const canonical = new Set(dataset.ids.map((identity) => appIdKey(identity.id)));
  for (const identity of dataset.ids) {
    const where = `"${identity.id}"`;
    if (identity.name.trim().length === 0) problems.push(`${where}: empty name`);
    checkProvenance(where, identity);
    if (identity.variantOf !== undefined) {
      const product = idOwner.get(appIdKey(identity.variantOf));
      if (product === undefined) problems.push(`${where}: variantOf "${identity.variantOf}" is not registered`);
      else if (product === identity.id) problems.push(`${where}: an identity cannot be a variant of itself`);
      else if (dataset.ids.find((candidate) => candidate.id === product)?.variantOf !== undefined) {
        problems.push(`${where}: variantOf "${identity.variantOf}" is itself a variant`);
      }
    }
  }
  const reference = (where: string, id: string) => {
    if (!canonical.has(appIdKey(id))) problems.push(`${where}: "${id}" is not a registered id${idOwner.has(appIdKey(id)) ? " (it is an alias)" : ""}`);
  };

  // windows-exe
  const exeEntries = dataset.sources["windows-exe"] ?? [];
  const byProgram = new Map<string, WindowsExeEntry[]>();
  for (const entry of exeEntries) {
    const where = `windows-exe "${entry.exe ?? entry.path ?? ""}" → "${entry.id}"`;
    reference(where, entry.id);
    checkProvenance(where, entry);
    if ((entry.exe === undefined) === (entry.path === undefined)) problems.push(`${where}: needs exactly one of exe and path`);
    if (entry.exe !== undefined) {
      if (entry.exe !== exeNameKey(entry.exe) || !PROGRAM_FILE_PATTERN.test(entry.exe)) problems.push(`${where}: exe must be a lowercase program file name (.exe, .msc, .cpl)`);
      if (GENERIC_EXECUTABLES.has(entry.exe) && !hasExeCondition(entry)) problems.push(`${where}: generic executable needs a company, product, or args condition, or a path`);
    }
    for (const [label, value] of [["company", entry.company], ["product", entry.product], ["args", entry.args]] as const) {
      if (value !== undefined && !(label === "args" && value === "") && value.trim().length < 2) problems.push(`${where}: ${label} condition is too short`);
    }
    if (entry.path !== undefined) {
      const pathProblems = pathPatternProblems(entry.path);
      for (const problem of pathProblems) problems.push(`${where}: ${problem}`);
      if (pathProblems.length > 0) continue;
    }
    const program = entry.path !== undefined ? (compilePathPattern(entry.path).exe ?? "*") : (entry.exe ?? "");
    byProgram.set(program, [...(byProgram.get(program) ?? []), entry]);
  }
  for (const [program, entries] of byProgram) {
    const seen = new Map<string, string>();
    for (const entry of entries) {
      const key = exeConditionKey(entry);
      const owner = seen.get(key);
      const where = `windows-exe "${entry.path ?? program}" → "${entry.id}"`;
      if (owner === undefined) seen.set(key, entry.id);
      else if (owner === entry.id) problems.push(`${where}: duplicate entry`);
      else problems.push(`${where}: the same conditions already identify "${owner}"`);
    }
  }

  // windows-app
  const appOwner = new Map<string, string>();
  for (const entry of dataset.sources["windows-app"] ?? []) {
    const value = entry.aumid ?? entry.msix ?? "";
    const where = `windows-app "${value}" → "${entry.id}"`;
    reference(where, entry.id);
    checkProvenance(where, entry);
    if ((entry.aumid === undefined) === (entry.msix === undefined)) problems.push(`${where}: needs exactly one of aumid and msix`);
    if (entry.aumid !== undefined) {
      if (entry.aumid.trim().length === 0 || /[\\/:;\s]/.test(entry.aumid)) problems.push(`${where}: aumid must be an id without paths, separators, or spaces`);
      if (packageFamilyOfAumid(entry.aumid) !== null) problems.push(`${where}: a packaged aumid belongs in msix as its package family name`);
      if (GENERIC_AUMIDS.has(identifierKey(entry.aumid))) problems.push(`${where}: generic aumid is ambiguous`);
    }
    if (entry.msix !== undefined && !PACKAGE_FAMILY_NAME_PATTERN.test(entry.msix)) problems.push(`${where}: invalid package family name`);
    const key = `${entry.aumid !== undefined ? "aumid" : "msix"}:${identifierKey(value)}`;
    const owner = appOwner.get(key);
    if (owner === entry.id) problems.push(`${where}: duplicate entry`);
    else if (owner !== undefined) problems.push(`${where}: already identifies "${owner}"`);
    else appOwner.set(key, entry.id);
  }

  // steam
  const steamOwner = new Map<string, string>();
  for (const entry of dataset.sources.steam ?? []) {
    const where = `steam "${entry.appId}" → "${entry.id}"`;
    reference(where, entry.id);
    checkProvenance(where, entry);
    if (!isSteamAppId(entry.appId)) problems.push(`${where}: invalid Steam app id`);
    const owner = steamOwner.get(entry.appId);
    if (owner === entry.id) problems.push(`${where}: duplicate entry`);
    else if (owner !== undefined) problems.push(`${where}: already identifies "${owner}"`);
    else steamOwner.set(entry.appId, entry.id);
  }

  // url
  const urlOwner = new Map<string, string>();
  for (const entry of dataset.sources.url ?? []) {
    const where = `url "${entry.url}" → "${entry.id}"`;
    reference(where, entry.id);
    checkProvenance(where, entry);
    const urlProblems = urlPatternProblems(entry.url);
    for (const problem of urlProblems) problems.push(`${where}: ${problem}`);
    if (urlProblems.length > 0) continue;
    const key = compileUrlPattern(entry.url).key;
    const owner = urlOwner.get(key);
    if (owner === entry.id) problems.push(`${where}: duplicate entry`);
    else if (owner !== undefined) problems.push(`${where}: already identifies "${owner}"`);
    else urlOwner.set(key, entry.id);
  }

  // Mapping sources
  const patterns: Record<(typeof MAPPING_SOURCES)[number], RegExp> = { android: ANDROID_PACKAGE, ios: IOS_APP_ID, macos: BUNDLE_ID, winget: WINGET_ID };
  for (const kind of MAPPING_SOURCES) {
    const seen = new Set<string>();
    for (const entry of dataset.sources[kind] ?? []) {
      const value = mappedValue(kind, entry);
      const where = `${kind} "${value}" → "${entry.id}"`;
      reference(where, entry.id);
      checkProvenance(where, entry);
      if (!patterns[kind].test(value)) problems.push(`${where}: invalid ${kind} id`);
      if (entry.relation !== undefined && entry.relation !== "same-product" && entry.relation !== "counterpart") {
        problems.push(`${where}: relation must be "same-product" or "counterpart"`);
      }
      const key = `${appIdKey(entry.id)}|${identifierKey(value)}`;
      if (seen.has(key)) problems.push(`${where}: duplicate entry`);
      seen.add(key);
    }
  }
  return problems;
}
