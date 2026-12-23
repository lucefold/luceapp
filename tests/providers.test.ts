import { describe, expect, it } from "vitest";
import {
  appIdKey, BUILTIN_IDS, BUILTIN_PROVIDERS, builtinIdentity, createAppCatalog, fileIdOfExtension, fileIdOfName, isAppId, validateDataset
} from "../src/index.ts";
import { APP_IDENTITY_DATASET } from "../src/data/index.ts";

const catalog = createAppCatalog(APP_IDENTITY_DATASET);

describe("Provider.Name", () => {
  it("shares one ID namespace and one lookup with the product catalog", () => {
    expect(BUILTIN_PROVIDERS.map(({ name }) => name).sort()).toEqual(["Drive", "File", "Folder", "Shell"]);
    const ids = catalog.identities.map(({ id }) => appIdKey(id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(APP_IDENTITY_DATASET.ids.length + BUILTIN_IDS.length);
    for (const { name, identities } of BUILTIN_PROVIDERS) {
      expect(catalog.get(`${name}.Default`)).toBeDefined();
      for (const identity of identities) {
        expect(isAppId(identity.id)).toBe(true);
        expect(identity.id.split(".")[0]).toBe(name);
        expect(catalog.get(identity.id.toLowerCase())).toBe(identity);
        expect(builtinIdentity(identity.id.toUpperCase())).toBe(identity);
      }
    }
    for (const old of ["file/document", "folder/downloads", ".pdf", "File.Document"]) expect(catalog.get(old)).toBeUndefined();
    expect(builtinIdentity("Tencent.WeChat")).toBeUndefined();
    expect(catalog.lineage("FiLe.PdF").map(({ id }) => id)).toEqual(["File.PDF", "File.Default"]);
    expect(catalog.lineage("File.Default")).toHaveLength(1);
    expect(catalog.lineage("Shell.Web")).toHaveLength(1);
    expect(catalog.lineage("Shell.Program")).toHaveLength(1);
    expect(catalog.lineage("File.Missing")).toEqual([]);
    expect(catalog.lineage("Tencent.WeChat").map(({ id }) => id)).toEqual(["Tencent.WeChat"]);
    expect(catalog.lineage("Shell.ControlPanel").map(({ id }) => id)).toEqual(["Shell.ControlPanel", "Microsoft.ControlPanel", "Shell.Default"]);
    expect(catalog.mapped("android", "Shell.ControlPanel")).toEqual(catalog.mapped("android", "Microsoft.ControlPanel"));
    expect(createAppCatalog({ ids: [], sources: {} }).lineage("Shell.ControlPanel").map(({ id }) => id)).toEqual(["Shell.ControlPanel", "Shell.Default"]);
  });

  it("reserves the four provider names for both product IDs and aliases", () => {
    for (const id of ["FILE.Pdf", "Drive.New", "Shell.Unknown", "folder.downloads"]) {
      const dataset = { ids: [{ id: "Example.Tool", aliases: [id], name: "Tool", origin: "curated", reviewed: "2026-01-01" }], sources: {} };
      expect(validateDataset(dataset, { today: "2026-12-13" })).toEqual([`"Example.Tool": "${id}" uses a reserved built-in provider`]);
      expect(() => createAppCatalog(dataset)).toThrow(/reserved built-in provider/);
      expect(() => createAppCatalog({ ...dataset, ids: [{ ...dataset.ids[0]!, id, aliases: [] }] })).toThrow(/reserved built-in provider/);
    }
  });

  it("keeps distinct products in a shared package separate from unknown helpers", () => {
    const family = "microsoft.windowscommunicationsapps_8wekyb3d8bbwe";
    for (const name of ["Mail", "Calendar"]) {
      expect(catalog.resolve({ aumids: [`${family}!microsoft.windowslive.${name}`] })).toMatchObject({ id: `Microsoft.${name}`, rule: "aumid" });
    }
    expect(catalog.resolve({ aumids: [`${family}!microsoft.windowslive.manageaccounts`] })).toBeNull();
    const claim = { id: "Microsoft.Mail", msix: "Microsoft.WindowsCommunicationsApps_8wekyb3d8bbwe", origin: "curated", reviewed: "2026-12-23" };
    const sources = { "windows-app": [...APP_IDENTITY_DATASET.sources["windows-app"]!, claim] };
    expect(validateDataset({ ids: APP_IDENTITY_DATASET.ids, sources }, { today: "2099-12-31" })).toEqual([expect.stringContaining("shared package")]);
  });

  it("recognizes packaged and Windows-provided Notepad while keeping unrelated tools separate", () => {
    expect(catalog.resolve({ aumids: ["Microsoft.WindowsNotepad_8wekyb3d8bbwe!App"] })?.id).toBe("Microsoft.Notepad");
    for (const dir of ["System32", "SysWOW64"]) {
      expect(catalog.resolve({ paths: [`%SystemRoot%/${dir}/notepad.exe`] })?.id).toBe("Microsoft.Notepad");
    }
    expect(catalog.resolve({ fileName: "notepad.exe", version: { companyName: "Microsoft Corporation" } })?.id).toBe("Microsoft.Notepad");
    expect(catalog.resolve({ fileName: "D:/Other/notepad.exe" })?.id).toBe("Shell.Program");
    expect(catalog.resolve({ fileName: "xmlnotepad.exe" })?.id).toBe("Microsoft.XMLNotepad");
  });

  it("assigns each extension and Windows identifier to a unique identity", () => {
    const seen = new Set<string>();
    for (const { id, extensions, windows } of BUILTIN_IDS) {
      const claim = (key: string) => {
        expect(seen.has(key), `${id} conflicts on ${key}`).toBe(false);
        seen.add(key);
      };
      for (const ext of extensions ?? []) {
        expect(ext).toMatch(/^[a-z0-9]+(?:\.[a-z0-9]+)*$/);
        claim(`.${ext}`);
        expect(fileIdOfExtension(` .${ext.toUpperCase()} `)).toBe(id);
        expect(fileIdOfName(`D:\\资料.v2\\report.final.${ext}`)).toBe(id);
      }
      for (const guid of [...(windows?.knownFolders ?? []), ...(windows?.clsids ?? [])]) {
        expect(guid).toMatch(/^\{[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}\}$/);
        claim(guid);
      }
      for (const name of windows?.shellNames ?? []) claim(`shell:${name.toLowerCase()}`);
    }
  });

  it("resolves exact file formats and uses the longest registered suffix", () => {
    const examples = {
      "paper.PDF": "File.PDF", "paper.doc": "File.DOC", "paper.docx": "File.DOCX", "book.XLSX": "File.XLSX",
      "slide.PPTX": "File.PPTX", "a.jpeg": "File.JPEG", "a.JPG": "File.JPEG", "a.png": "File.PNG", "video.mp4": "File.MP4",
      "music.mp3": "File.MP3", "code.ts": "File.TS", "run.py": "File.PY", "源代码.zip": "File.ZIP", "src.7z": "File.7Z",
      "a.v1.TAR.GZ": "File.TarGz", "x.tgz": "File.TarGz", "a.sql.gz": "File.GZ", "a.tar.xz": "File.TarXz",
      "file.pdf.exe": "Shell.Program", "app.cpl": "Shell.Program", "./a.txt/b": "File.Default", "notes.": "File.Default",
      "a.unknown-format": "File.Default", ".gitignore": "File.GITIGNORE"
    };
    for (const [fileName, id] of Object.entries(examples)) {
      expect(fileIdOfName(fileName), fileName).toBe(id);
      expect(catalog.resolve({ fileName }), fileName).toMatchObject({ id, identity: { id }, source: "builtin" });
    }
    expect(catalog.resolve({ extension: " .Pdf " })?.id).toBe("File.PDF");
    expect(catalog.resolve({ fileName: "Weixin.exe" })?.id).toBe("Tencent.WeChat");
    expect(catalog.resolve({ fileName: "archive.tgz", extension: "gz" })?.id).toBe("File.TarGz");
    expect(catalog.resolve({ fileName: "" })).toBeNull();
  });
});
