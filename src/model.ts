import type { AppId } from "./id.ts";

/** Provenance every registry entry and source entry carries. */
export interface Provenance {
  /** How the entry was made (slug, e.g. `curated`, `scan-deepseek`). */
  readonly origin: string;
  /** ISO date (YYYY-MM-DD) of the last review. */
  readonly reviewed: string;
}

/** One Provider.Name identity in the catalog. */
export interface AppIdentity extends Provenance {
  readonly extensions?: readonly string[];
  readonly freedesktop?: string;
  readonly windows?: {
    readonly knownFolders?: readonly string[];
    readonly clsids?: readonly string[];
    readonly shellNames?: readonly string[];
    readonly paths?: readonly string[];
  };
  readonly id: AppId;
  /** English display name. */
  readonly name: string;
  /** The product this entry is a distinct channel or edition of; consumers
   *  fall back from a variant to its product. */
  readonly variantOf?: AppId;
  /** Former ids of this product (renames); lookups follow them. */
  readonly aliases?: readonly AppId[];
}

/**
 * A Windows program, recognized by its executable file name (or the PE
 * OriginalFilename of a renamed copy) or by where it is installed (a path
 * pattern, see `path-pattern.ts`), and optionally narrowed by its PE version
 * strings and its launch arguments (what a generic host such as
 * `pythonw.exe`, `cmd.exe`, or `rundll32.exe` runs). An entry has exactly one of `exe` and `path`. Every condition an
 * entry names must hold; a path match counts as a condition, and more
 * matched conditions mean a stronger match. An executable name that many
 * products use (`GENERIC_EXECUTABLES`) needs a condition or a path.
 */
export interface WindowsExeEntry extends Provenance {
  readonly id: AppId;
  /** Lowercase program file name: an executable, or an `.msc` console or
   *  `.cpl` applet Windows opens as a tool. */
  readonly exe?: string;
  /** Path pattern: `Vendor\App\app.exe` (any install root), `*` within a
   *  segment, `**` for any segments, or anchored at `%Folder%` / a drive. */
  readonly path?: string;
  /** Text the PE CompanyName contains (case-insensitive). */
  readonly company?: string;
  /** Text the PE ProductName contains (case-insensitive). */
  readonly product?: string;
  /** Text the launch arguments contain (case-insensitive, spacing collapsed):
   *  `spyder-script.py`, `vcvarsall.bat`, `/res`; `""` requires that the
   *  item passes no arguments (`cmd.exe` alone is Command Prompt). */
  readonly args?: string;
}

/** A packaged or AUMID-declaring Windows app: exactly one of the keys. */
export interface WindowsAppEntry extends Provenance {
  readonly id: AppId;
  /** Exact AppUserModelID of a Win32 program or a distinct product in a shared package. */
  readonly aumid?: string;
  /** Package family name (`Publisher.Name_<13-char hash>`); every app of the package. */
  readonly msix?: string;
}

/** A Steam app (game or software), recognized by the launch URLs Steam
 *  shortcuts open (`steam://rungameid/<appId>`). */
export interface SteamEntry extends Provenance {
  readonly id: AppId;
  /** Steam app id (decimal). One app id identifies one product. */
  readonly appId: string;
}

/** A product recognized by the address a shortcut opens: a launcher URI
 *  (`com.epicgames.launcher://apps/…`, `uplay://launch/<id>`) or a web
 *  address (`https://music.youtube.com`). The pattern grammar is in
 *  `url-pattern.ts`; Steam launch URLs belong in the `steam` source. */
export interface UrlEntry extends Provenance {
  readonly id: AppId;
  /** URL pattern: `scheme://host/segment`, prefix match, `*` and `**`. */
  readonly url: string;
}

/** How a mapped platform id relates to the product. */
export type MappingRelation = "same-product" | "counterpart";

interface MappingEntry extends Provenance {
  readonly id: AppId;
  /** `counterpart`: the platform's equivalent made by someone else (a
   *  phone's own calculator for Windows Calculator); absent means the same
   *  product. */
  readonly relation?: MappingRelation;
}

export interface AndroidEntry extends MappingEntry {
  /** Android package name. */
  readonly package: string;
}

export interface IosEntry extends MappingEntry {
  /** App Store numeric id. */
  readonly appStoreId: string;
}

export interface MacosEntry extends MappingEntry {
  readonly bundleId: string;
}

export interface WingetEntry extends MappingEntry {
  /** winget package identifier that installs the product. */
  readonly packageId: string;
}

/** Entry types by source kind. */
export interface SourceEntries {
  "windows-exe": WindowsExeEntry;
  "windows-app": WindowsAppEntry;
  steam: SteamEntry;
  url: UrlEntry;
  android: AndroidEntry;
  ios: IosEntry;
  macos: MacosEntry;
  winget: WingetEntry;
}

export type SourceKind = keyof SourceEntries;

/** Sources that recognize what a Windows machine shows. */
const RECOGNITION_SOURCES = ["windows-exe", "windows-app", "steam", "url"] as const;
export type RecognitionSource = (typeof RECOGNITION_SOURCES)[number];

/** Sources that map a product to another platform's or catalog's id. */
export const MAPPING_SOURCES = ["android", "ios", "macos", "winget"] as const;
export type MappingSource = (typeof MAPPING_SOURCES)[number];

/** Every source: the recognition sources, then the mapping sources. */
export const SOURCE_KINDS: readonly SourceKind[] = [...RECOGNITION_SOURCES, ...MAPPING_SOURCES];

/** The registry plus any subset of sources; consumers load what they use. */
export interface AppIdentityDataset {
  readonly ids: readonly AppIdentity[];
  readonly sources: { readonly [Kind in SourceKind]?: readonly SourceEntries[Kind][] };
}

const MAPPED_VALUE: { readonly [Kind in MappingSource]: (entry: SourceEntries[Kind]) => string } = {
  android: (entry) => entry.package,
  ios: (entry) => entry.appStoreId,
  macos: (entry) => entry.bundleId,
  winget: (entry) => entry.packageId
};

/** The value a mapping entry maps the product to. */
export function mappedValue<Kind extends MappingSource>(kind: Kind, entry: SourceEntries[Kind]): string {
  return MAPPED_VALUE[kind](entry);
}
