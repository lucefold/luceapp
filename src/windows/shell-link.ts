/**
 * Minimal, allocation-light reader for Windows Shell Link (`.lnk`) files
 * ([MS-SHLLINK]). App identity only needs a shortcut's identity — its target
 * path, its command-line arguments (launcher unwrapping), and its
 * AppUserModelID (Store apps, AppsFolder links) — so it reads the file bytes
 * directly instead of calling `IShellLinkW` through COM: no blocking call,
 * any process, fully unit-testable, and a malformed file can only ever yield
 * missing fields.
 *
 * Every offset is bounds-checked; the parser never throws on author data.
 */

/** What a shortcut points at, however it was read. */
export interface ShellLinkInfo {
  /** The best-effort target path (absolute when LinkInfo, the environment
   *  block, or the ID list carries one; else the RelativePath as stored), or
   *  the Shell parsing name (`::{CLSID}`) of a target that is a single shell
   *  folder with no file-system path: This PC, the Recycle Bin, Control Panel. */
  targetPath?: string | undefined;
  /** The RelativePath string data: the target relative to the `.lnk` file's
   *  folder (`..\Tools\app.exe`). */
  relativePath?: string | undefined;
  arguments?: string | undefined;
  /** AppUserModelID from the property store, or the AppsFolder item. */
  appUserModelId?: string | undefined;
}

const HEADER_SIZE = 0x4c;
const LINK_CLSID = [0x01, 0x14, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0xc0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46];

const HAS_LINK_TARGET_ID_LIST = 0x1;
const HAS_LINK_INFO = 0x2;
const HAS_NAME = 0x4;
const HAS_RELATIVE_PATH = 0x8;
const HAS_WORKING_DIR = 0x10;
const HAS_ARGUMENTS = 0x20;
const HAS_ICON_LOCATION = 0x40;
const IS_UNICODE = 0x80;

const ENVIRONMENT_VARIABLE_BLOCK = 0xa0000001;
const PROPERTY_STORE_BLOCK = 0xa0000009;

const PROPERTY_STORAGE_VERSION = 0x53505331;
/** {9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3} — PKEY_AppUserModel_ID format id. */
const APP_USER_MODEL_FORMAT_ID = [0x55, 0x28, 0x4c, 0x9f, 0x79, 0x9f, 0x39, 0x4b, 0xa8, 0xd0, 0xe1, 0xd4, 0x2d, 0xe1, 0xd5, 0xf3];
const APP_USER_MODEL_ID_PROPERTY = 5;
const VT_LPWSTR = 0x1f;

/** {4234D49B-0245-4DF3-B780-3893943456E1} — the shell AppsFolder CLSID. */
const APPS_FOLDER_CLSID = [0x9b, 0xd4, 0x34, 0x42, 0x45, 0x02, 0xf3, 0x4d, 0xb7, 0x80, 0x38, 0x93, 0x94, 0x34, 0x56, 0xe1];
const FILE_ENTRY_EXTENSION_SIGNATURE = 0xbeef0004;

/** Packaged app ids: `<Publisher.Name>_<13-char publisher hash>!<AppId>`. */
const PACKAGED_APP_ID_PATTERN = /[A-Za-z0-9][A-Za-z0-9.-]*_[a-z0-9]{13}![A-Za-z0-9][A-Za-z0-9._-]*/;

const MAX_STRING_CHARS = 32_767;

