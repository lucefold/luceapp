import type { SteamEntry } from "../model.ts";
import entries from "./sources/steam.json" with { type: "json" };

/** The `steam` source: Steam app ids, recognized from `steam://` launch URLs (CC0, see LICENSE.md). */
export const STEAM: readonly SteamEntry[] = entries;
