/**
 * App identity: one stable id per software product (`Publisher.Product`) in
 * an identity registry, and parallel sources that recognize or map it —
 * Windows programs (by file name or install path pattern, with PE version
 * strings and launch arguments), AppUserModelIDs and package families, Steam
 * app ids, shortcut URL patterns, and Android, iOS, macOS, and winget ids —
 * plus a resolver from one item's evidence to its product (README).
 *
 * The core carries no data: build a catalog from the registry and the
 * sources you use (`@sapphire/app-identity/data/*`). Windows evidence
 * readers live in `@sapphire/app-identity/windows`.
 */
export { APP_ID_MAX_LENGTH, appIdKey, isAppId, type AppId } from "./id.ts";
export {
  conditionKey,
  exeNameKey,
  identifierKey,
  isSteamAppId,
  PACKAGE_FAMILY_NAME_PATTERN,
  packageFamilyOfAumid,
  PROGRAM_FILE_PATTERN,
  pathKey,
  STEAM_APP_ID_PATTERN,
  steamAppIdOfUrl
} from "./keys.ts";
export {
  MAPPING_SOURCES,
  mappedValue,
  RECOGNITION_SOURCES,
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
export { GENERIC_AUMIDS, GENERIC_EXECUTABLES, hasExeCondition, validateDataset, type ValidateOptions } from "./validate.ts";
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
