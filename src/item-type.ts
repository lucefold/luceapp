import { ITEM_TYPES } from "./data/item-types.ts";
import { PROGRAM_FILE_PATTERN } from "./keys.ts";

/**
 * Item types: what kind of thing an item is when it is not (only) a product —
 * a folder, a known folder, a shell location, a drive, a file of some kind, a
 * web address — so a consumer can name, theme, or group every item on a
 * desktop, not just software (README, "Item types").
 *
 * A type id is lowercase segments joined by `/` (`folder/downloads`), each
 * segment letters, digits, and inner `-`; a type's parent is its prefix and
 * consumers fall back along that lineage. The vocabulary is closed and part
 * of the protocol (`src/data/item-types.json`); a published type is never
 * removed or renamed.
 */
export type ItemType = string;

const ITEM_TYPE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*){0,3}$/;

/** True for a well-formed type id: the grammar only, not whether the
 *  vocabulary has it (`itemTypeRecord` answers that). */
export function isItemType(value: string): boolean {
  return ITEM_TYPE_PATTERN.test(value);
}

/** One vocabulary entry with the standard identifiers that recognize it. */
export interface ItemTypeRecord {
  readonly type: ItemType;
  /** English display name. */
  readonly name: string;
  /** The freedesktop Icon Naming Specification name that draws it. */
  readonly freedesktop?: string;
  /** File extensions (lowercase, no dot) of a `file/…` type. */
  readonly extensions?: readonly string[];
  readonly windows?: {
    /** KNOWNFOLDERID GUIDs (`{…}`, uppercase) of the folder or location. */
    readonly knownFolders?: readonly string[];
    /** Shell namespace CLSIDs (`::{…}` targets, shortcut ID lists). */
    readonly clsids?: readonly string[];
    /** Known folder canonical names (`shell:<Name>`). */
    readonly shellNames?: readonly string[];
    /** Default folder paths with `%Variable%` references, for callers that
     *  cannot ask Windows for the known folder path. */
    readonly paths?: readonly string[];
  };
}

const RECORDS = new Map(ITEM_TYPES.map((record) => [record.type, record]));
const BY_EXTENSION = new Map(ITEM_TYPES.flatMap((record) => (record.extensions ?? []).map((extension) => [extension, record.type] as const)));

/** The vocabulary entry of a type, or undefined for an unknown type. */
export function itemTypeRecord(type: ItemType): ItemTypeRecord | undefined {
  return RECORDS.get(type);
}

/** The type and its ancestors, most specific first
 *  (`folder/downloads` → `["folder/downloads", "folder"]`). */
export function itemTypeLineage(type: ItemType): ItemType[] {
  const segments = type.split("/");
  return segments.map((_, index) => segments.slice(0, segments.length - index).join("/"));
}

/** The type of a file by its extension (with or without the dot, any case):
 *  `program` for a program file (`.exe`, `.msc`, `.cpl`), else its `file/…`
 *  category, or `file` when the vocabulary has none. */
export function itemTypeOfExtension(extension: string): ItemType {
  const dotted = `.${extension.trim().replace(/^\./, "")}`;
  if (PROGRAM_FILE_PATTERN.test(dotted)) return "program";
  return BY_EXTENSION.get(dotted.slice(1).toLowerCase()) ?? "file";
}
