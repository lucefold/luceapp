/**
 * App identity: one stable id per software product (`Publisher.Product`),
 * reviewed records mapping what each platform shows of it — Windows
 * executables, AppUserModelIDs, package families, program paths; Android,
 * iOS, and macOS ids — and a resolver from evidence to product (ADR-0029).
 *
 * Pure and dependency-free. Windows evidence readers live in
 * `@sapphire/app-identity/windows`.
 */
export { APP_ID_MAX_LENGTH, appIdKey, isAppId, type AppId } from "./id.ts";
export { exeNameKey, identifierKey, PACKAGE_FAMILY_NAME_PATTERN, packageFamilyOfAumid, pathKey } from "./keys.ts";
export { APP_PLATFORMS, type AppCrossReferences, type AppPlatform, type AppRecord, type AppWindowsIdentity } from "./record.ts";
export { GENERIC_AUMIDS, GENERIC_EXECUTABLES, validateAppRecords, type ValidateAppRecordsOptions } from "./validate.ts";
export {
  APP_MATCH_RULES,
  APP_MATCH_STRENGTH,
  createAppCatalog,
  type AppCatalog,
  type AppEvidence,
  type AppMatchRule,
  type AppMatchStrength,
  type AppResolution
} from "./catalog.ts";
export { APP_RECORDS } from "./data/records.ts";

import { createAppCatalog } from "./catalog.ts";
import { APP_RECORDS } from "./data/records.ts";

/** The catalog over the bundled dataset. */
export const appCatalog = createAppCatalog(APP_RECORDS);