class Reader {
  readonly bytes: Uint8Array;
  readonly view: DataView;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  get length(): number {
    return this.bytes.byteLength;
  }
  has(offset: number, size: number): boolean {
    return offset >= 0 && size >= 0 && offset + size <= this.bytes.byteLength;
  }
  u16(offset: number): number | null {
    return this.has(offset, 2) ? this.view.getUint16(offset, true) : null;
  }
  u32(offset: number): number | null {
    return this.has(offset, 4) ? this.view.getUint32(offset, true) : null;
  }
  matches(offset: number, expected: readonly number[]): boolean {
    if (!this.has(offset, expected.length)) return false;
    return expected.every((value, index) => this.bytes[offset + index] === value);
  }
  /** NUL-terminated single-byte string (ASCII-safe; other bytes decode as
   *  windows-1252, which is what `TextDecoder("latin1")` is, because the ANSI
   *  code page that wrote them is unknowable here). */
  ansiz(offset: number, limit: number): string | null {
    if (!this.has(offset, 1)) return null;
    const end = Math.min(this.bytes.byteLength, offset + limit);
    let cursor = offset;
    while (cursor < end && this.bytes[cursor] !== 0) cursor += 1;
    return new TextDecoder("latin1").decode(this.bytes.subarray(offset, cursor));
  }
  /** NUL-terminated UTF-16LE string. */
  utf16z(offset: number, limit: number): string | null {
    if (!this.has(offset, 2)) return null;
    const end = Math.min(this.bytes.byteLength, offset + limit);
    let cursor = offset;
    while (cursor + 1 < end && (this.bytes[cursor] !== 0 || this.bytes[cursor + 1] !== 0)) cursor += 2;
    return new TextDecoder("utf-16le").decode(this.bytes.subarray(offset, cursor));
  }
  /** Fixed-length UTF-16LE string of `chars` code units. */
  utf16(offset: number, chars: number): string | null {
    if (!this.has(offset, chars * 2)) return null;
    return new TextDecoder("utf-16le").decode(this.bytes.subarray(offset, offset + chars * 2));
  }
}

/** True when the bytes start with a Shell Link header. */
export function isShellLink(bytes: Uint8Array): boolean {
  const reader = new Reader(bytes);
  return reader.u32(0) === HEADER_SIZE && reader.matches(4, LINK_CLSID);
}

