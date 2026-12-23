import { describe, expect, it } from "vitest";
import { createAppCatalog } from "../src/index.ts";
import { buildShellLink } from "../src/testing/index.ts";
import { idOfPath, idOfShellLocation, knownFolderPaths, parseShellLink, resolveEntry, resolveItem, shortcutEvidence } from "../src/windows/index.ts";

const environment = {
  USERPROFILE: "C:\\Users\\me",
  APPDATA: "C:\\Users\\me\\AppData\\Roaming",
  ProgramData: "C:\\ProgramData",
  ProgramFiles: "C:\\Program Files",
  SystemRoot: "D:\\Windows"
};
const product = { id: "Vendor.App", origin: "curated", reviewed: "2026-11-27" };
const catalog = createAppCatalog({
  ids: [{ ...product, name: "App" }],
  sources: {
    "windows-app": [{ ...product, aumid: "Vendor.App.Win32" }],
    "windows-exe": [{ ...product, exe: "vendor.exe", company: "Vendor" }],
    steam: [{ ...product, appId: "570" }],
    url: [{ ...product, url: "https://vendor.example.com" }]
  }
});
const context = { environment, catalog };

describe("idOfPath", () => {
  const context = { environment };

  it("names drives, network shares, and known folders", () => {
    expect(idOfPath("D:\\", context)).toBe("Drive.System");
    expect(idOfPath("E:", { environment: { ...environment, SystemDrive: "E:" } })).toBe("Drive.System");
    expect(idOfPath("E:", context)).toBe("Drive.Default");
    expect(idOfPath("\\\\nas\\media\\", context)).toBe("Drive.Network");
    expect(idOfPath("\\\\?\\UNC\\nas\\media", context)).toBe("Drive.Network");
    expect(idOfPath("\\\\?\\C:\\Users\\me\\Downloads", context)).toBe("Folder.Downloads");
    expect(idOfPath("C:\\Users\\me\\Downloads", context)).toBe("Folder.Downloads");
    expect(idOfPath("%USERPROFILE%\\desktop\\", context)).toBe("Folder.Desktop");
    expect(idOfPath("C:\\Users\\me", context)).toBe("Folder.Home");
    expect(idOfPath("C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs", context)).toBe("Folder.StartMenu");
  });

  it("names Shell parsing names by their last CLSID or known folder name", () => {
    expect(idOfPath("::{645ff040-5081-101b-9f08-00aa002f954e}", context)).toBe("Shell.RecycleBin");
    expect(idOfPath("shell:::{20D04FE0-3AEA-1069-A2D8-08002B30309D}\\::{21EC2020-3AEA-1069-A2DD-08002B30309D}", context)).toBe("Shell.ControlPanel");
    expect(idOfPath("::{26EE0668-A00A-44D7-9371-BEB064C98683}\\8\\::{00000000-1111-2222-3333-444444444444}", context)).toBe("Shell.Default");
    expect(idOfPath("::{26EE0668-A00A-44D7-9371-BEB064C98683}\\8", context)).toBe("Shell.Default");
    expect(idOfPath("shell:My Pictures", context)).toBe("Folder.Pictures");
    expect(idOfPath("shell:Downloads\\Installers", context)).toBe("Folder.Default");
    expect(idOfShellLocation("shell:Downloads\\a.PDF")).toBe("File.PDF");
    expect(idOfShellLocation("shell:Downloads\\a.tar.gz")).toBe("File.TarGz");
    expect(idOfShellLocation("shell:SendTo\\tool.exe")).toBe("Shell.Program");
    expect(idOfPath("shell:NoSuchFolder", context)).toBe("Shell.Default");
    expect(idOfPath("shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App", context)).toBe("Shell.Program");
    expect(idOfShellLocation("::{4234D49B-0245-4DF3-B780-3893943456E1}\\Chrome")).toBe("Shell.Program");
    expect(idOfShellLocation("shell:::{4234D49B-0245-4DF3-B780-3893943456E1}\\Chrome")).toBe("Shell.Program");
  });

  it("trusts a directory check over the extension", () => {
    expect(idOfPath("C:\\Tools\\tool.exe", context)).toBe("Shell.Program");
    expect(idOfPath("C:\\Windows\\System32\\compmgmt.msc", context)).toBe("Shell.Program");
    expect(idOfPath("D:\\Projects", context)).toBe("Folder.Default");
    expect(idOfPath("D:\\Projects", { ...context, directory: false })).toBe("File.Default");
    expect(idOfPath("D:\\site.v2", { ...context, directory: true })).toBe("Folder.Default");
    expect(idOfPath("D:\\clip.MOV", context)).toBe("File.MOV");
    expect(idOfPath("D:\\data.unknown", context)).toBe("File.Default");
  });

  it("adds the known folder paths Windows reports to the defaults", () => {
    const knownFolders = knownFolderPaths(environment, (id) => (id === "{374DE290-123F-4565-9164-39C4925E467B}" ? "E:\\Downloads" : null));
    expect(idOfPath("E:\\Downloads", { environment, knownFolders })).toBe("Folder.Downloads");
    expect(idOfPath("C:\\Users\\me\\Downloads", { environment, knownFolders })).toBe("Folder.Downloads");
    expect(idOfPath("C:\\Users\\me\\Documents", { environment, knownFolders })).toBe("Folder.Documents");
  });
});

