import { appIdKey, type AppId } from "./id.ts";
import { conditionKey, exeNameKey, identifierKey, packageFamilyOfAumid, pathKey, PROGRAM_FILE_PATTERN, steamAppIdOfUrl } from "./keys.ts";
import { BUILTIN_IDS, builtinIdentity, fileIdOfExtension, fileIdOfName, providerDefault, usesBuiltinProvider } from "./providers.ts";
import { compilePathKeyPattern } from "./path-pattern.ts";
import { compileUrlPattern, isWebScheme, normalizeUrl, type UrlPattern } from "./url-pattern.ts";
import {
  mappedValue,
  type AppIdentity,
  type AppIdentityDataset,
  type MappingSource,
  type RecognitionSource,
  type SourceEntries,
  type WindowsExeEntry
} from "./model.ts";

/**
 * Layer 1 — what the item itself is and declares, read from the item as the
 * user sees it (a shortcut's property store and arguments, an internet
 * shortcut's URL, an AppsFolder entry, a media session).
 */
export interface ItemFacts {
  /** A known file's name or path, or just its extension when only that is available. */
  readonly fileName?: string;
  readonly extension?: string;
  /** AppUserModelIDs the item declares (shortcut property store, an
   *  AppsFolder target, a media session). */
  readonly aumids?: readonly string[];
  /** Non-file URLs the item opens (`steam://rungameid/570`, `https://…`). */
  readonly urls?: readonly string[];
  /** The arguments the item launches its program with (a shortcut's);
   *  absent when it passes none. */
  readonly arguments?: string;
}

/**
 * Layer 2 — the program the item launches: the shortcut's target after
 * launcher unwrapping, or the program file itself.
 */
export interface ProgramFacts {
  /** Full program paths, expanded and `%Folder%` placeholder forms. */
  readonly paths?: readonly string[];
  /** Candidate program file names, most specific first. */
  readonly exeNames?: readonly string[];
  /** Version strings of the program (`readPeVersionInfo`). */
  readonly version?: {
    readonly companyName?: string;
    readonly productName?: string;
    readonly originalFilename?: string;
  };
}

/**
 * Evidence about exactly ONE item, as the user sees it — a desktop shortcut,
 * an internet shortcut, a program file, a Start Menu entry, a media session
 * — never about a resolved target on its own. Its program is read only as
 * the second layer of that item's evidence: a shortcut to `pythonw.exe`
 * that runs Spyder is Spyder, not Python. Evidence of two items is never
 * merged; each resolves on its own. The collectors in
 * `luceapp/windows` produce it from shortcuts, internet
 * shortcuts, program paths, and PE version resources.
 */
export interface AppEvidence extends ItemFacts, ProgramFacts {}

/** How a resolution matched. */
export type AppMatchRule = "aumid" | "msix" | "steam" | "url" | "path" | "exe" | "original-filename" | "builtin";

/** Conditions of a `windows-exe` entry that held (`path`: its path pattern). */
export type ExeCondition = "path" | "company" | "product" | "args";

export type AppMatchStrength = "strong" | "medium" | "weak";

export interface AppResolution {
  readonly id: AppId;
  readonly identity: AppIdentity;
  readonly source: RecognitionSource | "builtin";
  readonly rule: AppMatchRule;
  readonly strength: AppMatchStrength;
  /** The normalized evidence key that matched: the AUMID, package family,
   *  Steam app id, program path, or file name — for a `url` match the
   *  matching pattern's key, for a built-in match its canonical ID. */
  readonly key: string;
  /** The `windows-exe` conditions that held; their number is the strength
   *  (none weak, one medium, two or more strong). A path pattern is the
   *  `path` condition unless it covers a whole install folder (its program
   *  segment is only a wildcard, `*.exe`). */
  readonly conditions: readonly ExeCondition[];
}

export interface MappedOptions {
  /** Include `counterpart` entries (another vendor's equivalent). */
  counterparts?: boolean;
}