/** Parses a `.lnk` file. Returns null when the bytes are not a shell link. */
export function parseShellLink(bytes: Uint8Array): ShellLinkInfo | null {
  const reader = new Reader(bytes);
  if (!isShellLink(bytes)) return null;
  const flags = reader.u32(20) ?? 0;
  let offset = HEADER_SIZE;

  let idListAppId: string | undefined;
  let idListPath: string | undefined;
  let shellFolder: string | undefined;
  if (flags & HAS_LINK_TARGET_ID_LIST) {
    const idListSize = reader.u16(offset);
    if (idListSize === null) return {};
    // Only AppsFolder links carry a packaged app id in their ID list; other
    // lists may embed unrelated ids (e.g. a previously used delegate item).
    if (containsBytes(reader, offset + 2, idListSize, APPS_FOLDER_CLSID)) {
      idListAppId = findPackagedAppId(reader, offset + 2, idListSize);
    }
    idListPath = readIdListPath(reader, offset + 2, idListSize) ?? undefined;
    shellFolder = readSingleShellFolder(reader, offset + 2, idListSize) ?? undefined;
    offset += 2 + idListSize;
  }

  let linkInfo: LinkInfoPath | null = null;
  if (flags & HAS_LINK_INFO) {
    // A malformed LinkInfo is skipped; the string data and extra blocks after it still count.
    const linkInfoSize = reader.u32(offset) ?? 0;
    if (linkInfoSize >= 0x1c) linkInfo = readLinkInfoPath(reader, offset, linkInfoSize);
    offset += Math.max(linkInfoSize, 4);
  }

  const unicode = (flags & IS_UNICODE) !== 0;
  const readStringData = (): string | undefined => {
    const count = reader.u16(offset);
    if (count === null) return undefined;
    const byteLength = unicode ? count * 2 : count;
    if (!reader.has(offset + 2, byteLength)) {
      offset = reader.length;
      return undefined;
    }
    const value = unicode
      ? reader.utf16(offset + 2, count)
      : new TextDecoder("latin1").decode(reader.bytes.subarray(offset + 2, offset + 2 + count));
    offset += 2 + byteLength;
    return value ?? undefined;
  };

  if (flags & HAS_NAME) readStringData();
  const relativePath = flags & HAS_RELATIVE_PATH ? readStringData() : undefined;
  if (flags & HAS_WORKING_DIR) readStringData();
  const args = flags & HAS_ARGUMENTS ? readStringData() : undefined;
  if (flags & HAS_ICON_LOCATION) readStringData();

  let environmentTarget: string | undefined;
  let propertyAppId: string | undefined;
  // ExtraData blocks until the terminal block (size < 4).
  for (let guard = 0; guard < 64; guard += 1) {
    const blockSize = reader.u32(offset);
    if (blockSize === null || blockSize < 8 || !reader.has(offset, blockSize)) break;
    const signature = reader.u32(offset + 4);
    if (signature === ENVIRONMENT_VARIABLE_BLOCK && blockSize >= 0x314) {
      const target = reader.utf16z(offset + 8 + 260, 520) || reader.ansiz(offset + 8, 260);
      if (target) environmentTarget = target;
    } else if (signature === PROPERTY_STORE_BLOCK) {
      propertyAppId = readPropertyStoreAppId(reader, offset + 8, blockSize - 8) ?? propertyAppId;
    }
    offset += blockSize;
  }

  const info: ShellLinkInfo = {};
  // Absolute Unicode sources first. An ANSI LinkInfo path holding non-ASCII
  // bytes was written in a code page this process cannot know, so after
  // them come the Unicode RelativePath (resolved against the `.lnk` folder by
  // `readItemEvidence`) and an ID list that does not start at a volume; the
  // undecodable ANSI path is the last resort.
  const ansiIsAscii = linkInfo !== null && linkInfo.unicode === false && isAscii(linkInfo.path);
  const idListIsAbsolute = idListPath !== undefined && /^[a-z]:\\/i.test(idListPath);
  const targetPath =
    (linkInfo?.unicode ? linkInfo.path : undefined) ??
    environmentTarget ??
    (ansiIsAscii ? linkInfo?.path : undefined) ??
    (idListIsAbsolute ? idListPath : undefined) ??
    relativePath ??
    idListPath ??
    linkInfo?.path ??
    shellFolder;
  if (targetPath !== undefined && targetPath.length > 0) info.targetPath = targetPath;
  if (relativePath !== undefined && relativePath.length > 0) info.relativePath = relativePath;
  if (args !== undefined && args.length > 0) info.arguments = args;
  return finish(info, propertyAppId ?? idListAppId);
}

const APPS_FOLDER_CLSID_TEXT = "{4234D49B-0245-4DF3-B780-3893943456E1}";
/** Shell item type of a root folder item: size(2) type(1) sort index(1) CLSID(16). */
const ROOT_FOLDER_ITEM = 0x1f;

/** `::{CLSID}` when the ID list is exactly one root folder item (not
 *  AppsFolder, whose items carry an AUMID instead). A deeper list (an applet
 *  inside Control Panel, a device inside This PC) is not the folder itself. */
function readSingleShellFolder(reader: Reader, start: number, size: number): string | null {
  const itemSize = reader.u16(start);
  if (itemSize === null || itemSize < 20 || itemSize + 2 > size || reader.bytes[start + 2] !== ROOT_FOLDER_ITEM) return null;
  if (reader.u16(start + itemSize) !== 0) return null;
  const clsid = readGuid(reader, start + 4);
  return clsid === null || clsid === APPS_FOLDER_CLSID_TEXT ? null : `::${clsid}`;
}

/** A little-endian GUID as `{XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX}`. */
function readGuid(reader: Reader, offset: number): string | null {
  const data1 = reader.u32(offset);
  const data2 = reader.u16(offset + 4);
  const data3 = reader.u16(offset + 6);
  if (data1 === null || data2 === null || data3 === null || !reader.has(offset + 8, 8)) return null;
  const hex = (value: number, digits: number): string => value.toString(16).padStart(digits, "0");
  const tail = [...reader.bytes.subarray(offset + 8, offset + 16)].map((byte) => hex(byte, 2)).join("");
  return `{${hex(data1, 8)}-${hex(data2, 4)}-${hex(data3, 4)}-${tail.slice(0, 4)}-${tail.slice(4)}}`.toUpperCase();
}

