/**
 * Reader for the version resource of a Windows program (PE `RT_VERSION`,
 * `VS_VERSIONINFO`): the vendor's own CompanyName, ProductName,
 * FileDescription, and OriginalFilename (which survives renaming the file).
 * It reads through a random-access source, touching only the headers, the
 * resource directory, and the version block, so a 200 MB program costs a few
 * small reads. Every offset is bounds-checked; malformed files yield null.
 */

/** Random access to a file's bytes. */
export interface RandomAccessFile {
  readonly size: number;
  /** Up to `length` bytes at `offset` (fewer at the end of the file). */
  read(offset: number, length: number): Promise<Uint8Array>;
}

export interface PeVersionInfo {
  companyName?: string;
  productName?: string;
  fileDescription?: string;
  originalFilename?: string;
  internalName?: string;
  productVersion?: string;
  fileVersion?: string;
}

const RT_VERSION = 16;
const MAX_HEADER_OFFSET = 16 * 1024 * 1024;
const MAX_SECTIONS = 96;
const MAX_DIRECTORY_ENTRIES = 4096;
const MAX_VERSION_BYTES = 256 * 1024;

const FIELDS: Readonly<Record<string, keyof PeVersionInfo>> = {
  companyname: "companyName",
  productname: "productName",
  filedescription: "fileDescription",
  originalfilename: "originalFilename",
  internalname: "internalName",
  productversion: "productVersion",
  fileversion: "fileVersion"
};

class Bytes {
  readonly bytes: Uint8Array;
  readonly view: DataView;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  u16(offset: number): number | null {
    return offset >= 0 && offset + 2 <= this.bytes.byteLength ? this.view.getUint16(offset, true) : null;
  }
  u32(offset: number): number | null {
    return offset >= 0 && offset + 4 <= this.bytes.byteLength ? this.view.getUint32(offset, true) : null;
  }
  /** NUL-terminated UTF-16LE text in [offset, end). */
  utf16z(offset: number, end: number): { text: string; next: number } {
    const limit = Math.min(end, this.bytes.byteLength);
    let cursor = offset;
    while (cursor + 1 < limit && (this.bytes[cursor] !== 0 || this.bytes[cursor + 1] !== 0)) cursor += 2;
    const text = new TextDecoder("utf-16le").decode(this.bytes.subarray(offset, Math.max(offset, cursor)));
    return { text, next: cursor + 2 };
  }
}

interface Section {
  virtualAddress: number;
  virtualSize: number;
  rawOffset: number;
  rawSize: number;
}

async function readAt(file: RandomAccessFile, offset: number, length: number): Promise<Bytes | null> {
  if (offset < 0 || length <= 0 || offset >= file.size) return null;
  return new Bytes(await file.read(offset, Math.min(length, file.size - offset)));
}

