/** A Provider.Name ID, optionally with a third or fourth segment.
 *  Examples include File.PDF, Google.Chrome and TeamViewer.TeamViewer.QuickSupport. */
export type AppId = string;

const APP_ID_MAX_LENGTH = 128;
const APP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]*(?:\.[A-Za-z0-9][A-Za-z0-9-]*){1,3}$/;

export function isAppId(value: string): boolean {
  return value.length <= APP_ID_MAX_LENGTH && APP_ID_PATTERN.test(value);
}

/** The comparison key of an app id. */
export function appIdKey(id: string): string {
  return id.trim().toLowerCase();
}
