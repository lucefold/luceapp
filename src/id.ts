/**
 * App ids: `Publisher.Product`, optionally a third or fourth segment
 * (`Google.Chrome`, `TeamViewer.TeamViewer.QuickSupport`). Segments are ASCII letters,
 * digits, and `-`, starting with a letter or digit. Ids compare
 * case-insensitively; the canonical spelling is kept for display.
 *
 * A published id is never reused for another product: a renamed product keeps
 * its former id in `aliases`. Versions never appear in an id.
 */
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
