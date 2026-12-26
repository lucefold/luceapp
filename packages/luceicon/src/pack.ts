#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { createAppCatalog } from "luceapp";
import { APP_IDS } from "luceapp/data/ids";
import { createIconPack } from "./index.ts";

function packFolder(folder: string, output: string): void {
  const root = realpathSync.native(folder);
  function read(path: string): Buffer {
    const file = realpathSync.native(join(root, path));
    if (relative(root, file).split(sep).join("/") !== path) throw new Error(`Check path casing and links: ${path}`);
    return readFileSync(file);
  }

  const manifest = read("manifest.json");
  const pack = createIconPack(JSON.parse(manifest.toString("utf8")), createAppCatalog({ ids: APP_IDS, sources: {} }));
  const credits = ["LICENSE.txt", "NOTICE.txt", "AUTHORS.txt"].filter((file) => existsSync(join(root, file)));
  const paths = ["manifest.json", ...pack.files, ...credits];
  if (paths.length >= 0xffff) throw new Error("Too many files for ZIP32");

  const entries: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const path of paths) {
    const name = Buffer.from(path);
    const data = path === "manifest.json" ? manifest : read(path);
    const compressed = deflateRawSync(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x800, 6); // UTF-8 names
    header.writeUInt16LE(8, 8); // Deflate
    header.writeUInt16LE(0x21, 12); // 1980-01-01 for reproducible archives
    header.writeUInt32LE(crc32(data), 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    entries.push(header, name, compressed);

    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50);
    record.writeUInt16LE(20, 4);
    header.copy(record, 6, 4);
    record.writeUInt32LE(offset, 42);
    directory.push(record, name);
    offset += header.length + name.length + compressed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(paths.length, 8);
  end.writeUInt16LE(paths.length, 10);
  end.writeUInt32LE(directory.reduce((size, part) => size + part.length, 0), 12);
  end.writeUInt32LE(offset, 16);
  writeFileSync(output, Buffer.concat([...entries, ...directory, end]), { flag: "wx" });
  console.log(`${pack.manifest.name}: ${paths.length} files in ${output}`);
}

const [folder, output, ...extra] = process.argv.slice(2);
try {
  if (!folder || !output?.endsWith(".luceicon") || extra.length) throw new Error("Usage: luceicon-pack <folder> <output.luceicon>");
  packFolder(folder, output);
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exitCode = 1;
}
