import { globSegmentProblem, globSegmentSource } from "./glob.ts";

/**
 * URL patterns: how a `url` entry recognizes a product from the address a
 * shortcut opens (an internet shortcut's URL, a launcher URI). A pattern is
 * `scheme://host/segment/…`:
 *
 * - scheme and host are compared case-insensitively; `http` and `https` are
 *   the same scheme, a leading `www.` is ignored, and so are user info,
 *   ports, the query, and the fragment;
 * - the host is literal, or `*.` plus a domain of at least two labels
 *   (`*.example.com` matches `example.com` and every subdomain);
 * - path segments are percent-decoded and compared case-insensitively; the
 *   pattern's segments must match the URL's first segments (a prefix), `*`
 *   matches within one segment, and a whole `**` segment matches any number
 *   of segments.
 *
 * `com.epicgames.launcher://apps/*:*:Fortnite` therefore matches Epic's
 * `…/apps/fn%3A4fe…%3AFortnite?action=launch` shortcuts, and
 * `https://music.youtube.com` matches every YouTube Music link.
 */
export interface UrlPattern {
  /** The normalized pattern. */
  readonly key: string;
  /** Normalized scheme (`https` for http and https). */
  readonly scheme: string;
  /** Normalized host without the `*.` wildcard. */
  readonly host: string;
  /** Whether the host matches subdomains (`*.`). */
  readonly anySubdomain: boolean;
  /** Literal characters in host and path: more means more specific. */
  readonly specificity: number;
  /** Whether a URL matches. */
  test(url: string): boolean;
  /** Whether a URL already normalized with `normalizeUrl` matches. */
  matches(url: NormalizedUrl): boolean;
}

export interface NormalizedUrl {
  readonly scheme: string;
  readonly host: string;
  readonly segments: readonly string[];
}

const URL_SHAPE = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)/i;
const WEB_SCHEMES: ReadonlySet<string> = new Set(["http", "https", "ftp"]);

/** True for a web scheme (`http`, `https`, `ftp`, any case): a site, as
 *  opposed to a launcher URI that starts an installed program. */
export function isWebScheme(scheme: string): boolean {
  return WEB_SCHEMES.has(scheme.toLowerCase());
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The comparable parts of an absolute `scheme://host/…` URL, or null. */
export function normalizeUrl(url: string): NormalizedUrl | null {
  const match = URL_SHAPE.exec(url.trim());
  if (!match) return null;
  const rawScheme = (match[1] ?? "").toLowerCase();
  const scheme = rawScheme === "http" ? "https" : rawScheme;
  const host = decode((match[2] ?? "").replace(/^[^@]*@/, "").replace(/:\d+$/, ""))
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/\.$/, "");
  const segments = (match[3] ?? "")
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => decode(segment).toLowerCase());
  return { scheme, host, segments };
}

const HOST_PATTERN = /^(?:\*\.)?[^\s*/\\]+$/;

/** Problems that make a URL pattern unusable (empty when it is valid). */
export function urlPatternProblems(pattern: string): string[] {
  if (/\s/.test(pattern.trim())) return ["url pattern cannot contain spaces"];
  const parts = normalizeUrl(pattern);
  if (!parts) return ["url pattern must be scheme://host[/path]"];
  const problems: string[] = [];
  if (parts.scheme === "file") problems.push("file: URLs open programs; recognize those in windows-exe");
  if (parts.scheme === "steam" && ["rungameid", "run", "launch"].includes(parts.host)) problems.push("Steam launch URLs belong in the steam source");
  if (parts.host.length === 0) problems.push("url pattern needs a host");
  else if (!HOST_PATTERN.test(parts.host)) problems.push("the host may only start with *. as a wildcard");
  else if (parts.host.startsWith("*.") && parts.host.slice(2).split(".").length < 2) problems.push("a *. host needs a domain of at least two labels");
  if (/[?#]/.test(pattern)) problems.push("url pattern cannot have a query or fragment");
  for (const segment of parts.segments) {
    const problem = globSegmentProblem(segment);
    if (problem !== null) problems.push(problem);
  }
  if (parts.segments.at(-1) === "**") problems.push("a trailing ** is implied; drop it");
  return [...new Set(problems)];
}

/** Compiles a valid pattern (check it with `urlPatternProblems` first). */
export function compileUrlPattern(pattern: string): UrlPattern {
  const parts = normalizeUrl(pattern) ?? { scheme: "", host: "", segments: [] };
  const anySubdomain = parts.host.startsWith("*.");
  const host = anySubdomain ? parts.host.slice(2) : parts.host;
  const source = parts.segments
    .map((segment) => (segment === "**" ? "(?:/[^/]+)*" : `/${globSegmentSource(segment, "/")}`))
    .join("");
  const path = new RegExp(`^${source}(?:/.*)?$`);
  const literal = (value: string) => value.replace(/\*/g, "").length;
  const matches = (target: NormalizedUrl): boolean => {
    if (target.scheme !== parts.scheme) return false;
    if (anySubdomain ? !(target.host === host || target.host.endsWith(`.${host}`)) : target.host !== host) return false;
    return path.test(target.segments.map((segment) => `/${segment}`).join(""));
  };
  return {
    key: `${parts.scheme}://${parts.host}${parts.segments.map((segment) => `/${segment}`).join("")}`,
    scheme: parts.scheme,
    host,
    anySubdomain,
    specificity: literal(host) + parts.segments.reduce((sum, segment) => sum + literal(segment), 0),
    test: (url) => {
      const target = normalizeUrl(url);
      return target !== null && matches(target);
    },
    matches
  };
}
