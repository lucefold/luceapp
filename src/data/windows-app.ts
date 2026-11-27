import type { WindowsAppEntry } from "../model.ts";
import entries from "./sources/windows-app.json" with { type: "json" };

/** The `windows-app` source: Win32 AppUserModelIDs and package family names (CC0, see LICENSE.md). */
export const WINDOWS_APP: readonly WindowsAppEntry[] = entries;
