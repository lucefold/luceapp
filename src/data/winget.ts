import type { WingetEntry } from "../model.ts";
import entries from "./sources/winget.json" with { type: "json" };

/** The `winget` source: winget package ids (CC0, see LICENSE.md). */
export const WINGET: readonly WingetEntry[] = entries;
