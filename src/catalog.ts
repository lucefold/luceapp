import { appIdKey, type AppId } from "./id.ts";
import { exeNameKey, identifierKey, packageFamilyOfAumid, pathKey } from "./keys.ts";
import { APP_PLATFORMS, type AppPlatform, type AppRecord } from "./record.ts";

/**
 * What is known about one program on a machine. Every list is ordered most
 * specific first; the collectors in `@sapphire/app-identity/windows` produce
 * it from shortcuts, internet shortcuts, and program paths.
 */
export interface AppEvidence {
  /** AppUserModelIDs (shortcut property store, AppsFolder items, media
   *  sessions). */
  readonly aumids?: readonly string[];
  /** Full program paths, expanded and `%Folder%` placeholder forms. */
  readonly paths?: readonly string[];
  /** Candidate executable names. */
  readonly exeNames?: readonly string[];
}

/** Resolution rules, strongest first. */
export const APP_MATCH_RULES = ["aumid", "msix", "path", "exe"] as const;
export type AppMatchRule = (typeof APP_MATCH_RULES)[number];

export type AppMatchStrength = "strong" | "medium" | "weak";

export const APP_MATCH_STRENGTH: Readonly<Record<AppMatchRule, AppMatchStrength>> = {
  aumid: "strong",
  msix: "strong",
  path: "medium",
  exe: "weak"
};

export interface AppResolution {
  readonly id: AppId;
  readonly record: AppRecord;
  readonly rule: AppMatchRule;
  readonly strength: AppMatchStrength;
  /** The normalized evidence key that matched. */
  readonly key: string;
}

export interface AppCatalog {
  readonly records: readonly AppRecord[];
  /** The record with this id or alias (case-insensitive). */
  get(id: string): AppRecord | undefined;
  /** The product of a variant, the record itself otherwise. */
  productOf(id: string): AppRecord | undefined;
  /** The record and, for a variant, its product: the fallback chain
   *  consumers walk when keying data by app id. */
  lineage(id: string): readonly AppRecord[];
  /** Records listing this platform id. */
  byPlatformId(platform: AppPlatform, value: string): readonly AppRecord[];
  /** The platform ids of a product, from the record or else its product. */
  platformIds(id: string, platform: AppPlatform): readonly string[];
  /** The product the evidence identifies, by the strongest matching rule. */
  resolve(evidence: AppEvidence): AppResolution | null;
}

function index(records: readonly AppRecord[], keysOf: (record: AppRecord) => readonly string[] | undefined, normalize: (value: string) => string) {
  const map = new Map<string, AppRecord>();
  for (const record of records) {
    for (const value of keysOf(record) ?? []) {
      const key = normalize(value);
      if (key.length > 0 && !map.has(key)) map.set(key, record);
    }
  }
  return map;
}

/** Builds lookups over a dataset (validate it first; on duplicates the
 *  first record wins). */
export function createAppCatalog(records: readonly AppRecord[]): AppCatalog {
  const byId = index(records, (record) => [record.id, ...(record.aliases ?? [])], appIdKey);
  const byExe = index(records, (record) => record.windows?.exe, exeNameKey);
  const byAumid = index(records, (record) => record.windows?.aumid, identifierKey);
  const byMsix = index(records, (record) => record.windows?.msix, identifierKey);
  const byPath = index(records, (record) => record.windows?.paths, pathKey);
  const byPlatform = new Map<AppPlatform, Map<string, AppRecord[]>>();
  for (const record of records) {
    for (const platform of APP_PLATFORMS) {
      const table = byPlatform.get(platform) ?? new Map<string, AppRecord[]>();
      byPlatform.set(platform, table);
      for (const value of record[platform] ?? []) {
        const key = identifierKey(value);
        table.set(key, [...(table.get(key) ?? []), record]);
      }
    }
  }

  const get = (id: string) => byId.get(appIdKey(id));
  const productOf = (id: string) => {
    const record = get(id);
    return record?.variantOf !== undefined ? (get(record.variantOf) ?? record) : record;
  };

  const resolveBy = (rule: AppMatchRule, keys: readonly string[], table: ReadonlyMap<string, AppRecord>): AppResolution | null => {
    for (const key of keys) {
      const record = table.get(key);
      if (record) return { id: record.id, record, rule, strength: APP_MATCH_STRENGTH[rule], key };
    }
    return null;
  };

  return {
    records,
    get,
    productOf,
    lineage: (id) => {
      const record = get(id);
      if (!record) return [];
      const product = productOf(id);
      return product && product !== record ? [record, product] : [record];
    },
    byPlatformId: (platform, value) => byPlatform.get(platform)?.get(identifierKey(value)) ?? [],
    platformIds: (id, platform) => {
      const record = get(id);
      const own = record?.[platform] ?? [];
      return own.length > 0 ? own : (productOf(id)?.[platform] ?? []);
    },
    resolve: (evidence) => {
      const aumids = (evidence.aumids ?? []).map(identifierKey).filter((key) => key.length > 0);
      const families = aumids.map(packageFamilyOfAumid).filter((key): key is string => key !== null);
      const paths = (evidence.paths ?? []).map(pathKey).filter((key) => key.length > 0);
      const exeNames = (evidence.exeNames ?? []).map(exeNameKey).filter((key) => key.length > 0);
      return (
        resolveBy("aumid", aumids, byAumid) ??
        resolveBy("msix", families, byMsix) ??
        resolveBy("path", paths, byPath) ??
        resolveBy("exe", exeNames, byExe)
      );
    }
  };
}