/** Reads the version strings of a PE file; null when it has none. */
export async function readPeVersionInfo(file: RandomAccessFile): Promise<PeVersionInfo | null> {
  const dos = await readAt(file, 0, 0x40);
  if (!dos || dos.u16(0) !== 0x5a4d) return null;
  const ntOffset = dos.u32(0x3c);
  if (ntOffset === null || ntOffset > MAX_HEADER_OFFSET) return null;

  const coff = await readAt(file, ntOffset, 24);
  if (!coff || coff.u32(0) !== 0x00004550) return null;
  const sectionCount = Math.min(coff.u16(6) ?? 0, MAX_SECTIONS);
  const optionalSize = coff.u16(20) ?? 0;
  const optional = await readAt(file, ntOffset + 24, optionalSize);
  if (!optional) return null;
  const magic = optional.u16(0);
  const directoryCountOffset = magic === 0x20b ? 108 : magic === 0x10b ? 92 : -1;
  if (directoryCountOffset < 0 || (optional.u32(directoryCountOffset) ?? 0) <= 2) return null;
  const resourceRva = optional.u32(directoryCountOffset + 4 + 2 * 8);
  if (!resourceRva) return null;

  const sectionTable = await readAt(file, ntOffset + 24 + optionalSize, sectionCount * 40);
  if (!sectionTable) return null;
  const sections: Section[] = [];
  for (let index = 0; index < sectionCount; index += 1) {
    const base = index * 40;
    const virtualSize = sectionTable.u32(base + 8);
    const virtualAddress = sectionTable.u32(base + 12);
    const rawSize = sectionTable.u32(base + 16);
    const rawOffset = sectionTable.u32(base + 20);
    if (virtualSize === null || virtualAddress === null || rawSize === null || rawOffset === null) break;
    sections.push({ virtualAddress, virtualSize, rawOffset, rawSize });
  }
  const fileOffset = (rva: number): number | null => {
    for (const section of sections) {
      const extent = Math.max(section.virtualSize, section.rawSize);
      if (rva >= section.virtualAddress && rva < section.virtualAddress + extent) {
        const delta = rva - section.virtualAddress;
        return delta < section.rawSize ? section.rawOffset + delta : null;
      }
    }
    return null;
  };

  const resourceBase = fileOffset(resourceRva);
  if (resourceBase === null) return null;

  /** The entries of the resource directory at `offset` (from the resource base). */
  const directory = async (offset: number): Promise<{ id: number | null; target: number; isDirectory: boolean }[]> => {
    const header = await readAt(file, resourceBase + offset, 16);
    if (!header) return [];
    const count = Math.min((header.u16(12) ?? 0) + (header.u16(14) ?? 0), MAX_DIRECTORY_ENTRIES);
    const table = await readAt(file, resourceBase + offset + 16, count * 8);
    if (!table) return [];
    const entries: { id: number | null; target: number; isDirectory: boolean }[] = [];
    for (let index = 0; index < count; index += 1) {
      const name = table.u32(index * 8);
      const target = table.u32(index * 8 + 4);
      if (name === null || target === null) break;
      entries.push({ id: name & 0x80000000 ? null : name, target: target & 0x7fffffff, isDirectory: (target & 0x80000000) !== 0 });
    }
    return entries;
  };

  const versionType = (await directory(0)).find((entry) => entry.id === RT_VERSION && entry.isDirectory);
  if (!versionType) return null;
  const versionName = (await directory(versionType.target)).find((entry) => entry.isDirectory);
  if (!versionName) return null;
  const language = (await directory(versionName.target)).find((entry) => !entry.isDirectory);
  if (!language) return null;
  const dataEntry = await readAt(file, resourceBase + language.target, 16);
  const dataRva = dataEntry?.u32(0);
  const dataSize = dataEntry?.u32(4);
  if (!dataRva || !dataSize) return null;
  const dataOffset = fileOffset(dataRva);
  if (dataOffset === null) return null;
  const data = await readAt(file, dataOffset, Math.min(dataSize, MAX_VERSION_BYTES));
  return data ? parseVersionBlock(data) : null;
}

interface VersionBlock {
  key: string;
  childrenStart: number;
  valueStart: number;
  end: number;
}

const align4 = (value: number) => (value + 3) & ~3;

function readBlock(data: Bytes, offset: number, limit: number): VersionBlock | null {
  const length = data.u16(offset);
  const valueLength = data.u16(offset + 2);
  const type = data.u16(offset + 4);
  if (length === null || valueLength === null || type === null || length < 6) return null;
  const end = Math.min(offset + length, limit);
  const { text: key, next } = data.utf16z(offset + 6, end);
  const valueStart = align4(next);
  const valueBytes = type === 1 ? valueLength * 2 : valueLength;
  return { key, valueStart, childrenStart: align4(valueStart + valueBytes), end };
}

function children(data: Bytes, parent: VersionBlock): VersionBlock[] {
  const result: VersionBlock[] = [];
  let cursor = parent.childrenStart;
  for (let guard = 0; guard < 512 && cursor + 6 <= parent.end; guard += 1) {
    const child = readBlock(data, cursor, parent.end);
    if (!child || child.end <= cursor) break;
    result.push(child);
    cursor = align4(child.end);
  }
  return result;
}

/** Parses a `VS_VERSIONINFO` block; prefers the US English string table. */
function parseVersionBlock(data: Bytes): PeVersionInfo | null {
  const root = readBlock(data, 0, data.bytes.byteLength);
  if (!root || root.key !== "VS_VERSION_INFO") return null;
  const tables = children(data, root)
    .filter((block) => block.key === "StringFileInfo")
    .flatMap((block) => children(data, block));
  const table = tables.find((block) => block.key.toLowerCase().startsWith("0409")) ?? tables[0];
  if (!table) return null;
  const info: PeVersionInfo = {};
  for (const entry of children(data, table)) {
    const field = FIELDS[entry.key.toLowerCase()];
    if (field === undefined) continue;
    const value = data.utf16z(entry.valueStart, entry.end).text.trim();
    if (value.length > 0) info[field] = value;
  }
  return Object.keys(info).length > 0 ? info : null;
}
