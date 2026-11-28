/**
 * Reader for Windows Internet Shortcut (`.url`) files: an INI file whose
 * `[InternetShortcut]` section names the `URL` it opens. Desktop game and web
 * shortcuts use them (`steam://rungameid/570`, `https://…`), and `file:` URLs
 * point at programs.
 */

export interface InternetShortcutInfo {
  url?: string | undefined;
}

/** Upper bound on the bytes worth decoding (real files are a few hundred). */
export const MAX_INTERNET_SHORTCUT_BYTES = 64 * 1024;

function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  return new TextDecoder("utf-8").decode(bytes);
}

/** Parses a `.url` file (an INI file; the first `URL=` in its
 *  `[InternetShortcut]` section counts, as `GetPrivateProfileString` reads
 *  it); null when it has no `[InternetShortcut]` section. */
export function parseInternetShortcut(bytes: Uint8Array): InternetShortcutInfo | null {
  const text = decode(bytes.subarray(0, MAX_INTERNET_SHORTCUT_BYTES));
  let inSection = false;
  let found = false;
  const info: InternetShortcutInfo = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    const section = /^\[(.+)\]$/.exec(line);
    if (section) {
      inSection = section[1]?.trim().toLowerCase() === "internetshortcut";
      found ||= inSection;
      continue;
    }
    if (!inSection) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    if (info.url === undefined && line.slice(0, separator).trim().toLowerCase() === "url") {
      const url = line.slice(separator + 1).trim();
      if (url.length > 0) info.url = url;
    }
  }
  return found ? info : null;
}

/** The local path of a `file:` URL, or null for any other URL. */
export function fileUrlPath(url: string): string | null {
  if (!/^file:/i.test(url)) return null;
  try {
    const parsed = new URL(url);
    const path = decodeURIComponent(parsed.pathname).replace(/\//g, "\\");
    if (parsed.host.length > 0) return `\\\\${parsed.host}${path}`;
    const local = path.replace(/^\\(?=[a-z]:)/i, "");
    return /^[a-z]:\\/i.test(local) ? local : null;
  } catch {
    return null;
  }
}
