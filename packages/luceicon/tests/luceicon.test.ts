import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createAppCatalog, fileIdOfExtension, fileIdOfName } from "luceapp";
import { APP_IDENTITY_DATASET } from "luceapp/data";
import { buildShellLink } from "luceapp/testing";
import { readItemEvidence } from "luceapp/windows";
import { createIconPack, iconPackFromFiles } from "../src/index.ts";
import example from "../example/manifest.json" with { type: "json" };
import schema from "../manifest.schema.json" with { type: "json" };

const catalog = createAppCatalog(APP_IDENTITY_DATASET);
const pack = createIconPack(example, catalog);
const manifest = (icons: Record<string, string>) => ({ format: "luceicon/2", name: "Test", icons });

describe("static icon packs", () => {
  it("resolves a shortcut by its LuceApp ID", async () => {
    const link = buildShellLink({ appId: "Microsoft.WindowsAlarms_8wekyb3d8bbwe!App" });
    const evidence = await readItemEvidence("Clock.lnk", () => Promise.resolve(link), {});
    expect(evidence).not.toBeNull();
    expect(pack.resolve(catalog.resolve(evidence!)?.id)).toEqual({ key: "Microsoft.Clock", path: "icons/Microsoft.Clock.svg" });
    expect(pack.resolve("tencent.wechat")?.key).toBe("Tencent.WeChat");
    expect(pack.resolve(null)).toBeNull();
    expect(pack.resolve(undefined)).toBeNull();
  });

  it("uses the product of each AppsFolder entry, including separate products in one package", async () => {
    const family = "microsoft.windowscommunicationsapps_8wekyb3d8bbwe!microsoft.windowslive";
    const icons = iconPackFromFiles("Windows", ["icons/Microsoft.Mail.svg", "icons/Microsoft.Calendar.png", "icons/Microsoft.Notepad.svg"], catalog);
    for (const [aumid, expected] of [
      [`${family}.mail`, "Microsoft.Mail"], [`${family}.calendar`, "Microsoft.Calendar"],
      [`${family}.manageaccounts`, undefined], ["Microsoft.WindowsNotepad_8wekyb3d8bbwe!App", "Microsoft.Notepad"]
    ] as const) {
      const target = `shell:AppsFolder\\${aumid}`;
      const link = buildShellLink({ target: "explorer.exe", args: `"${target}"`, appId: "Microsoft.Windows.Explorer" });
      for (const entry of [target, "any-name.lnk"]) {
        const evidence = await readItemEvidence(entry, () => Promise.resolve(link), {});
        expect(icons.resolve(catalog.resolve(evidence!)?.id)?.key).toBe(expected);
      }
    }
  });

  it("answers a direct hit without building the fallback chain", () => {
    const seen: string[] = [];
    const icons = createIconPack(manifest({ "Microsoft.Notepad": "pad.svg", "File.Default": "file.svg" }), {
      get: (id) => catalog.get(id),
      lineage(id) { seen.push(id); return catalog.lineage(id); }
    });
    expect(icons.resolve("microsoft.notepad")).toEqual({ key: "Microsoft.Notepad", path: "pad.svg" });
    expect(icons.resolve("File.PDF")?.path).toBe("file.svg");
    expect(seen).toEqual(["File.PDF"]);
  });

  it("matches product aliases in either direction and falls back from variants", () => {
    const product = "TeamViewer.TeamViewer";
    const variant = "TeamViewer.TeamViewer.QuickSupport";
    const current = "Crytek.HuntShowdown";
    const alias = "Crytek.HuntShowdown1896";
    const base = createIconPack(manifest({ [product]: "app.svg", [alias]: "game.png" }), catalog);
    expect(base.resolve(variant.toLowerCase())?.key).toBe(product);
    expect(base.resolve(current)?.key).toBe(alias);
    const specific = createIconPack(manifest({ [product]: "app.svg", [variant]: "tool.png", [current]: "game.svg" }), catalog);
    expect(specific.resolve(variant)?.key).toBe(variant);
    expect(specific.resolve(alias)?.key).toBe(current);
    expect(() => createIconPack(manifest({ [current]: "a.svg", [alias]: "b.svg" }), catalog)).toThrow(/Conflicting/);
  });

  it("prefers exact file and folder IDs before provider defaults", () => {
    expect(pack.resolve(fileIdOfExtension(".PDF"))).toEqual({ key: "File.PDF", path: "icons/File.PDF.svg" });
    expect(pack.resolve(fileIdOfName("report.pdf"))?.key).toBe("File.PDF");
    expect(pack.resolve(fileIdOfName("setup.exe"))?.key).toBe("Shell.Program");
    expect(pack.resolve(fileIdOfName("report.unknown-format"))?.key).toBe("File.Default");
    expect(pack.resolve("folder.downloads")?.key).toBe("Folder.Downloads");
    expect(pack.resolve("Drive.System")?.key).toBe("Drive.Default");
    expect(pack.resolve("Shell.RecycleBin")?.key).toBe("Shell.Default");
  });

  it("uses built-in lineage without a product catalog", () => {
    const local = createIconPack(manifest({
      "File.Default": "file.svg", "Folder.Default": "folder.png", "Drive.Default": "drive.png", "Shell.Default": "shell.svg"
    }));
    expect(local.resolve("File.PDF")?.key).toBe("File.Default");
    expect(local.resolve("Folder.Downloads")?.key).toBe("Folder.Default");
    expect(local.resolve("Drive.System")?.key).toBe("Drive.Default");
    expect(local.resolve("Shell.RecycleBin")?.key).toBe("Shell.Default");
  });

  it("matches unknown products directly and allows shared custom artwork", () => {
    const path = "绘图/星 云.png";
    const local = createIconPack(manifest({ "Brand.Product": path, "Brand.Other": path, "Shell.Program": "app.svg" }), catalog);
    expect(local.resolve("brand.product")).toEqual({ key: "Brand.Product", path });
    expect(local.resolve("Brand.Other")?.path).toBe(path);
    expect(local.resolve("Brand.Product.Tool")).toBeNull();
    expect(local.resolve("Other.App")).toBeNull();
    expect(local.resolve("Folder.Downloads")).toBeNull();
  });

  it("round-trips the Aurora pack and accepts its IDs in the schema", () => {
    const files = readdirSync(new URL("../example/", import.meta.url), { recursive: true, encoding: "utf8" });
    const generated = iconPackFromFiles(example.name, files, catalog);
    expect(generated.manifest).toEqual(example);
    expect(createIconPack(JSON.parse(JSON.stringify(generated.manifest)), catalog).manifest).toEqual(example);
    expect(schema.properties.format.const).toBe(example.format);
    const pattern = new RegExp(schema.properties.icons.propertyNames.pattern);
    expect(Object.keys(example.icons)).toHaveLength(12);
    for (const id of Object.keys(example.icons)) {
      expect(id).toMatch(pattern);
      expect(catalog.get(id), id).toBeDefined();
    }
    for (const key of [".pdf", "file", "folder/downloads"]) expect(key).not.toMatch(pattern);
  });

  it("normalizes Windows paths and rejects conflicting or misplaced artwork", () => {
    const local = iconPackFromFiles("My pack", ["icons\\X.App.PNG", "icons\\File.PDF.svg", "preview.png", "icons/notes.txt"]);
    expect(local.manifest.icons).toEqual({ "X.App": "icons/X.App.PNG", "File.PDF": "icons/File.PDF.svg" });
    expect(local.resolve("x.app")?.path).toBe("icons/X.App.PNG");
    expect(() => iconPackFromFiles("One", ["icons/X.App.png", "icons/x.app.svg"])).toThrow(/Conflicting/);
    for (const path of ["icons/folder.svg", "icons/.pdf.png", "icons/folder/downloads.svg", "icons/sub/X.App.png"]) {
      expect(() => iconPackFromFiles("One", [path]), path).toThrow(/Invalid icon key.*Provider\.Name/);
    }
    for (const path of ["types\\folder\\downloads.svg", "extensions/pdf.png"]) {
      expect(() => iconPackFromFiles("One", ["icons/X.App.svg", path]), path).toThrow(/Move.*icons\/<Provider\.Name>/);
    }
  });

  it("guides callers migrating v1 manifests, keys and resolve targets", () => {
    expect(() => createIconPack({ ...example, format: "luceicon/1" })).toThrow(/luceicon\/2.*Provider\.Name/);
    for (const key of [".pdf", "folder/downloads", "program", "", " File.PDF "]) {
      expect(() => createIconPack(manifest({ [key]: "x.svg" })), key).toThrow(/Invalid icon key.*Provider\.Name/);
      expect(() => pack.resolve(key), key).toThrow(/Provider\.Name/);
    }
    // @ts-expect-error v1 callers passed an object instead of one ID.
    expect(() => pack.resolve({ id: "Microsoft.Clock" })).toThrow(/pack\.resolve\(id\)/);
  });

  it("reports malformed packs and rejects external or ambiguous paths", () => {
    expect(() => createIconPack(null)).toThrow(/format/);
    expect(() => createIconPack({ ...example, format: "luceicon/3" })).toThrow(/format/);
    expect(() => createIconPack({ ...example, name: " " })).toThrow(/name/);
    expect(() => createIconPack({ ...example, icons: [] })).toThrow(/icons object/);
    expect(() => createIconPack(manifest({}))).toThrow(/at least one/);
    for (const path of ["../x.svg", "icons/../x.svg", "a\\b.png", "C:/art.png", "/x.svg", "x.ico", "https://site/x.svg", "%2e%2e/x.svg"]) {
      expect(() => createIconPack(manifest({ "File.Default": path })), path).toThrow(/Invalid icon path/);
    }
  });
});
