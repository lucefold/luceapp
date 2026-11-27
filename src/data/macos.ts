import type { MacosEntry } from "../model.ts";
import entries from "./sources/macos.json" with { type: "json" };

/** The `macos` source: Mac bundle ids (CC0, see LICENSE.md). */
export const MACOS: readonly MacosEntry[] = entries;
