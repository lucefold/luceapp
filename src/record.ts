import type { AppId } from "./id.ts";

/** Platforms whose app ids a record lists directly. */
export const APP_PLATFORMS = ["android", "ios", "macos"] as const;
export type AppPlatform = (typeof APP_PLATFORMS)[number];

/** What identifies the product on Windows. */
export interface AppWindowsIdentity {
  /** Lowercase executable file names, unique across a dataset; never a
   *  generic launcher or host name (see `GENERIC_EXECUTABLES`). */
  readonly exe?: readonly string[];
  /** AppUserModelIDs that are not packaged-app ids (`Microsoft.Windows.Explorer`,
   *  ids Win32 programs declare such as `Chrome`). Only stable ones: never
   *  an id carrying an installed version (`Zotero.Zotero.6.0.36`), an
   *  install hash, or a path, and never a framework default (see
   *  `GENERIC_AUMIDS`). A fixed product-generation suffix that survives
   *  updates, like Office's `….EXE.15`, is stable. */
  readonly aumid?: readonly string[];
  /** Package family names (`Publisher.Name_<hash>`); every app of the
   *  package matches. */
  readonly msix?: readonly string[];
  /** Full program paths, with `%ProgramFiles%`-style folder placeholders,
   *  for programs whose executable name is ambiguous. */
  readonly paths?: readonly string[];
}

/** Identifiers of the same product in other catalogs. */
export interface AppCrossReferences {
  /** winget package identifiers that install this product. */
  readonly winget?: readonly string[];
  /** Wikidata item (`Q…`). */
  readonly wikidata?: string;
}

/** One product. */
export interface AppRecord {
  readonly id: AppId;
  /** English display name. */
  readonly name: string;
  /** The product this record is a distinct channel or edition of; consumers
   *  fall back from a variant to its product. */
  readonly variantOf?: AppId;
  /** Former ids of this product (renames); lookups follow them. */
  readonly aliases?: readonly AppId[];
  readonly windows?: AppWindowsIdentity;
  /** Android package names, primary first. */
  readonly android?: readonly string[];
  /** App Store numeric ids. */
  readonly ios?: readonly string[];
  /** macOS bundle ids. */
  readonly macos?: readonly string[];
  readonly xref?: AppCrossReferences;
  /** Provenance slug; the dataset documents its values. */
  readonly source: string;
  /** ISO date (YYYY-MM-DD) of the last human review. */
  readonly reviewed: string;
}
