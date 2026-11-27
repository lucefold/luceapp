import type { IosEntry } from "../model.ts";
import entries from "./sources/ios.json" with { type: "json" };

/** The `ios` source: App Store ids (CC0, see LICENSE.md). */
export const IOS: readonly IosEntry[] = entries;
