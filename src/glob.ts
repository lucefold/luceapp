/** Shared pieces of the path and URL pattern grammars: a segment is literal
 *  text with `*` matching any characters within that segment, and a whole
 *  `**` segment matches any number of segments. */

export function escapeRegExp(value: string): string {
  return value.replace(/[.+?^${}()|[\]\\/]/g, "\\$&");
}

/** Regex source of one segment; `*` stops at `separator`. */
export function globSegmentSource(segment: string, separator: "\\" | "/"): string {
  return segment
    .split("*")
    .map(escapeRegExp)
    .join(`[^${escapeRegExp(separator)}]*`);
}

/** The problem with a segment that uses `**` inside other text, or null. */
export function globSegmentProblem(segment: string): string | null {
  return segment.includes("**") && segment !== "**" ? "** must be a whole segment" : null;
}
