import records from "./data/providers.json" with { type: "json" };
import { appIdKey, type AppId } from "./id.ts";
import { exeNameKey, PROGRAM_FILE_PATTERN } from "./keys.ts";
import type { AppIdentity } from "./model.ts";

export interface BuiltinProvider {
  readonly name: string;
  readonly identities: readonly AppIdentity[];
}

export const BUILTIN_PROVIDERS: readonly BuiltinProvider[] = Object.entries(records).map(([name, entries]) => ({
  name,
  identities: entries.map((entry) => ({ ...entry, origin: "builtin", reviewed: "2026-12-13" }))
}));

export const BUILTIN_IDS: readonly AppIdentity[] = BUILTIN_PROVIDERS.flatMap(({ identities }) => identities);
const PROVIDERS = new Set(BUILTIN_PROVIDERS.map(({ name }) => name.toLowerCase()));
const BY_ID = new Map(BUILTIN_IDS.map((entry) => [appIdKey(entry.id), entry]));
const BY_EXTENSION = new Map(BUILTIN_IDS.flatMap(({ id, extensions }) => (extensions ?? []).map((suffix) => [suffix, id] as const)));

export function usesBuiltinProvider(id: string): boolean {
  const key = appIdKey(id);
  const dot = key.indexOf(".");
  return dot > 0 && PROVIDERS.has(key.slice(0, dot));
}

export function builtinIdentity(id: AppId): AppIdentity | undefined {
  return BY_ID.get(appIdKey(id));
}

export function providerDefault(id: AppId): AppIdentity | undefined {
  if (!usesBuiltinProvider(id) || id === "Shell.Program" || id === "Shell.Web") return undefined;
  return builtinIdentity(`${id.slice(0, id.indexOf("."))}.Default`);
}

export function fileIdOfExtension(extension: string): AppId {
  const suffix = extension.trim().replace(/^\./, "").toLowerCase();
  if (PROGRAM_FILE_PATTERN.test(`.${suffix}`)) return "Shell.Program";
  return BY_EXTENSION.get(suffix) ?? "File.Default";
}

/** Try compound suffixes before the final extension, e.g. tar.gz before gz. */
export function fileIdOfName(name: string): AppId {
  const base = exeNameKey(name);
  if (PROGRAM_FILE_PATTERN.test(base)) return "Shell.Program";
  for (let dot = base.indexOf("."); dot !== -1; dot = base.indexOf(".", dot + 1)) {
    const id = BY_EXTENSION.get(base.slice(dot + 1));
    if (id) return id;
  }
  return "File.Default";
}
