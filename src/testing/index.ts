/**
 * Test support: writes synthetic [MS-SHLLINK] shortcut bytes with exactly the
 * structures `parseShellLink` reads (Unicode or ANSI LinkInfo, shell item ID
 * list with long names or a root shell folder, relative path, arguments,
 * AppUserModelID property store).
 */

const LINK_CLSID = [0x01, 0x14, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0xc0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46];
const AUMID_FORMAT_ID = [0x55, 0x28, 0x4c, 0x9f, 0x79, 0x9f, 0x39, 0x4b, 0xa8, 0xd0, 0xe1, 0xd4, 0x2d, 0xe1, 0xd5, 0xf3];

function concat(...parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

const setU32 = (bytes: Uint8Array, offset: number, value: number) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(offset, value >>> 0, true);
const u16 = (value: number) => {
  const bytes = new Uint8Array(2);
  new DataView(bytes.buffer).setUint16(0, value, true);
  return bytes;
};
const u32 = (value: number) => {
  const bytes = new Uint8Array(4);
  setU32(bytes, 0, value);
  return bytes;
};
const utf16 = (value: string) => {
  const bytes = new Uint8Array(value.length * 2);
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    bytes[index * 2] = code & 0xff;
    bytes[index * 2 + 1] = code >> 8;
  }
  return bytes;
};
const latin1 = (value: string) => Uint8Array.from(value, (character) => character.charCodeAt(0) & 0xff);
const utf16z = (value: string) => utf16(`${value}\0`);
const ansiz = (value: string) => latin1(`${value}\0`);
const stringData = (value: string) => concat(u16(value.length), utf16(value));

function linkInfo(path: string, options: { unicode: boolean }): Uint8Array {
  const headerSize = options.unicode ? 0x24 : 0x1c;
  const volumeId = concat(u32(0x11), u32(3), u32(0x1234), u32(0x10), new Uint8Array(1));
  const baseAnsi = ansiz(options.unicode ? path.replace(/[^\x20-\x7e]/g, "?") : path);
  const suffixAnsi = ansiz("");
  const baseUnicode = utf16z(path);
  const suffixUnicode = utf16z("");
  const volumeOffset = headerSize;
  const baseOffset = volumeOffset + volumeId.length;
  const suffixOffset = baseOffset + baseAnsi.length;
  const baseUnicodeOffset = suffixOffset + suffixAnsi.length;
  const suffixUnicodeOffset = baseUnicodeOffset + baseUnicode.length;
  const body = options.unicode
    ? concat(volumeId, baseAnsi, suffixAnsi, baseUnicode, suffixUnicode)
    : concat(volumeId, baseAnsi, suffixAnsi);
  const header = concat(
    u32(headerSize + body.length),
    u32(headerSize),
    u32(1),
    u32(volumeOffset),
    u32(baseOffset),
    u32(0),
    u32(suffixOffset),
    ...(options.unicode ? [u32(baseUnicodeOffset), u32(suffixUnicodeOffset)] : [])
  );
  return concat(header, body);
}

function fileEntryItem(longName: string): Uint8Array {
  const head = concat(Uint8Array.of(0x32, 0x00), u32(0), u32(0), u16(0x20), ansiz("X~1.EXE"));
  const padded = (head.length + 2) % 2 === 1 ? concat(head, new Uint8Array(1)) : head;
  const name = utf16z(longName);
  const extension = concat(u16(46 + name.length + 2), u16(9), u32(0xbeef0004), new Uint8Array(46 - 8), name, u16(0));
  const item = concat(padded, extension);
  return concat(u16(item.length + 2), item);
}

function volumeItem(drive: string): Uint8Array {
  const data = concat(Uint8Array.of(0x2f), latin1(drive.padEnd(22, "\0")));
  return concat(u16(data.length + 2), data);
}

/** A root folder item (type 0x1F) naming a shell folder by CLSID (`{…}`).
 *  The GUID bytes are built here, not with the parser's `guidBytes`, so a
 *  byte-order bug in the parser cannot hide behind the same bug in its fixture. */
function rootFolderItem(clsid: string): Uint8Array {
  const bytes = Uint8Array.from(clsid.replace(/[{}-]/g, "").match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
  const guid = concat(bytes.slice(0, 4).reverse(), bytes.slice(4, 6).reverse(), bytes.slice(6, 8).reverse(), bytes.slice(8));
  const data = concat(Uint8Array.of(0x1f, 0x50), guid);
  return concat(u16(data.length + 2), data);
}

function propertyStore(appId: string): Uint8Array {
  const rawValue = concat(u32(0), u32(5), new Uint8Array(1), u16(0x1f), u16(0), u32(appId.length + 1), utf16z(appId));
  const value = concat(rawValue, new Uint8Array((4 - (rawValue.length % 4)) % 4));
  setU32(value, 0, value.length);
  const storageBody = concat(u32(0x53505331), Uint8Array.from(AUMID_FORMAT_ID), value, u32(0));
  const storage = concat(u32(storageBody.length + 4), storageBody);
  const block = concat(u32(0xa0000009), storage, u32(0));
  return concat(u32(block.length + 4), block);
}

export interface ShellLinkFixture {
  target?: string;
  ansiTarget?: boolean;
  relativePath?: string;
  args?: string;
  appId?: string;
  idList?: { drive: string; names: string[] };
  /** An ID list that is a single root shell folder (`{…}` CLSID). */
  shellFolder?: string;
}

/** The bytes of a `.lnk` file with the given parts. */
export function buildShellLink(options: ShellLinkFixture): Uint8Array {
  let flags = 0x80;
  if (options.idList || options.shellFolder) flags |= 0x1;
  if (options.target) flags |= 0x2;
  if (options.relativePath) flags |= 0x8;
  if (options.args) flags |= 0x20;
  const header = new Uint8Array(0x4c);
  setU32(header, 0, 0x4c);
  header.set(LINK_CLSID, 4);
  setU32(header, 20, flags);
  const parts: Uint8Array[] = [header];
  if (options.idList) {
    const items = concat(volumeItem(options.idList.drive), ...options.idList.names.map(fileEntryItem), u16(0));
    parts.push(u16(items.length), items);
  } else if (options.shellFolder) {
    const items = concat(rootFolderItem(options.shellFolder), u16(0));
    parts.push(u16(items.length), items);
  }
  if (options.target) parts.push(linkInfo(options.target, { unicode: options.ansiTarget !== true }));
  if (options.relativePath) parts.push(stringData(options.relativePath));
  if (options.args) parts.push(stringData(options.args));
  if (options.appId) parts.push(propertyStore(options.appId));
  parts.push(u32(0));
  return concat(...parts);
}
