import { appIdKey, type AppId } from "./id.ts";
import { exeNameKey, identifierKey, packageFamilyOfAumid, pathKey, steamAppIdOfUrl } from "./keys.ts";
import { compilePathPattern, type PathPattern } from "./path-pattern.ts";
import { compileUrlPattern, normalizeUrl, type UrlPattern } from "./url-pattern.ts";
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
 * `@sapphire/app-identity/windows` produce it from shortcuts, internet
 * shortcuts, program paths, and PE version resources.
 */
export interface AppEvidence extends ItemFacts, ProgramFacts {}

/** How a resolution matched. */
export type AppMatchRule = "aumid" | "msix" | "steam" | "url" | "path" | "exe" | "original-filename";

/** Conditions of a `windows-exe` entry that held (`path`: its path pattern). */
export type ExeCondition = "path" | "company" | "product" | "args";

export type AppMatchStrength = "strong" | "medium" | "weak";

const STRENGTH_RANK: Readonly<Record<AppMatchStrength, number>> = { strong: 3, medium: 2, weak: 1 };

export interface AppResolution {
  readonly id: AppId;
  readonly identity: AppIdentity;
  readonly source: RecognitionSource;
  readonly rule: AppMatchRule;
  readonly strength: AppMatchStrength;
  /** The normalized evidence key that matched. */
  readonly key: string;
  /** The `windows-exe` conditions that held (more conditions, stronger). */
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
  /** The identity and, for a variant, its product: the fallback chain
   *  consumers walk when keying data by app id. */
  lineage(id: string): readonly AppIdentity[];
  /** What a mapping source maps the product to, primary first: the
   *  identity's own entries, else its product's. */
  mapped(kind: MappingSource, id: string, options?: MappedOptions): readonly string[];
  /** Identities a mapping source maps to this value. */
  byMapped(kind: MappingSource, value: string): readonly AppIdentity[];
  /** The one product one item's evidence identifies, or null: the strongest
   *  match over the loaded recognition sources; on a tie `windows-app`, then
   *  `steam`, then `url` (the item's own declarations), then `windows-exe`
   *  (its program, with argument conditions). Never more than one identity. */
  resolve(evidence: AppEvidence): AppResolution | null;
}

