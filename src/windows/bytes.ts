/**
 * Bounds-checked little-endian reads over a byte buffer, shared by the
 * shortcut and PE readers: every read outside the bytes yields null, so a
 * malformed file can only ever produce missing fields.
 */
export class ByteReader {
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
  /** Single-byte text of `byteLength` bytes. ASCII-safe; other bytes decode
   *  as windows-1252, which is what `TextDecoder("latin1")` is, because the
   *  ANSI code page that wrote them is unknowable here. */
  ansi(offset: number, byteLength: number): string | null {
    if (!this.has(offset, byteLength)) return null;
    return new TextDecoder("latin1").decode(this.bytes.subarray(offset, offset + byteLength));
  }
  /** NUL-terminated single-byte string within `limit` bytes (see `ansi`). */
  ansiz(offset: number, limit: number): string | null {
    if (!this.has(offset, 1)) return null;
    const end = Math.min(this.bytes.byteLength, offset + limit);
    let cursor = offset;
    while (cursor < end && this.bytes[cursor] !== 0) cursor += 1;
    return new TextDecoder("latin1").decode(this.bytes.subarray(offset, cursor));
  }
  /** NUL-terminated UTF-16LE string within `limit` bytes; the terminator
   *  ends `2 * text.length + 2` bytes after `offset`. */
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
  /** A little-endian GUID as `{XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX}`. */
  guid(offset: number): string | null {
    const data1 = this.u32(offset);
    const data2 = this.u16(offset + 4);
    const data3 = this.u16(offset + 6);
    if (data1 === null || data2 === null || data3 === null || !this.has(offset + 8, 8)) return null;
    const hex = (value: number, digits: number): string => value.toString(16).padStart(digits, "0");
    const tail = [...this.bytes.subarray(offset + 8, offset + 16)].map((byte) => hex(byte, 2)).join("");
    return `{${hex(data1, 8)}-${hex(data2, 4)}-${hex(data3, 4)}-${tail.slice(0, 4)}-${tail.slice(4)}}`.toUpperCase();
  }
}

/** The 16 bytes of a GUID written `{XXXXXXXX-…}`, in the little-endian
 *  layout Windows stores it in. */
export function guidBytes(guid: string): number[] {
  const bytes = (guid.replace(/[{}-]/g, "").match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16));
  return [...bytes.slice(0, 4).reverse(), ...bytes.slice(4, 6).reverse(), ...bytes.slice(6, 8).reverse(), ...bytes.slice(8)];
}
