import { appIdKey, createAppCatalog, isAppId, type AppCatalog, type AppId } from "luceapp";

export type IconTint = "none" | "accent" | "foreground" | `#${string}`;

export interface IconVariant {
  readonly light?: string;
  readonly dark?: string;
  readonly tint?: IconTint;
}

export interface UnmatchedIcon {
  readonly back?: string;
  readonly mask?: string;
  readonly upon?: string;
  readonly scale?: number;
}

export interface IconManifest {
  readonly format: "luceicon/2";
  readonly name: string;
  readonly icons: Readonly<Record<AppId, string>>;
  readonly tint?: IconTint;
  readonly variants?: Readonly<Record<AppId, IconVariant>>;
  readonly unmatched?: UnmatchedIcon;
  readonly [metadata: string]: unknown;
}

export interface IconMatch {
  readonly key: AppId;
  readonly path: string;
}

export interface IconAppearance extends IconMatch {
  readonly tint: IconTint;
}

export interface IconPack {
  readonly manifest: IconManifest;
  readonly files: readonly string[];
  resolve(id: AppId | null | undefined): IconMatch | null;
  resolveAppearance(id: AppId | null | undefined, mode: "light" | "dark"): IconAppearance | null;
}

type Catalog = Pick<AppCatalog, "get" | "lineage">;
type Entry = [key: string, path: unknown];

const defaultCatalog = createAppCatalog({ ids: [], sources: {} });
const IMAGE_SUFFIX = /\.(?:svg|png)$/i;
const PATH_SEGMENT = /^[\p{L}\p{N}_-][\p{L}\p{M}\p{N}_. -]*$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createIconPack(manifest: unknown, catalog?: Catalog): IconPack {
  if (!isRecord(manifest) || manifest.format !== "luceicon/2") {
    throw new Error('Expected icon pack format "luceicon/2". Migrate v1 type and extension keys to Provider.Name IDs such as Folder.Downloads and File.PDF.');
  }
  if (!isRecord(manifest.icons)) throw new Error("Expected an icons object");
  return compilePack(manifest, Object.entries(manifest.icons), catalog);
}

export function iconPackFromFiles(name: string, files: Iterable<string>, catalog?: Catalog): IconPack {
  const entries: Entry[] = [];
  for (const file of files) {
    if (!IMAGE_SUFFIX.test(file)) continue;
    const path = file.replaceAll("\\", "/");
    if (path.startsWith("types/") || path.startsWith("extensions/")) {
      throw new Error(`Move "${path}" to icons/<Provider.Name>.svg or icons/<Provider.Name>.png for luceicon/2.`);
    }
    if (path.startsWith("icons/")) entries.push([path.slice("icons/".length).replace(IMAGE_SUFFIX, ""), path]);
  }
  return compilePack({ name }, entries, catalog);
}

function checkTint(value: unknown, field: string): asserts value is IconTint {
  if (typeof value !== "string" || !/^(?:none|accent|foreground|#[0-9a-fA-F]{6})$/.test(value)) {
    throw new Error(`Invalid ${field}: expected none, accent, foreground or #rrggbb`);
  }
}

function compilePack(metadata: Record<string, unknown>, entries: Entry[], catalog: Catalog = defaultCatalog): IconPack {
  const { name, tint, variants, unmatched } = metadata;
  if (typeof name !== "string" || !name.trim()) throw new Error("Expected a non-empty icon pack name");
  if (!entries.length) throw new Error("Expected at least one SVG or PNG icon");
  const icons: Record<AppId, string> = {};
  const index = new Map<string, IconMatch>();
  const files = new Set<string>();
  const normalize = (key: string) => appIdKey(catalog.get(key)?.id ?? key);

  function addImage(path: unknown, field: string, pngOnly = false): string {
    const suffix = pngOnly ? /\.png$/i : IMAGE_SUFFIX;
    if (typeof path !== "string" || !suffix.test(path) || !path.split("/").every((part) => PATH_SEGMENT.test(part))) {
      throw new Error(`Invalid icon path for "${field}": expected a relative ${pngOnly ? "PNG" : "SVG or PNG"} path, got "${String(path)}"`);
    }
    files.add(path);
    return path;
  }

  for (const [key, value] of entries) {
    if (!isAppId(key)) throw new Error(`Invalid icon key "${key}" for "${String(value)}". Use a Provider.Name ID such as File.PDF.`);
    const path = addImage(value, key);
    const normalized = normalize(key);
    const existing = index.get(normalized);
    if (existing) throw new Error(`Conflicting icons for "${key}": "${existing.path}" and "${path}"`);
    icons[key] = path;
    index.set(normalized, { key, path });
  }

  if (tint !== undefined) checkTint(tint, "tint");
  const byKey: Record<AppId, IconVariant> = {};
  if (variants !== undefined) {
    if (!isRecord(variants)) throw new Error("Expected a variants object");
    for (const [id, variant] of Object.entries(variants)) {
      const match = isAppId(id) && index.get(normalize(id));
      if (!match) throw new Error(`Variant "${id}" requires the same ID in icons`);
      if (byKey[match.key]) throw new Error(`Conflicting variants for "${match.key}" and "${id}"`);
      if (!isRecord(variant)) throw new Error(`Expected an object for variants.${id}`);
      for (const [key, value] of Object.entries(variant)) {
        if (key === "tint") checkTint(value, `variants.${id}.tint`);
        else if (key === "light" || key === "dark") addImage(value, `variants.${id}.${key}`);
        else throw new Error(`Unknown field variants.${id}.${key}`);
      }
      byKey[match.key] = { ...variant };
    }
  }
  if (unmatched !== undefined) {
    if (!isRecord(unmatched)) throw new Error("Expected an unmatched object");
    for (const [key, value] of Object.entries(unmatched)) {
      if (key === "scale") {
        if (typeof value !== "number" || !(value > 0 && value <= 1)) throw new Error("Expected 0 < unmatched.scale <= 1");
      } else if (key === "back" || key === "mask" || key === "upon") addImage(value, `unmatched.${key}`, true);
      else throw new Error(`Unknown field unmatched.${key}`);
    }
  }

  function resolve(id: AppId | null | undefined): IconMatch | null {
    if (id == null) return null;
    if (typeof id !== "string" || !isAppId(id)) {
      throw new Error('Pass one Provider.Name ID to pack.resolve(id), e.g. pack.resolve("File.PDF"). Convert extensions with fileIdOfExtension().');
    }
    const direct = index.get(appIdKey(id));
    if (direct) return direct;
    for (const candidate of catalog.lineage(id)) {
      const match = index.get(appIdKey(candidate.id));
      if (match) return match;
    }
    return null;
  }

  return {
    manifest: { ...metadata, format: "luceicon/2", name, icons, ...(variants !== undefined && { variants: byKey }) },
    files: [...files],
    resolve,
    resolveAppearance(id, mode) {
      if (mode !== "light" && mode !== "dark") throw new Error("Expected light or dark mode");
      const match = resolve(id);
      if (!match) return null;
      const variant = byKey[match.key];
      return { key: match.key, path: variant?.[mode] ?? match.path, tint: variant?.tint ?? tint ?? "none" };
    }
  };
}