function finish(info: ShellLinkInfo, appUserModelId: string | undefined): ShellLinkInfo {
  if (appUserModelId !== undefined && appUserModelId.length > 0) info.appUserModelId = appUserModelId;
  return info;
}

interface LinkInfoPath {
  path: string;
  /** True when both path parts came from the Unicode fields. */
  unicode: boolean;
}

function isAscii(value: string): boolean {
  return [...value].every((character) => character.charCodeAt(0) < 0x80);
}

function containsBytes(reader: Reader, start: number, size: number, needle: readonly number[]): boolean {
  const end = Math.min(reader.length, start + size) - needle.length;
  for (let cursor = Math.max(0, start); cursor <= end; cursor += 1) {
    if (reader.matches(cursor, needle)) return true;
  }
  return false;
}

/**
 * Rebuilds a file-system path from the shell item ID list: a volume item
 * (`C:\`) followed by file-entry items, whose long Unicode names live in
 * their 0xBEEF0004 extension block. Links whose list does not start at a
 * volume still yield the final item's name, which is all the matcher needs.
 */
function readIdListPath(reader: Reader, start: number, size: number): string | null {
  const end = start + size;
  let cursor = start;
  let volume: string | null = null;
  const names: string[] = [];
  for (let guard = 0; guard < 64; guard += 1) {
    const itemSize = reader.u16(cursor);
    if (itemSize === null || itemSize === 0 || itemSize < 3 || cursor + itemSize > end) break;
    const type = reader.bytes[cursor + 2] ?? 0;
    if ((type & 0x70) === 0x20) {
      const drive = reader.ansiz(cursor + 3, Math.min(itemSize - 3, 4));
      if (drive && /^[A-Za-z]:\\?$/.test(drive)) volume = drive.endsWith("\\") ? drive : `${drive}\\`;
    } else if ((type & 0x70) === 0x30) {
      const name = readFileEntryLongName(reader, cursor, itemSize);
      if (name) names.push(name);
    }
    cursor += itemSize;
  }
  if (names.length === 0) return null;
  return volume ? `${volume}${names.join("\\")}` : names.join("\\");
}

function readFileEntryLongName(reader: Reader, itemStart: number, itemSize: number): string | null {
  const itemEnd = itemStart + itemSize;
  const type = reader.bytes[itemStart + 2] ?? 0;
  // The 0xBEEF0004 extension block holds the long Unicode name. Locate it by
  // signature (size(2) version(2) signature(4)) rather than by skipping the
  // primary name, whose encoding depends on the item flags.
  for (let cursor = itemStart + 14; cursor + 8 <= itemEnd; cursor += 2) {
    if (reader.u32(cursor + 4) !== FILE_ENTRY_EXTENSION_SIGNATURE) continue;
    const blockSize = reader.u16(cursor);
    const version = reader.u16(cursor + 2);
    if (blockSize === null || version === null || blockSize < 8 || cursor + blockSize > itemEnd) continue;
    const nameOffset = version >= 9 ? 46 : version >= 8 ? 42 : version >= 7 ? 38 : version >= 3 ? 20 : -1;
    if (nameOffset < 0 || nameOffset >= blockSize) return null;
    const name = reader.utf16z(cursor + nameOffset, blockSize - nameOffset);
    return name && name.length > 0 ? name : null;
  }
  // No extension block: the primary name is UTF-16 when flag 0x04 is set.
  const primary = type & 0x04 ? reader.utf16z(itemStart + 14, itemSize - 14) : reader.ansiz(itemStart + 14, itemSize - 14);
  return primary && primary.length > 0 ? primary : null;
}

