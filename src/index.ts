export { appIdKey, isAppId, type AppId } from "./id.ts";
export { BUILTIN_IDS, BUILTIN_PROVIDERS, builtinIdentity, fileIdOfExtension, fileIdOfName, type BuiltinProvider } from "./providers.ts";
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
