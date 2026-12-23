import { appIdKey, isAppId } from "./id.ts";
import { usesBuiltinProvider } from "./providers.ts";
import { conditionKey, exeNameKey, identifierKey, isSteamAppId, PACKAGE_FAMILY_NAME_PATTERN, packageFamilyOfAumid, PROGRAM_FILE_PATTERN } from "./keys.ts";
import { compilePathPattern, pathPatternProblems } from "./path-pattern.ts";
import { compileUrlPattern, urlPatternProblems } from "./url-pattern.ts";
import { MAPPING_SOURCES, mappedValue, type AppIdentity, type AppIdentityDataset, type Provenance, type WindowsExeEntry } from "./model.ts";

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
  "msedge_proxy.exe",
  "shell.exe",
  "configure.exe",
  "config.exe",
  "settings.exe",
  "start_windows.exe",
  "mc.exe",
  "gg.exe",
  "pd.exe",
  "wp.exe",
  "hm.exe"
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

/** True for a real calendar date written YYYY-MM-DD (`2026-02-30` is not). */
function isCalendarDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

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
    if (!isCalendarDate(entry.reviewed)) problems.push(`${where}: reviewed must be a YYYY-MM-DD date`);
    else if (entry.reviewed > options.today) problems.push(`${where}: reviewed date ${entry.reviewed} is in the future`);
  };
  /** Claims `key` for `id` in `owners`: a second claim is a duplicate (same
   *  id) or a conflict (another id). */
  const claim = (owners: Map<string, string>, key: string, id: string, where: string, conflict = "already identifies") => {
    const owner = owners.get(key);
    if (owner === undefined) owners.set(key, id);
    else if (owner === id) problems.push(`${where}: duplicate entry`);
    else problems.push(`${where}: ${conflict} "${owner}"`);
  };

  // Registry
  const idOwner = new Map<string, string>();
  for (const identity of dataset.ids) {
    for (const id of [identity.id, ...(identity.aliases ?? [])]) {
      if (!isAppId(id)) problems.push(`"${identity.id}": "${id}" is not an app id`);
      else if (usesBuiltinProvider(id)) problems.push(`"${identity.id}": "${id}" uses a reserved built-in provider`);
      const owner = idOwner.get(appIdKey(id));
      if (owner !== undefined) problems.push(`"${identity.id}": id "${id}" is already used by "${owner}"`);
      else idOwner.set(appIdKey(id), identity.id);
    }
  }
  const canonical = new Map<string, AppIdentity>();
  for (const identity of dataset.ids) if (!canonical.has(appIdKey(identity.id))) canonical.set(appIdKey(identity.id), identity);
  for (const identity of dataset.ids) {
    const where = `"${identity.id}"`;
    if (identity.name.trim().length === 0) problems.push(`${where}: empty name`);
    checkProvenance(where, identity);
    if (identity.variantOf !== undefined) {
      const product = canonical.get(appIdKey(identity.variantOf));
      const aliasOf = idOwner.get(appIdKey(identity.variantOf));
      if (product === undefined) problems.push(`${where}: variantOf "${identity.variantOf}" is ${aliasOf === undefined ? "not registered" : `an alias of "${aliasOf}"`}`);
      else if (product === identity) problems.push(`${where}: an identity cannot be a variant of itself`);
      else if (product.variantOf !== undefined) problems.push(`${where}: variantOf "${identity.variantOf}" is itself a variant`);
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
    const owners = new Map<string, string>();
    for (const entry of entries) claim(owners, exeConditionKey(entry), entry.id, `windows-exe "${entry.path ?? program}" → "${entry.id}"`, "the same conditions already identify");
  }

  // windows-app
  const appOwner = new Map<string, string>();
  const apps = dataset.sources["windows-app"] ?? [];
  const familyProducts = new Map<string, Set<string>>();
  for (const { aumid, id } of apps) {
    const family = aumid && packageFamilyOfAumid(identifierKey(aumid));
    if (!family) continue;
    const products = familyProducts.get(family) ?? new Set<string>();
    products.add(appIdKey(id));
    familyProducts.set(family, products);
  }
  for (const entry of apps) {
    const value = entry.aumid ?? entry.msix ?? "";
    const where = `windows-app "${value}" → "${entry.id}"`;
    reference(where, entry.id);
    checkProvenance(where, entry);
    if ((entry.aumid === undefined) === (entry.msix === undefined)) problems.push(`${where}: needs exactly one of aumid and msix`);
    if (entry.aumid !== undefined) {
      if (entry.aumid.trim().length === 0 || /[\\/:;\s]/.test(entry.aumid)) problems.push(`${where}: aumid must be an id without paths, separators, or spaces`);
      const family = packageFamilyOfAumid(identifierKey(entry.aumid));
      if (family && familyProducts.get(family)?.size === 1) problems.push(`${where}: a packaged aumid belongs in msix as its package family name`);
      if (GENERIC_AUMIDS.has(identifierKey(entry.aumid))) problems.push(`${where}: generic aumid is ambiguous`);
    }
    if (entry.msix !== undefined) {
      if (!PACKAGE_FAMILY_NAME_PATTERN.test(entry.msix)) problems.push(`${where}: invalid package family name`);
      if (familyProducts.has(identifierKey(entry.msix))) problems.push(`${where}: a shared package needs exact aumids for its separate products`);
    }
    claim(appOwner, `${entry.aumid !== undefined ? "aumid" : "msix"}:${identifierKey(value)}`, entry.id, where);
  }

  // steam
  const steamOwner = new Map<string, string>();
  for (const entry of dataset.sources.steam ?? []) {
    const where = `steam "${entry.appId}" → "${entry.id}"`;
    reference(where, entry.id);
    checkProvenance(where, entry);
    if (!isSteamAppId(entry.appId)) problems.push(`${where}: invalid Steam app id`);
    claim(steamOwner, entry.appId, entry.id, where);
  }

  // url
  const urlOwner = new Map<string, string>();
  for (const entry of dataset.sources.url ?? []) {
    const where = `url "${entry.url}" → "${entry.id}"`;
    reference(where, entry.id);
    checkProvenance(where, entry);
    const urlProblems = urlPatternProblems(entry.url);
    for (const problem of urlProblems) problems.push(`${where}: ${problem}`);
    if (urlProblems.length === 0) claim(urlOwner, compileUrlPattern(entry.url).key, entry.id, where);
  }

  // Mapping sources
  const patterns: Record<(typeof MAPPING_SOURCES)[number], RegExp> = { android: ANDROID_PACKAGE, ios: IOS_APP_ID, macos: BUNDLE_ID, winget: WINGET_ID };
  for (const kind of MAPPING_SOURCES) {
    const seen = new Map<string, string>();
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
      claim(seen, key, entry.id, where);
    }
  }
  return problems;
}
