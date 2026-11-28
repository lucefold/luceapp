/**
 * App identity: one stable id per software product (`Publisher.Product`) in
 * an identity registry, and parallel sources that recognize or map it —
 * Windows programs (by file name or install path pattern, with PE version
 * strings and launch arguments), AppUserModelIDs and package families, Steam
 * app ids, shortcut URL patterns, and Android, iOS, macOS, and winget ids —
 * plus a resolver from one item's evidence to its product (README), and the
 * item type vocabulary that names what an item is when it is not a product
 * (`folder/downloads`, `place/recycle-bin`, `file/image`).
 *
 * The core carries no app data: build a catalog from the registry and the
 * sources you use (`@sapphire/app-identity/data/<source>`). The item type
 * vocabulary is part of the protocol and built in. Windows evidence readers
 * and the item classifier live in `@sapphire/app-identity/windows`.
 */
export { appIdKey, isAppId, type AppId } from "./id.ts";
export { isItemType, itemTypeLineage, itemTypeOfExtension, itemTypeRecord, type ItemType, type ItemTypeRecord } from "./item-type.ts";
export { ITEM_TYPES } from "./data/item-types.ts";
export { exeNameKey, identifierKey, PROGRAM_FILE_PATTERN, pathKey, steamAppIdOfUrl } from "./keys.ts";
export {
  SOURCE_KINDS,
  type AndroidEntry,
  type AppIdentity,
  type AppIdentityDataset,
  type IosEntry,
  type MacosEntry,
  type MappingRelation,
  type MappingSource,
  type Provenance,
  type RecognitionSource,
  type SourceEntries,
  type SourceKind,
  type SteamEntry,
  type UrlEntry,
  type WindowsAppEntry,
  type WindowsExeEntry,
  type WingetEntry
} from "./model.ts";
export { validateDataset, type ValidateOptions } from "./validate.ts";
export { compilePathPattern, pathPatternProblems, portablePathPattern, type PathPattern, type PortablePathPatternOptions } from "./path-pattern.ts";
export { compileUrlPattern, normalizeUrl, urlPatternProblems, type NormalizedUrl, type UrlPattern } from "./url-pattern.ts";
export {
  createAppCatalog,
  type AppCatalog,
  type AppEvidence,
  type ItemFacts,
  type ProgramFacts,
  type AppMatchRule,
  type AppMatchStrength,
  type AppResolution,
  type ExeCondition,
  type MappedOptions
} from "./catalog.ts";