export interface AppCatalog {
  readonly identities: readonly AppIdentity[];
  /** The identity with this id or alias (case-insensitive). */
  get(id: string): AppIdentity | undefined;
  /** The product of a variant, the identity itself otherwise. */
  productOf(id: string): AppIdentity | undefined;
  /** The identity first, then its base product or built-in provider default. */
  lineage(id: string): readonly AppIdentity[];
  /** What a mapping source maps the product to, primary first: the
   *  identity's own entries, else its product's. Counterparts are left out
   *  unless asked for. */
  mapped(kind: MappingSource, id: string, options?: MappedOptions): readonly string[];
  /** Identities a mapping source maps to this value; identities it lists
   *  only as a counterpart are left out unless asked for. */
  byMapped(kind: MappingSource, value: string, options?: MappedOptions): readonly AppIdentity[];
  /** The strongest product match, otherwise the supplied file's built-in identity. */
  resolve(evidence: AppEvidence): AppResolution | null;
}

export function builtinResolution(id: AppId): AppResolution {
  const identity = builtinIdentity(id);
  if (!identity) throw new Error(`Unknown built-in ID "${id}"`);
  return { id: identity.id, identity, source: "builtin", rule: "builtin", strength: "weak", key: identity.id, conditions: [] };
}

function strengthOf(conditions: number): AppMatchStrength {
  return conditions >= 2 ? "strong" : conditions === 1 ? "medium" : "weak";
}