/** Case-insensitive containment key for PE version strings. */
function textKey(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

function strengthOf(conditions: number): AppMatchStrength {
  return conditions >= 2 ? "strong" : conditions === 1 ? "medium" : "weak";
}

/** Builds lookups over a dataset (validate it first; on duplicates the first entry wins). */
export function createAppCatalog(dataset: AppIdentityDataset): AppCatalog {
  const byId = new Map<string, AppIdentity>();
  for (const identity of dataset.ids) {
    for (const id of [identity.id, ...(identity.aliases ?? [])]) if (!byId.has(appIdKey(id))) byId.set(appIdKey(id), identity);
  }
  const get = (id: string) => byId.get(appIdKey(id));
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
  const exes = new Map<string, WindowsExeEntry[]>();
  const pathsByProgram = new Map<string, { entry: WindowsExeEntry; pattern: PathPattern }[]>();
  const wildcardPaths: { entry: WindowsExeEntry; pattern: PathPattern }[] = [];
  for (const entry of dataset.sources["windows-exe"] ?? []) {
    if (entry.path !== undefined) {
      const pattern = compilePathPattern(entry.path);
      if (pattern.exe === null) wildcardPaths.push({ entry, pattern });
      else pathsByProgram.set(pattern.exe, [...(pathsByProgram.get(pattern.exe) ?? []), { entry, pattern }]);
    } else if (entry.exe !== undefined) {
      exes.set(exeNameKey(entry.exe), [...(exes.get(exeNameKey(entry.exe)) ?? []), entry]);
    }
  }

  type MappingIndex = { byId: Map<string, SourceEntries[MappingSource][]>; byValue: Map<string, AppId[]> };
  const mappings = new Map<MappingSource, MappingIndex>();
  const mappingIndex = (kind: MappingSource): MappingIndex => {
    let index = mappings.get(kind);
    if (!index) {
      index = { byId: new Map(), byValue: new Map() };
      for (const entry of dataset.sources[kind] ?? []) {
        const idKey = appIdKey(entry.id);
        index.byId.set(idKey, [...(index.byId.get(idKey) ?? []), entry]);
        const valueKey = identifierKey(mappedValue(kind, entry));
        const ids = index.byValue.get(valueKey) ?? [];
        if (!ids.includes(entry.id)) index.byValue.set(valueKey, [...ids, entry.id]);
      }
      mappings.set(kind, index);
    }
    return index;
  };

  const resolution = (id: AppId, source: RecognitionSource, rule: AppMatchRule, strength: AppMatchStrength, key: string, conditions: ExeCondition[] = []): AppResolution | null => {
    const identity = get(id);
    return identity ? { id: identity.id, identity, source, rule, strength, key, conditions } : null;
  };

  const resolveApp = (evidence: AppEvidence): AppResolution | null => {
    const keys = (evidence.aumids ?? []).map(identifierKey).filter((key) => key.length > 0);
    for (const key of keys) {
      const id = aumids.get(key);
      if (id) return resolution(id, "windows-app", "aumid", "strong", key);
    }
    for (const key of keys) {
      const family = packageFamilyOfAumid(key);
      const id = family === null ? undefined : families.get(family);
      if (id && family !== null) return resolution(id, "windows-app", "msix", "strong", family);
    }
    return null;
  };

  const resolveSteam = (evidence: AppEvidence): AppResolution | null => {
    for (const url of evidence.urls ?? []) {
      const appId = steamAppIdOfUrl(url);
      const id = appId === null ? undefined : steamApps.get(appId);
      if (id && appId !== null) return resolution(id, "steam", "steam", "strong", appId);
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
        if (candidate.pattern.test(url) && (!best || candidate.pattern.specificity > best.pattern.specificity)) best = candidate;
      }
    }
    if (!best) return null;
    return resolution(best.id, "url", "url", best.pattern.scheme === "https" ? "medium" : "strong", best.pattern.key);
  };

  const resolveExe = (evidence: AppEvidence): AppResolution | null => {
    const company = evidence.version?.companyName ? textKey(evidence.version.companyName) : "";
    const product = evidence.version?.productName ? textKey(evidence.version.productName) : "";
    const args = evidence.arguments ? textKey(evidence.arguments) : "";
    /** The version and argument conditions of an entry that hold, or null when one fails. */
    const versionConditions = (entry: WindowsExeEntry): ExeCondition[] | null => {
      const conditions: ExeCondition[] = [];
      if (entry.company !== undefined) {
        if (!company.includes(textKey(entry.company))) return null;
        conditions.push("company");
      }
      if (entry.product !== undefined) {
        if (!product.includes(textKey(entry.product))) return null;
        conditions.push("product");
      }
      if (entry.args !== undefined) {
        if (entry.args === "" ? args.length > 0 : !args.includes(textKey(entry.args))) return null;
        conditions.push("args");
      }
      return conditions;
    };
    type Candidate = { entry: WindowsExeEntry; conditions: ExeCondition[]; key: string };
    const better = (best: Candidate | null, next: Candidate) => !best || next.conditions.length > best.conditions.length;

    let byPath: (Candidate & { literal: boolean; weight: number }) | null = null;
    for (const path of new Set((evidence.paths ?? []).map(pathKey))) {
      for (const { entry, pattern } of [...(pathsByProgram.get(exeNameKey(path)) ?? []), ...wildcardPaths]) {
        if (!pattern.test(path)) continue;
        const conditions = versionConditions(entry);
        if (conditions === null) continue;
        const literal = pattern.exe !== null;
        const candidate = { entry, conditions: ["path", ...conditions] satisfies ExeCondition[], key: path, literal, weight: conditions.length + (literal ? 1 : 0) };
        if (!byPath || candidate.weight > byPath.weight) byPath = candidate;
      }
    }

    const byName = (name: string): Candidate | null => {
      let best: Candidate | null = null;
      for (const entry of exes.get(name) ?? []) {
        const conditions = versionConditions(entry);
        if (conditions !== null && better(best, { entry, conditions, key: name })) best = { entry, conditions, key: name };
      }
      return best;
    };
    let byExe: { candidate: Candidate; rule: AppMatchRule } | null = null;
    for (const name of (evidence.exeNames ?? []).map(exeNameKey).filter((key) => key.length > 0)) {
      const candidate = byName(name);
      if (candidate) {
        byExe = { candidate, rule: "exe" };
        break;
      }
    }
    const original = evidence.version?.originalFilename ? exeNameKey(evidence.version.originalFilename) : "";
    if (!byExe && original.length > 0) {
      const candidate = byName(original);
      if (candidate) byExe = { candidate, rule: "original-filename" };
    }

    const exeWeight = byExe?.candidate.conditions.length ?? -1;
    const pathWins = byPath !== null && (byPath.weight > exeWeight || (byPath.weight === exeWeight && byPath.literal));
    const chosen = pathWins && byPath ? { candidate: byPath, rule: "path" as const, weight: byPath.weight } : byExe && { ...byExe, weight: exeWeight };
    if (!chosen) return null;
    const { entry, conditions, key } = chosen.candidate;
    return resolution(entry.id, "windows-exe", chosen.rule, strengthOf(chosen.weight), key, conditions);
  };

  return {
    identities: dataset.ids,
    get,
    productOf,
    lineage: (id) => {
      const identity = get(id);
      if (!identity) return [];
      const product = productOf(id);
      return product && product !== identity ? [identity, product] : [identity];
    },
    mapped: (kind, id, options = {}) => {
      const index = mappingIndex(kind);
      const valuesOf = (identity: AppIdentity | undefined) =>
        (identity ? (index.byId.get(appIdKey(identity.id)) ?? []) : [])
          .filter((entry) => options.counterparts === true || entry.relation !== "counterpart")
          .map((entry) => mappedValue(kind, entry));
      const own = valuesOf(get(id));
      return own.length > 0 ? own : valuesOf(productOf(id));
    },
    byMapped: (kind, value) =>
      (mappingIndex(kind).byValue.get(identifierKey(value)) ?? []).map((id) => get(id)).filter((identity): identity is AppIdentity => identity !== undefined),
    resolve: (evidence) => {
      let best: AppResolution | null = null;
      for (const found of [resolveApp(evidence), resolveSteam(evidence), resolveUrl(evidence), resolveExe(evidence)]) {
        if (found && (!best || STRENGTH_RANK[found.strength] > STRENGTH_RANK[best.strength])) best = found;
      }
      return best;
    }
  };
}
