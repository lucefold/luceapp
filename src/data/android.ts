import type { AndroidEntry } from "../model.ts";
import entries from "./sources/android.json" with { type: "json" };

/** The `android` source: Android package names (CC0, see LICENSE.md). */
// JSON infers `relation` as string; the dataset test validates every value.
export const ANDROID = entries as readonly AndroidEntry[];
