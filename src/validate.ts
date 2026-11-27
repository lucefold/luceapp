import { appIdKey, isAppId } from "./id.ts";
import { exeNameKey, identifierKey, PACKAGE_FAMILY_NAME_PATTERN, packageFamilyOfAumid, pathKey } from "./keys.ts";
import type { AppRecord } from "./record.ts";

/**
 * Executable names that never identify one product: shared updaters and
 * installers, generic names many vendors use, and runtime hosts.
 */
export const GENERIC_EXECUTABLES: ReadonlySet<string> = new Set([
  "update.exe",
  "launcher.exe",
  "setup.exe",
  "install.exe",
  "installer.exe",
  "uninstall.exe",
  "uninst.exe",
  "unins000.exe",
  "app.exe",
  "start.exe",
  "run.exe",
  "main.exe",
  "client.exe",
  "helper.exe",
  "electron.exe",
  "java.exe",
  "javaw.exe",
  "python.exe",
  "pythonw.exe",
  "node.exe",
  "cmd.exe",
  "rundll32.exe",
  "game.exe",
  "server.exe",
  "service.exe",
  "console.exe",
  "chrome_proxy.exe",
  "msedge_proxy.exe"
]);

/**
 * AppUserModelIDs that never identify one product: framework defaults that
 * unconfigured Electron builds declare.
 */
export const GENERIC_AUMIDS: ReadonlySet<string> = new Set(["com.electron.app", "electron.app.electron"]);

const SOURCE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ANDROID_PACKAGE = /^[A-Za-z][\w]*(?:\.[A-Za-z0-9_][\w]*)+$/;
const IOS_APP_ID = /^\d{6,12}$/;
const BUNDLE_ID = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const WIKIDATA_ITEM = /^Q\d+$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface ValidateAppRecordsOptions {
  /** Review dates after this ISO date are rejected. */
  today: string;
}

/**
 * Checks a dataset's invariants and returns one message per problem (empty
 * when the dataset is valid): id grammar, unique ids and aliases, resolvable
 * variants, provenance, and identifiers that are well-formed, specific, and
 * owned by one record.
 */
export function validateAppRecords(records: readonly AppRecord[], options: ValidateAppRecordsOptions): string[] {
  const problems: string[] = [];
  const idOwner = new Map<string, string>();
  const claim = (owners: Map<string, string>, key: string, record: AppRecord, label: string) => {
    const owner = owners.get(key);
    if (owner === record.id) problems.push(`"${record.id}": duplicate ${label}`);
    else if (owner !== undefined) problems.push(`"${record.id}": ${label} already belongs to "${owner}"`);
    else owners.set(key, record.id);
  };

  for (const record of records) {
    for (const id of [record.id, ...(record.aliases ?? [])]) {
      if (!isAppId(id)) problems.push(`"${record.id}": "${id}" is not an app id`);
      const key = appIdKey(id);
      const owner = idOwner.get(key);
      if (owner !== undefined) problems.push(`"${record.id}": id "${id}" is already used by "${owner}"`);
      idOwner.set(key, record.id);
    }
  }

  const exeOwner = new Map<string, string>();
  const aumidOwner = new Map<string, string>();
  const msixOwner = new Map<string, string>();
  const pathOwner = new Map<string, string>();
  for (const record of records) {
    const where = `"${record.id}"`;
    if (record.name.trim().length === 0) problems.push(`${where}: empty name`);
    if (!SOURCE_SLUG.test(record.source)) problems.push(`${where}: source "${record.source}" must be a lowercase slug`);
    if (!ISO_DATE.test(record.reviewed) || Number.isNaN(Date.parse(record.reviewed))) problems.push(`${where}: reviewed must be YYYY-MM-DD`);
    else if (record.reviewed > options.today) problems.push(`${where}: reviewed date ${record.reviewed} is in the future`);

    if (record.variantOf !== undefined) {
      const product = idOwner.get(appIdKey(record.variantOf));
      if (product === undefined) problems.push(`${where}: variantOf "${record.variantOf}" is not a record`);
      else if (product === record.id) problems.push(`${where}: a record cannot be a variant of itself`);
      else if (records.find((candidate) => candidate.id === product)?.variantOf !== undefined) {
        problems.push(`${where}: variantOf "${record.variantOf}" is itself a variant`);
      }
    }

    const windows = record.windows ?? {};
    for (const exe of windows.exe ?? []) {
      if (exe !== exeNameKey(exe) || !exe.endsWith(".exe")) problems.push(`${where}: exe "${exe}" must be a lowercase .exe file name`);
      if (GENERIC_EXECUTABLES.has(exe)) problems.push(`${where}: generic executable "${exe}" is ambiguous`);
      claim(exeOwner, exeNameKey(exe), record, `exe "${exe}"`);
    }
    for (const aumid of windows.aumid ?? []) {
      if (aumid.trim().length === 0 || /[\\/:;\s]/.test(aumid)) problems.push(`${where}: aumid "${aumid}" must be a non-empty id without paths, separators, or spaces`);
      if (GENERIC_AUMIDS.has(identifierKey(aumid))) problems.push(`${where}: generic aumid "${aumid}" is ambiguous`);
      if (packageFamilyOfAumid(aumid) !== null) problems.push(`${where}: packaged aumid "${aumid}" belongs in msix as its package family name`);
      claim(aumidOwner, identifierKey(aumid), record, `aumid "${aumid}"`);
    }
    for (const family of windows.msix ?? []) {
      if (!PACKAGE_FAMILY_NAME_PATTERN.test(family)) problems.push(`${where}: invalid package family name "${family}"`);
      claim(msixOwner, identifierKey(family), record, `msix "${family}"`);
    }
    for (const path of windows.paths ?? []) {
      if (!/^(?:[a-z]:\\|%[^%\\]+%\\)/i.test(path)) problems.push(`${where}: path "${path}" must be absolute or start with a %Folder% placeholder`);
      claim(pathOwner, pathKey(path), record, `path "${path}"`);
    }

    const platformIds: [string, readonly string[], RegExp][] = [
      ["android package", record.android ?? [], ANDROID_PACKAGE],
      ["iOS app id", record.ios ?? [], IOS_APP_ID],
      ["macOS bundle id", record.macos ?? [], BUNDLE_ID]
    ];
    for (const [label, values, pattern] of platformIds) {
      for (const value of values) if (!pattern.test(value)) problems.push(`${where}: invalid ${label} "${value}"`);
      if (new Set(values.map(identifierKey)).size !== values.length) problems.push(`${where}: duplicate ${label}`);
    }

    for (const winget of record.xref?.winget ?? []) {
      if (!/^[^.\s]+(?:\.[^.\s]+)+$/.test(winget)) problems.push(`${where}: invalid winget id "${winget}"`);
    }
    const wikidata = record.xref?.wikidata;
    if (wikidata !== undefined && !WIKIDATA_ITEM.test(wikidata)) problems.push(`${where}: invalid Wikidata item "${wikidata}"`);

    const identifiers =
      (windows.exe?.length ?? 0) +
      (windows.aumid?.length ?? 0) +
      (windows.msix?.length ?? 0) +
      (windows.paths?.length ?? 0) +
      (record.android?.length ?? 0) +
      (record.ios?.length ?? 0) +
      (record.macos?.length ?? 0);
    if (identifiers === 0) problems.push(`${where}: needs at least one platform identifier`);
  }
  return problems;
}
