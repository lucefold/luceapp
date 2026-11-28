import { describe, expect, it } from "vitest";
import { peVersionStrings, readPeVersionInfo, withProgramVersion, type RandomAccessFile } from "../src/windows/index.ts";

const utf16z = (value: string) => new Uint8Array(Buffer.from(`${value}\0`, "utf16le"));
const pad4 = (bytes: Uint8Array) => {
  const padded = new Uint8Array((bytes.length + 3) & ~3);
  padded.set(bytes);
  return padded;
};
const concat = (...parts: Uint8Array[]) => {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
};

/** One VS_VERSIONINFO-family block, padded to 4. */
function block(key: string, type: 0 | 1, value: Uint8Array, valueLength: number, children: Uint8Array[] = []): Uint8Array {
  const header = pad4(concat(new Uint8Array(6), utf16z(key)));
  const body = children.length > 0 ? concat(header, pad4(value), ...children) : concat(header, value);
  const view = new DataView(body.buffer);
  view.setUint16(0, body.length, true);
  view.setUint16(2, valueLength, true);
  view.setUint16(4, type, true);
  return pad4(body);
}

function versionResource(strings: Record<string, string>, tableKey = "040904b0"): Uint8Array {
  const entries = Object.entries(strings).map(([key, value]) => block(key, 1, utf16z(value), value.length + 1));
  const table = block(tableKey, 1, new Uint8Array(), 0, entries);
  const stringFileInfo = block("StringFileInfo", 1, new Uint8Array(), 0, [table]);
  const fixed = new Uint8Array(52);
  new DataView(fixed.buffer).setUint32(0, 0xfeef04bd, true);
  return block("VS_VERSION_INFO", 0, fixed, fixed.length, [stringFileInfo]);
}

/** A minimal PE32+ file with one `.rsrc` section holding the version resource. */
function peWithVersion(version: Uint8Array | null): Uint8Array {
  const file = new Uint8Array(0x200 + 0x58 + (version?.length ?? 0));
  const view = new DataView(file.buffer);
  view.setUint16(0, 0x5a4d, true);
  view.setUint32(0x3c, 0x40, true);
  view.setUint32(0x40, 0x00004550, true);
  view.setUint16(0x46, 1, true);
  view.setUint16(0x54, 240, true);
  const optional = 0x58;
  view.setUint16(optional, 0x20b, true);
  view.setUint32(optional + 108, 16, true);
  view.setUint32(optional + 112 + 16, 0x1000, true);
  view.setUint32(optional + 112 + 20, file.length - 0x200, true);
  const section = optional + 240;
  file.set(new TextEncoder().encode(".rsrc"), section);
  view.setUint32(section + 8, file.length - 0x200, true);
  view.setUint32(section + 12, 0x1000, true);
  view.setUint32(section + 16, file.length - 0x200, true);
  view.setUint32(section + 20, 0x200, true);
  const resources = 0x200;
  const directory = (offset: number, id: number, target: number) => {
    view.setUint16(resources + offset + 14, 1, true);
    view.setUint32(resources + offset + 16, id, true);
    view.setUint32(resources + offset + 20, target, true);
  };
  directory(0x00, version ? 16 : 3, 0x80000018);
  directory(0x18, 1, 0x80000030);
  directory(0x30, 0x409, 0x48);
  view.setUint32(resources + 0x48, 0x1058, true);
  view.setUint32(resources + 0x4c, version?.length ?? 0, true);
  if (version) file.set(version, resources + 0x58);
  return file;
}

function source(bytes: Uint8Array, reads: number[] = []): RandomAccessFile {
  return {
    size: bytes.length,
    read: (offset, length) => {
      reads.push(length);
      return Promise.resolve(bytes.slice(offset, offset + length));
    }
  };
}

describe("readPeVersionInfo", () => {
  it("reads the version strings through small random-access reads", async () => {
    const reads: number[] = [];
    const bytes = peWithVersion(
      versionResource({
        CompanyName: "Tencent Technology (Shenzhen) Company Limited",
        ProductName: "微信",
        FileDescription: "Weixin",
        OriginalFilename: "Weixin.exe",
        FileVersion: "4.0.3.22",
        Comments: "ignored"
      })
    );
    expect(await readPeVersionInfo(source(bytes, reads))).toEqual({
      companyName: "Tencent Technology (Shenzhen) Company Limited",
      productName: "微信",
      fileDescription: "Weixin",
      originalFilename: "Weixin.exe",
      fileVersion: "4.0.3.22"
    });
    expect(Math.max(...reads)).toBeLessThan(1024);
  });

  it("returns null for files without a version resource and for non-PE bytes", async () => {
    expect(await readPeVersionInfo(source(peWithVersion(null)))).toBeNull();
    expect(await readPeVersionInfo(source(new TextEncoder().encode("not a program")))).toBeNull();
  });

  it("never throws on truncated files", async () => {
    const bytes = peWithVersion(versionResource({ ProductName: "X" }));
    for (const length of [2, 0x40, 0x60, 0x148, 0x200, 0x220, bytes.length - 6]) {
      const info = await readPeVersionInfo(source(bytes.slice(0, length)));
      expect(info === null || typeof info === "object").toBe(true);
    }
  });
});

describe("peVersionStrings", () => {
  it("picks the strings app evidence carries", () => {
    expect(peVersionStrings({ companyName: "Vendor", productName: "App", fileDescription: "App", originalFilename: "app.exe", fileVersion: "1.0" })).toEqual({
      companyName: "Vendor",
      productName: "App",
      originalFilename: "app.exe"
    });
    expect(peVersionStrings({ fileVersion: "1.0" })).toBeUndefined();
  });
});

describe("withProgramVersion", () => {

  it("adds the target program's version strings to its evidence", async () => {
    const bytes = peWithVersion(versionResource({ CompanyName: "Riot Games, Inc.", ProductName: "Riot Client", OriginalFilename: "RiotClientServices.exe" }));
    const opened: string[] = [];
    const open = (path: string) => {
      opened.push(path);
      return Promise.resolve(path.endsWith("launcher.exe") ? source(bytes) : null);
    };
    expect(await withProgramVersion({ target: "C:/Riot/launcher.exe", exeNames: ["launcher.exe"] }, open)).toEqual({
      target: "C:/Riot/launcher.exe",
      exeNames: ["launcher.exe"],
      version: { companyName: "Riot Games, Inc.", productName: "Riot Client", originalFilename: "RiotClientServices.exe" }
    });
    expect(await withProgramVersion({ target: "C:/gone.exe" }, open)).toEqual({ target: "C:/gone.exe" });
    expect(await withProgramVersion({ target: "C:/notes.txt" }, open)).toEqual({ target: "C:/notes.txt" });
    expect(await withProgramVersion({ urls: ["steam://rungameid/570"] }, open)).toEqual({ urls: ["steam://rungameid/570"] });
    expect(await withProgramVersion({ target: "C:/Riot/launcher.exe", launcher: "squirrel" }, open)).toEqual({ target: "C:/Riot/launcher.exe", launcher: "squirrel" });
    expect(opened).toEqual(["C:/Riot/launcher.exe", "C:/gone.exe"]);
    const failing = () => Promise.reject(new Error("EACCES"));
    expect(await withProgramVersion({ target: "C:/x.exe" }, failing)).toEqual({ target: "C:/x.exe" });
  });
});
