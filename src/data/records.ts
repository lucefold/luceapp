import type { AppRecord } from "../record.ts";
import records from "./records.json" with { type: "json" };

/**
 * The reviewed dataset, `records.json` (CC0, see LICENSE.md). Its rules and
 * provenance values are documented in docs/maintenance.md; the package tests
 * validate it with `validateAppRecords`.
 */
export const APP_RECORDS: readonly AppRecord[] = records;