/** Builds lookups over a dataset (validate it first; on duplicates the first entry wins). */
export function createAppCatalog(dataset: AppIdentityDataset): AppCatalog {
  const byId = new Map<string, AppIdentity>();
  for (const identity of dataset.ids) {
    for (const id of [identity.id, ...(identity.aliases ?? [])]) {
      if (usesBuiltinProvider(id)) throw new Error(`"${id}" uses a reserved built-in provider`);
      if (!byId.has(appIdKey(id))) byId.set(appIdKey(id), identity);
    }
  }
  const get = (id: string) => byId.get(appIdKey(id)) ?? builtinIdentity(id);
  const productOf = (id: string) => {
    const identity = get(id);
    return identity?.variantOf !== undefined ? (get(identity.variantOf) ?? identity) : identity;
  };

  const aumids = new Map<string, AppId>();
  const families = new Map<string, AppId>();
  for (const entry of dataset.sources["windows-app"] ?? []) {
    if (entry.aumid !== undefined && !aumids.has(identifierKey(entry.aumid))) aumids.set(identifierKey(entry.aumid), entry.id);
    if (entry.msix !== undefined && !families.has(identifierKey(entry.msix))) families.set(identifierKey(entry.msix), entry.id);
  }
  const steamApps = new Map<string, AppId>();
  for (const entry of dataset.sources.steam ?? []) if (!steamApps.has(entry.appId)) steamApps.set(entry.appId, entry.id);
  const urlsByHost = new Map<string, { id: AppId; pattern: UrlPattern }[]>();
  const urlsBySubdomain: { id: AppId; pattern: UrlPattern }[] = [];
  for (const entry of dataset.sources.url ?? []) {
    const pattern = compileUrlPattern(entry.url);
    if (pattern.anySubdomain) urlsBySubdomain.push({ id: entry.id, pattern });
    else urlsByHost.set(`${pattern.scheme}://${pattern.host}`, [...(urlsByHost.get(`${pattern.scheme}://${pattern.host}`) ?? []), { id: entry.id, pattern }]);
  }
  type PathRule = { entry: WindowsExeEntry; pattern: ReturnType<typeof compilePathKeyPattern> };
  const exes = new Map<string, WindowsExeEntry[]>();
  const pathsByProgram = new Map<string, PathRule[]>();
  /** Patterns whose program segment has a wildcard, which no file name indexes. */
  const wildcardPaths: PathRule[] = [];
  for (const entry of dataset.sources["windows-exe"] ?? []) {
    if (entry.path !== undefined) {
      const pattern = compilePathKeyPattern(entry.path);
      if (pattern.exe === null) wildcardPaths.push({ entry, pattern });
      else pathsByProgram.set(pattern.exe, [...(pathsByProgram.get(pattern.exe) ?? []), { entry, pattern }]);
    } else if (entry.exe !== undefined) {
      const name = exeNameKey(entry.exe);
      exes.set(name, [...(exes.get(name) ?? []), entry]);
    }
  }

  type MappingEntry = SourceEntries[MappingSource];
  type MappingIndex = { byId: Map<string, MappingEntry[]>; byValue: Map<string, MappingEntry[]> };
  const mappings = new Map<MappingSource, MappingIndex>();
  const mappingIndex = (kind: MappingSource): MappingIndex => {
    let index = mappings.get(kind);
    if (!index) {
      index = { byId: new Map(), byValue: new Map() };
      for (const entry of dataset.sources[kind] ?? []) {
        const idKey = appIdKey(entry.id);
        index.byId.set(idKey, [...(index.byId.get(idKey) ?? []), entry]);
        const valueKey = identifierKey(mappedValue(kind, entry));
        index.byValue.set(valueKey, [...(index.byValue.get(valueKey) ?? []), entry]);
      }
      mappings.set(kind, index);
    }
    return index;
  };
  const included = (options: MappedOptions) => (entry: MappingEntry) => options.counterparts === true || entry.relation !== "counterpart";

  const resolution = (id: AppId, source: RecognitionSource, rule: AppMatchRule, strength: AppMatchStrength, key: string, conditions: ExeCondition[] = []): AppResolution | null => {
    const identity = get(id);
    return identity ? { id: identity.id, identity, source, rule, strength, key, conditions } : null;
  };

  const resolveApp = (values: readonly string[]): AppResolution | null => {
    let fallback: { id: AppId; family: string } | undefined;
    for (const value of values) {
      const key = identifierKey(value);
      if (!key) continue;
      const id = aumids.get(key);
      if (id) return resolution(id, "windows-app", "aumid", "strong", key);
      if (fallback) continue;
      const family = packageFamilyOfAumid(key);
      if (family === null) continue;
      const packaged = families.get(family);
      if (packaged) fallback = { id: packaged, family };
    }
    return fallback ? resolution(fallback.id, "windows-app", "msix", "strong", fallback.family) : null;
  };

  const resolveSteam = (evidence: AppEvidence): AppResolution | null => {
    for (const url of evidence.urls ?? []) {
      const appId = steamAppIdOfUrl(url);
      if (appId === null) continue;
      const id = steamApps.get(appId);
      if (id) return resolution(id, "steam", "steam", "strong", appId);
    }
    return null;
  };

  /** The most specific URL pattern any of the URLs matches: strong for a
   *  launcher URI, medium for a web address (a site, not an installed program). */
  const resolveUrl = (evidence: AppEvidence): AppResolution | null => {
    let best: { id: AppId; pattern: UrlPattern } | null = null;
    for (const url of evidence.urls ?? []) {
      const parts = normalizeUrl(url);
      if (!parts) continue;
      for (const candidate of [...(urlsByHost.get(`${parts.scheme}://${parts.host}`) ?? []), ...urlsBySubdomain]) {
        if (candidate.pattern.matches(parts) && (!best || candidate.pattern.specificity > best.pattern.specificity)) best = candidate;
      }
    }
    if (!best) return null;
    return resolution(best.id, "url", "url", isWebScheme(best.pattern.scheme) ? "medium" : "strong", best.pattern.key);
  };

  const resolveExe = (evidence: AppEvidence): AppResolution | null => {
    let company: string | undefined;
    let product: string | undefined;
    let args: string | undefined;
    /** The version and argument conditions of an entry that hold, or null when one fails. */
    const conditionsOf = (entry: WindowsExeEntry, namedPath = false): ExeCondition[] | null => {
      const conditions: ExeCondition[] = namedPath ? ["path"] : [];
      if (entry.company !== undefined) {
        company ??= conditionKey(evidence.version?.companyName ?? "");
        if (!company.includes(conditionKey(entry.company))) return null;
        conditions.push("company");
      }
      if (entry.product !== undefined) {
        product ??= conditionKey(evidence.version?.productName ?? "");
        if (!product.includes(conditionKey(entry.product))) return null;
        conditions.push("product");
      }
      if (entry.args !== undefined) {
        args ??= conditionKey(evidence.arguments ?? "");
        if (entry.args === "" ? args.length > 0 : !args.includes(conditionKey(entry.args))) return null;
        conditions.push("args");
      }
      return conditions;
    };
    type Candidate = { entry: WindowsExeEntry; conditions: ExeCondition[]; key: string; rule: AppMatchRule; tie: number };
    /** More matched conditions win; on a tie a path pattern naming the
     *  program (tie 2) beats a file name (1), which beats a whole-folder path
     *  (0). The first candidate keeps a full tie. */
    const outranks = (next: Candidate, best: Candidate | null) =>
      !best || next.conditions.length > best.conditions.length || (next.conditions.length === best.conditions.length && next.tie > best.tie);

    const matchPaths = (path: string, rules: PathRule[], best: Candidate | null): Candidate | null => {
      for (const { entry, pattern } of rules) {
        if (!pattern.matchesKey(path)) continue;
        const conditions = conditionsOf(entry, !pattern.wholeFolder);
        if (conditions === null) continue;
        const candidate: Candidate = { entry, conditions, key: path, rule: "path", tie: pattern.wholeFolder ? 0 : 2 };
        if (outranks(candidate, best)) best = candidate;
      }
      return best;
    };
    let byPath: Candidate | null = null;
    for (const value of evidence.paths ?? []) {
      const path = pathKey(value);
      const exact = pathsByProgram.get(path.slice(path.lastIndexOf("\\") + 1));
      if (exact) byPath = matchPaths(path, exact, byPath);
      byPath = matchPaths(path, wildcardPaths, byPath);
    }

    const byName = (value: string, rule: AppMatchRule): Candidate | null => {
      const name = exeNameKey(value);
      const entries = name && exes.get(name);
      if (!entries) return null;
      let best: Candidate | null = null;
      for (const entry of entries) {
        const conditions = conditionsOf(entry);
        if (conditions === null) continue;
        const candidate: Candidate = { entry, conditions, key: name, rule, tie: 1 };
        if (outranks(candidate, best)) best = candidate;
      }
      return best;
    };
    // The first file name with a matching entry decides (a Squirrel shortcut names the started program before Update.exe).
    let byExe: Candidate | null = null;
    for (const name of evidence.exeNames ?? []) {
      byExe = byName(name, "exe");
      if (byExe) break;
    }
    if (!byExe && evidence.version?.originalFilename) byExe = byName(evidence.version.originalFilename, "original-filename");

    const chosen = byPath && outranks(byPath, byExe) ? byPath : byExe;
    return chosen ? resolution(chosen.entry.id, "windows-exe", chosen.rule, strengthOf(chosen.conditions.length), chosen.key, chosen.conditions) : null;
  };

  return {
    identities: [...dataset.ids, ...BUILTIN_IDS],
    get,
    productOf,
    lineage: (id) => {
      const identity = get(id);
      if (!identity) return [];
      const chain = [identity, identity.variantOf ? get(identity.variantOf) : undefined, providerDefault(identity.id)];
      return [...new Set(chain)].filter((entry): entry is AppIdentity => entry !== undefined);
    },
    mapped: (kind, id, options = {}) => {
      const index = mappingIndex(kind);
      const valuesOf = (identity: AppIdentity | undefined) =>
        (identity ? (index.byId.get(appIdKey(identity.id)) ?? []) : []).filter(included(options)).map((entry) => mappedValue(kind, entry));
      const own = valuesOf(get(id));
      return own.length > 0 ? own : valuesOf(productOf(id));
    },
    byMapped: (kind, value, options = {}) => {
      const identities = (mappingIndex(kind).byValue.get(identifierKey(value)) ?? []).filter(included(options)).map((entry) => get(entry.id));
      return [...new Set(identities)].filter((identity): identity is AppIdentity => identity !== undefined);
    },
    resolve: (evidence) => {
      const app = evidence.aumids && resolveApp(evidence.aumids);
      if (app) return app;
      const url = evidence.urls && (resolveSteam(evidence) ?? resolveUrl(evidence));
      if (url?.strength === "strong") return url;

      const file = evidence.fileName?.trim();
      if (file && PROGRAM_FILE_PATTERN.test(file)) {
        evidence = { ...evidence, exeNames: evidence.exeNames ?? [file], paths: evidence.paths ?? [file] };
      }
      const program = resolveExe(evidence);
      if (url && program?.strength !== "strong") return url;
      if (program) return program;
      if (file) return builtinResolution(fileIdOfName(file));
      if (evidence.extension?.trim()) return builtinResolution(fileIdOfExtension(evidence.extension));
      return null;
    }
  };
}