function readLinkInfoPath(reader: Reader, start: number, size: number): LinkInfoPath | null {
  const headerSize = reader.u32(start + 4);
  const linkInfoFlags = reader.u32(start + 8);
  if (headerSize === null || linkInfoFlags === null) return null;
  const limit = start + size;
  const field = (fieldOffset: number): number | null => {
    const value = reader.u32(start + fieldOffset);
    return value === null || value === 0 || start + value >= limit ? null : start + value;
  };

  const suffixUnicode = headerSize >= 0x24 ? field(0x20) : null;
  let unicode = headerSize >= 0x24;
  const suffix = suffixUnicode !== null ? reader.utf16z(suffixUnicode, limit - suffixUnicode) : (() => {
    const at = field(0x18);
    return at === null ? "" : reader.ansiz(at, limit - at);
  })();

  if (linkInfoFlags & 0x1) {
    const baseUnicode = headerSize >= 0x24 ? field(0x1c) : null;
    if (baseUnicode === null) unicode = false;
    const base = baseUnicode !== null ? reader.utf16z(baseUnicode, limit - baseUnicode) : (() => {
      const at = field(0x10);
      return at === null ? null : reader.ansiz(at, limit - at);
    })();
    if (base) return { path: joinPath(base, suffix ?? ""), unicode };
  }
  if (linkInfoFlags & 0x2) {
    const networkStart = field(0x14);
    if (networkStart !== null) {
      const netNameOffset = reader.u32(networkStart + 8);
      if (netNameOffset !== null) {
        const unicodeNameOffset = netNameOffset > 0x14 ? reader.u32(networkStart + 0x14) : null;
        const unicodeName = unicodeNameOffset !== null && unicodeNameOffset > 0;
        const netName = unicodeName
          ? reader.utf16z(networkStart + unicodeNameOffset, limit - networkStart - unicodeNameOffset)
          : reader.ansiz(networkStart + netNameOffset, limit - networkStart - netNameOffset);
        if (netName) return { path: joinPath(netName, suffix ?? ""), unicode: unicode && unicodeName };
      }
    }
  }
  return null;
}

function joinPath(base: string, suffix: string): string {
  if (suffix.length === 0) return base;
  return base.endsWith("\\") ? `${base}${suffix}` : `${base}\\${suffix}`;
}

function readPropertyStoreAppId(reader: Reader, start: number, size: number): string | null {
  const end = start + size;
  let storage = start;
  for (let guard = 0; guard < 32 && storage + 24 <= end; guard += 1) {
    const storageSize = reader.u32(storage);
    if (storageSize === null || storageSize === 0) break;
    if (storageSize < 24 || storage + storageSize > end) break;
    if (reader.u32(storage + 4) === PROPERTY_STORAGE_VERSION && reader.matches(storage + 8, APP_USER_MODEL_FORMAT_ID)) {
      let value = storage + 24;
      const storageEnd = storage + storageSize;
      for (let inner = 0; inner < 256 && value + 4 <= storageEnd; inner += 1) {
        const valueSize = reader.u32(value);
        if (valueSize === null || valueSize === 0 || value + valueSize > storageEnd) break;
        const id = reader.u32(value + 4);
        const type = reader.u16(value + 9);
        if (id === APP_USER_MODEL_ID_PROPERTY && type === VT_LPWSTR) {
          const chars = reader.u32(value + 13);
          if (chars !== null && chars > 0 && chars <= MAX_STRING_CHARS) {
            const text = reader.utf16(value + 17, chars);
            if (text) return text.replace(/\0+$/, "");
          }
        }
        value += valueSize;
      }
    }
    storage += storageSize;
  }
  return null;
}

/** AppsFolder shortcuts carry the packaged app id as a UTF-16 string inside
 *  their shell item ID list; scan for the package-family-name shape. */
function findPackagedAppId(reader: Reader, start: number, size: number): string | undefined {
  if (!reader.has(start, size) || size < 32) return undefined;
  for (const alignment of [0, 1]) {
    const from = start + alignment;
    const usable = (size - alignment) & ~1;
    const text = new TextDecoder("utf-16le").decode(reader.bytes.subarray(from, from + usable));
    const match = PACKAGED_APP_ID_PATTERN.exec(text);
    if (match) return match[0];
  }
  return undefined;
}
