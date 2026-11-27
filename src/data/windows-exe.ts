import type { WindowsExeEntry } from "../model.ts";
import entries from "./sources/windows-exe.json" with { type: "json" };

/** The `windows-exe` source: Windows executables, with optional PE version and path conditions (CC0, see LICENSE.md). */
export const WINDOWS_EXE: readonly WindowsExeEntry[] = entries;
