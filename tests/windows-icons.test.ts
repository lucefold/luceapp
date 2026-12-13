import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUILTIN_IDS, createAppCatalog, fileIdOfName } from "../src/index.ts";
import { APP_IDENTITY_DATASET } from "../src/data/index.ts";
import { createIconPack } from "../packages/luceicon/src/index.ts";
import resources from "../tools/windows-11-icons.json" with { type: "json" };

const reference = new URL("../packages/luceicon/windows-11-types/manifest.json", import.meta.url);
const everyday = new URL("../packages/luceicon/windows-11/manifest.json", import.meta.url);
const catalog = createAppCatalog(APP_IDENTITY_DATASET);
const expected = Object.entries(resources).flatMap(([id, source]) =>
  [id, ...("also" in source ? source.also : [])].map((key) => [key, `icons/${id}.png`] as const)
);

describe("Windows artwork", () => {
  it("covers every built-in ID exactly once in the resource recipe", () => {
    expect(expected.map(([id]) => id).sort()).toEqual(BUILTIN_IDS.map(({ id }) => id).sort());
  });

  it.runIf(existsSync(reference))("resolves distinct format IDs even for shared artwork", () => {
    const pack = createIconPack(JSON.parse(readFileSync(reference, "utf8")), catalog);
    expect(pack.manifest.icons).toEqual(Object.fromEntries(expected));
    for (const [key, path] of expected) expect(pack.resolve(key)).toEqual({ key, path });
    for (const path of new Set(Object.values(pack.manifest.icons))) {
      const png = readFileSync(new URL(path, reference));
      expect(png.subarray(0, 8).toString("hex"), path).toBe("89504e470d0a1a0a");
      expect(png.readUInt32BE(16), path).toBe(256);
      expect(png.readUInt32BE(20), path).toBe(256);
    }
    expect(pack.resolve(fileIdOfName("a.pdf"))?.path).not.toBe(pack.resolve(fileIdOfName("a.docx"))?.path);
    expect(pack.resolve("Folder.Startup")?.path).toBe(pack.resolve("Folder.Default")?.path);
  });

  it.runIf(existsSync(everyday))("keeps the everyday pack focused on common desktop entries", () => {
    const pack = createIconPack(JSON.parse(readFileSync(everyday, "utf8")), catalog);
    expect(pack.resolve(catalog.resolve({ fileName: "explorer.exe" })?.id)?.key).toBe("Microsoft.FileExplorer");
    expect(pack.resolve("Shell.RecycleBin")?.key).toBe("Shell.RecycleBin");
    expect(pack.resolve("Folder.Downloads")?.key).toBe("Folder.Downloads");
    expect(pack.resolve("Folder.Startup")?.key).toBe("Folder.Default");
    expect(pack.resolve("File.ISO")?.key).toBe("File.Default");
    for (const id of ["Microsoft.RegistryEditor", "Shell.ControlPanel", "Drive.Network"]) expect(pack.resolve(id)).toBeNull();
    for (const [id, path] of Object.entries(pack.manifest.icons)) {
      expect(catalog.get(id), id).toBeDefined();
      expect(existsSync(new URL(path, everyday)), id).toBe(true);
    }
  });
});