describe("resolveItem", () => {
  const linkId = (link: Parameters<typeof buildShellLink>[0]) => {
    const info = parseShellLink(buildShellLink(link));
    return info && resolveItem(shortcutEvidence(info, environment), context)?.id;
  };

  it("resolves products before built-in ids, keeping version conditions", () => {
    expect(linkId({ target: "C:\\Windows\\explorer.exe", args: "shell:AppsFolder\\Vendor.App.Win32" })).toBe(product.id);
    expect(resolveItem({ target: "shell:AppsFolder\\Vendor.App.Win32" }, context)?.id).toBe(product.id);
    expect(resolveItem({ urls: ["https://vendor.example.com/start"] }, context)).toMatchObject({ id: product.id, rule: "url" });
    expect(resolveItem({ urls: ["steam://rungameid/570"] }, context)).toMatchObject({ id: product.id, rule: "steam" });
    const program = { target: "D:\\vendor.exe", exeNames: ["vendor.exe"] };
    expect(resolveItem(program, context)?.id).toBe("Shell.Program");
    expect(resolveItem({ ...program, version: { companyName: "Vendor Inc." } }, context)).toMatchObject({ id: product.id, rule: "exe", conditions: ["company"] });
  });

  it("reads a shortcut to a single shell folder as its parsing name", () => {
    expect(parseShellLink(buildShellLink({ shellFolder: "{645FF040-5081-101B-9F08-00AA002F954E}" }))).toEqual({
      targetPath: "::{645FF040-5081-101B-9F08-00AA002F954E}"
    });
    expect(linkId({ shellFolder: "{645FF040-5081-101B-9F08-00AA002F954E}" })).toBe("Shell.RecycleBin");
    expect(linkId({ shellFolder: "{26EE0668-A00A-44D7-9371-BEB064C98683}" })).toBe("Shell.ControlPanel");
    expect(linkId({ shellFolder: "{00000000-1111-2222-3333-444444444444}" })).toBe("Shell.Default");
  });

  it("unwraps explorer.exe <location> into the location", () => {
    const explorer = "C:\\Windows\\explorer.exe";
    const evidence = shortcutEvidence({ targetPath: explorer, arguments: "shell:::{20D04FE0-3AEA-1069-A2D8-08002B30309D}" }, environment);
    expect(evidence).toEqual({ launcher: "explorer", target: "shell:::{20D04FE0-3AEA-1069-A2D8-08002B30309D}" });
    expect(linkId({ target: explorer, args: "::{20d04fe0-3aea-1069-a2d8-08002b30309d}\\::{21EC2020-3AEA-1069-A2DD-08002B30309D}" })).toBe("Shell.ControlPanel");
    expect(linkId({ target: explorer, args: "shell:RecycleBinFolder" })).toBe("Shell.RecycleBin");
    expect(linkId({ target: explorer, args: "shell:My Pictures" })).toBe("Folder.Pictures");
    expect(linkId({ target: explorer, args: "/e, \"D:\\Projects\"" })).toBe("Folder.Default");
    expect(linkId({ target: explorer, args: "/select,\"D:\\Media\\clip.mov\"" })).toBe("Folder.Default");
    expect(linkId({ target: explorer, args: "file:///D:/Media/clip.mov" })).toBe("File.MOV");
    expect(shortcutEvidence({ targetPath: explorer, arguments: "ms-settings:display" }, environment)).toEqual({ launcher: "explorer", urls: ["ms-settings:display"] });
    expect(shortcutEvidence({ targetPath: explorer }, environment)).toEqual({ target: explorer, paths: [explorer], exeNames: ["explorer.exe"] });
  });

  it("gives the opened target precedence over shortcut filenames", async () => {
    const link = { fileName: "report.lnk", target: "D:\\Docs\\report.PDF" };
    expect(resolveItem(link, context)?.id).toBe("File.PDF");
    expect(resolveItem({ fileName: "Site.url", urls: ["https://example.org"] }, context)?.id).toBe("Shell.Web");
    expect(resolveItem({ fileName: "broken.lnk" }, context)).toBeNull();
    const local = createAppCatalog({ ids: [{ ...product, name: "App" }], sources: { "windows-exe": [{ ...product, exe: "vendor.exe" }] } });
    const file = { environment, catalog: local, directory: false, isDirectory: () => Promise.resolve(false) };
    expect(resolveItem({ target: "D:\\vendor.exe" }, file)?.id).toBe(product.id);
    expect((await resolveEntry("D:\\vendor.exe", null, file))?.id).toBe(product.id);
    expect(resolveItem({ target: "D:\\vendor.exe", launcher: "web-app" }, file)?.id).toBe("Shell.Program");
  });

  it("gives a virtual application target precedence over stale shortcut properties", () => {
    const unknown = { target: "shell:AppsFolder\\Unknown.App_abcdefghijklm!App", aumids: ["Vendor.App.Win32"] };
    expect(resolveItem(unknown, context)?.id).toBe("Shell.Program");
    expect(resolveItem({ ...unknown, exeNames: ["vendor.exe"], version: { companyName: "Vendor" } }, context)?.id).toBe("Shell.Program");
    const explorer = { targetPath: "explorer.exe", appUserModelId: "Microsoft.Windows.Explorer" };
    const downloads = shortcutEvidence({ ...explorer, arguments: "shell:Downloads" }, environment);
    expect(downloads.aumids).toBeUndefined();
    expect(resolveItem(downloads, context)?.id).toBe("Folder.Downloads");
    expect(resolveItem({ ...unknown, target: "shell:AppsFolder\\Vendor.App.Win32" }, context)?.id).toBe(product.id);
  });

  it("uses built-in identities for unknown programs, sites, and files", () => {
    expect(resolveItem({ aumids: ["Unknown"] }, context)?.id).toBe("Shell.Program");
    expect(resolveItem({ urls: ["steam://rungameid/1"] }, context)?.id).toBe("Shell.Program");
    expect(resolveItem({ urls: ["https://example.com/"] }, context)?.id).toBe("Shell.Web");
    expect(resolveItem({ urls: ["FTP://files.example.com/"] }, context)?.id).toBe("Shell.Web");
    expect(resolveItem({ target: "D:\\Notes.docx" }, context)).toMatchObject({ id: "File.DOCX", source: "builtin", rule: "builtin", key: "File.DOCX", strength: "weak" });
    expect(resolveItem({ target: "D:\\site.v2" }, { ...context, directory: true })?.id).toBe("Folder.Default");
    expect(resolveItem({}, context)).toBeNull();
  });
});

