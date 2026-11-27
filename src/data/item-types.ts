import type { ItemTypeRecord } from "../item-type.ts";
import records from "./item-types.json" with { type: "json" };

/** The item type vocabulary (CC0, see LICENSE.md): every type with its
 *  standard identifiers — file extensions, Windows known folders, shell
 *  CLSIDs and canonical names, freedesktop icon names. */
export const ITEM_TYPES: readonly ItemTypeRecord[] = records;
