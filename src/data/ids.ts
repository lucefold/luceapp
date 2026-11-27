import type { AppIdentity } from "../model.ts";
import entries from "./ids.json" with { type: "json" };

/** The identity registry (CC0, see LICENSE.md). */
export const APP_IDS: readonly AppIdentity[] = entries;