describe("resolveEntry", () => {
  it("checks ambiguous local entries and shortcut targets, including dotted folders", async () => {
    const asked: string[] = [];
    const entry = {
      ...context,
      isDirectory: (path: string) => {
        asked.push(path);
        return Promise.resolve(path === "D:\\site.v2" || path === "D:\\Projects");
      }
    };
    expect((await resolveEntry("D:\\site.v2", null, entry))?.id).toBe("Folder.Default");
    expect((await resolveEntry("D:\\notes", null, entry))?.id).toBe("File.Default");
    expect((await resolveEntry("D:\\Projects.lnk", { target: "D:\\Projects" }, entry))?.id).toBe("Folder.Default");
    expect((await resolveEntry("D:\\Site.lnk", { target: "D:\\site.v2" }, { ...entry, directory: false }))?.id).toBe("Folder.Default");
    expect((await resolveEntry("D:\\Clip.lnk", { target: "D:\\clip.mov" }, entry))?.id).toBe("File.MOV");
    expect((await resolveEntry("D:\\Archive.url", { target: "D:\\a.tar.gz" }, entry))?.id).toBe("File.TarGz");
    expect(asked).toEqual(["D:\\site.v2", "D:\\notes", "D:\\Projects", "D:\\site.v2", "D:\\clip.mov", "D:\\a.tar.gz"]);
  });

  it("skips probes for known entries, products, Shell locations, remote targets and unreadable shortcuts", async () => {
    const entry = {
      ...context,
      isDirectory: (path: string): never => {
        throw new Error(path);
      }
    };
    expect((await resolveEntry("D:\\tool.exe", null, { ...entry, directory: false }))?.id).toBe("Shell.Program");
    expect((await resolveEntry("D:\\Tools.lnk", null, { ...entry, directory: true }))?.id).toBe("Folder.Default");
    expect((await resolveEntry("D:\\App.lnk", { aumids: ["Vendor.App.Win32"], target: "D:\\app.exe" }, entry))?.id).toBe(product.id);
    expect((await resolveEntry("shell:AppsFolder\\Vendor.App.Win32", null, entry))?.id).toBe(product.id);
    expect((await resolveEntry("D:\\Unknown.lnk", { target: "D:\\app.exe", version: { companyName: "Other" } }, entry))?.id).toBe("Shell.Program");
    expect((await resolveEntry("D:\\Tool.lnk", { target: "D:\\tool.exe" }, entry))?.id).toBe("Shell.Program");
    expect((await resolveEntry("D:\\Home.lnk", { target: "%USERPROFILE%" }, entry))?.id).toBe("Folder.Home");
    expect((await resolveEntry("D:\\Remote.lnk", { target: "\\\\?\\UNC\\nas\\share\\a.pdf" }, entry))?.id).toBe("File.PDF");
    expect((await resolveEntry("D:\\Bin.lnk", { target: "::{645FF040-5081-101B-9F08-00AA002F954E}" }, entry))?.id).toBe("Shell.RecycleBin");
    expect((await resolveEntry("::{20D04FE0-3AEA-1069-A2D8-08002B30309D}", null, entry))?.id).toBe("Shell.Computer");
    expect(await resolveEntry("D:\\Broken.lnk", null, entry)).toBeNull();
    expect(await resolveEntry("D:\\Broken.url", {}, entry)).toBeNull();
  });

  it("resolves built-in IDs only without a catalog", async () => {
    const { catalog: _catalog, ...builtinOnly } = { ...context, isDirectory: () => Promise.resolve(false) };
    expect((await resolveEntry("D:\\App.lnk", { aumids: ["Vendor.App.Win32"] }, builtinOnly))?.id).toBe("Shell.Program");
    expect((await resolveEntry("D:\\Site.url", { urls: ["https://example.com/"] }, builtinOnly))?.id).toBe("Shell.Web");
    expect((await resolveEntry("D:\\Report.lnk", { target: "D:\\report.pdf" }, builtinOnly))?.id).toBe("File.PDF");
    expect(resolveItem({ fileName: "notes.docx" }, builtinOnly)?.id).toBe("File.DOCX");
  });
});
