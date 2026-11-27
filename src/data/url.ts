import type { UrlEntry } from "../model.ts";
import entries from "./sources/url.json" with { type: "json" };

/** The `url` source: launcher URI and web address patterns (CC0, see LICENSE.md). */
export const URLS: readonly UrlEntry[] = entries;
