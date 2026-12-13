import { appIdKey, createAppCatalog, isAppId, type AppCatalog, type AppId } from "luceapp";

export interface IconManifest {
  readonly format: "luceicon/2";
  readonly name: string;
  readonly icons: Readonly<Record<AppId, string>>;
}

export interface IconMatch {
  readonly key: AppId;
  readonly path: string;
}

export interface IconPack {
  readonly manifest: IconManifest;
  resolve(id: AppId | null | undefined): IconMatch | null;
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

function compilePack(metadata: Record<string, unknown>, entries: Entry[], catalog: Catalog = defaultCatalog): IconPack {
  const { name } = metadata;
  if (typeof name !== "string" || !name.trim()) throw new Error("Expected a non-empty icon pack name");
  if (!entries.length) throw new Error("Expected at least one SVG or PNG icon");
  const icons: Record<AppId, string> = {};
  const index = new Map<string, IconMatch>();
  for (const [key, path] of entries) {
    if (!isAppId(key)) throw new Error(`Invalid icon key "${key}" for "${String(path)}". Use a Provider.Name ID such as File.PDF.`);
    if (typeof path !== "string" || !IMAGE_SUFFIX.test(path) || !path.split("/").every((part) => PATH_SEGMENT.test(part))) {
      throw new Error(`Invalid icon path for "${key}": expected a relative SVG or PNG path, got "${String(path)}"`);
    }
    const normalized = appIdKey(catalog.get(key)?.id ?? key);
    const existing = index.get(normalized);
    if (existing) throw new Error(`Conflicting icons for "${key}": "${existing.path}" and "${path}"`);
    icons[key] = path;
    index.set(normalized, { key, path });
  }

  return {
    manifest: { ...metadata, format: "luceicon/2", name, icons },
    resolve(id) {
      if (id == null) return null;
      if (typeof id !== "string" || !isAppId(id)) {
        throw new Error('Pass one Provider.Name ID to pack.resolve(id), e.g. pack.resolve("File.PDF"). Convert extensions with fileIdOfExtension().');
      }
      const lineage = catalog.lineage(id);
      if (!lineage.length) return index.get(appIdKey(id)) ?? null;
      for (const candidate of lineage) {
        const match = index.get(appIdKey(candidate.id));
        if (match) return match;
      }
      return null;
    }
  };
}
