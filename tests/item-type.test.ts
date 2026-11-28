import { describe, expect, it } from "vitest";
import { ITEM_TYPES } from "../src/data/item-types.ts";
import { isItemType, itemTypeLineage, itemTypeOfExtension, itemTypeRecord } from "../src/index.ts";
import { buildShellLink } from "../src/testing/index.ts";
import { classifyEntry, classifyItem, itemTypeOfPath, itemTypeOfShellLocation, knownFolderPaths, parseShellLink, shortcutEvidence } from "../src/windows/index.ts";

const environment = {
  USERPROFILE: "C:\\Users\\me",
  APPDATA: "C:\\Users\\me\\AppData\\Roaming",
  ProgramData: "C:\\ProgramData",
  ProgramFiles: "C:\\Program Files",
  SystemRoot: "D:\\Windows"
};

describe("the item type vocabulary", () => {
  const guid = /^\{[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\}$/;

  it("holds well-formed, unique types whose parents exist", () => {
    const types = ITEM_TYPES.map((record) => record.type);
    expect(new Set(types).size).toBe(types.length);
    for (const type of types) {
      expect(isItemType(type), type).toBe(true);
      for (const ancestor of itemTypeLineage(type)) expect(itemTypeRecord(ancestor), `${type} → ${ancestor}`).toBeDefined();
    }
  });

  it("keeps every standard identifier on exactly one type", () => {
    const owners = new Map<string, string>();
    const claim = (key: string, type: string) => {
      expect(owners.get(key), `${key} on ${type}`).toBeUndefined();
      owners.set(key, type);
    };
    for (const record of ITEM_TYPES) {
      if (record.extensions) expect(record.type.startsWith("file/"), record.type).toBe(true);
      for (const extension of record.extensions ?? []) {
        expect(extension, record.type).toMatch(/^[a-z0-9]+$/);
        claim(`extension:${extension}`, record.type);
      }
      for (const id of [...(record.windows?.knownFolders ?? []), ...(record.windows?.clsids ?? [])]) {
        expect(id, record.type).toMatch(guid);
        claim(`guid:${id}`, record.type);
      }
      for (const name of record.windows?.shellNames ?? []) claim(`shell:${name.toLowerCase()}`, record.type);
    }
  });
});

describe("item type helpers", () => {
  it("walks a type up to its root and rejects malformed ids", () => {
    expect(itemTypeLineage("folder/downloads")).toEqual(["folder/downloads", "folder"]);
    expect(itemTypeLineage("program")).toEqual(["program"]);
    expect(isItemType("Folder/Downloads")).toBe(false);
    expect(isItemType("Google.Chrome")).toBe(false);
    expect(isItemType("file//image")).toBe(false);
  });

  it("names a file by its extension, or plain file", () => {
    expect(itemTypeOfExtension(".PNG")).toBe("file/image");
    expect(itemTypeOfExtension("ts")).toBe("file/code");
    expect(itemTypeOfExtension("xyz")).toBe("file");
    expect(itemTypeOfExtension("EXE")).toBe("program");
    expect(itemTypeOfExtension(".msc")).toBe("program");
  });
});

describe("itemTypeOfPath", () => {
  const context = { environment };

  it("names drives, network shares, and known folders", () => {
    expect(itemTypeOfPath("D:\\", context)).toBe("drive/system");
    expect(itemTypeOfPath("E:", { environment: { ...environment, SystemDrive: "E:" } })).toBe("drive/system");
    expect(itemTypeOfPath("E:", context)).toBe("drive");
    expect(itemTypeOfPath("\\\\nas\\media\\", context)).toBe("drive/network");
    expect(itemTypeOfPath("\\\\?\\UNC\\nas\\media", context)).toBe("drive/network");
    expect(itemTypeOfPath("\\\\?\\C:\\Users\\me\\Downloads", context)).toBe("folder/downloads");
    expect(itemTypeOfPath("C:\\Users\\me\\Downloads", context)).toBe("folder/downloads");
    expect(itemTypeOfPath("%USERPROFILE%\\desktop\\", context)).toBe("folder/desktop");
    expect(itemTypeOfPath("C:\\Users\\me", context)).toBe("folder/home");
    expect(itemTypeOfPath("C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs", context)).toBe("folder/start-menu");
  });

  it("names Shell parsing names by their last CLSID or known folder name", () => {
    expect(itemTypeOfPath("::{645ff040-5081-101b-9f08-00aa002f954e}", context)).toBe("place/recycle-bin");
    expect(itemTypeOfPath("shell:::{20D04FE0-3AEA-1069-A2D8-08002B30309D}\\::{21EC2020-3AEA-1069-A2DD-08002B30309D}", context)).toBe("place/control-panel");
    expect(itemTypeOfPath("::{26EE0668-A00A-44D7-9371-BEB064C98683}\\8\\::{00000000-1111-2222-3333-444444444444}", context)).toBe("place");
    expect(itemTypeOfPath("::{26EE0668-A00A-44D7-9371-BEB064C98683}\\8", context)).toBe("place");
    expect(itemTypeOfPath("shell:My Pictures", context)).toBe("folder/pictures");
    expect(itemTypeOfPath("shell:Downloads\\Installers", context)).toBe("folder");
    expect(itemTypeOfShellLocation("shell:Downloads\\a.PDF")).toBe("file/document");
    expect(itemTypeOfShellLocation("shell:SendTo\\tool.exe")).toBe("program");
    expect(itemTypeOfPath("shell:NoSuchFolder", context)).toBe("place");
    expect(itemTypeOfPath("shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App", context)).toBe("program");
    expect(itemTypeOfShellLocation("::{4234D49B-0245-4DF3-B780-3893943456E1}\\Chrome")).toBe("program");
    expect(itemTypeOfShellLocation("shell:::{4234D49B-0245-4DF3-B780-3893943456E1}\\Chrome")).toBe("program");
  });

  it("names programs, folders, and files, trusting a directory check over the extension", () => {
    expect(itemTypeOfPath("C:\\Tools\\tool.exe", context)).toBe("program");
    expect(itemTypeOfPath("C:\\Windows\\System32\\compmgmt.msc", context)).toBe("program");
    expect(itemTypeOfPath("D:\\Projects", context)).toBe("folder");
    expect(itemTypeOfPath("D:\\Projects", { ...context, directory: false })).toBe("file");
    expect(itemTypeOfPath("D:\\site.v2", { ...context, directory: true })).toBe("folder");
    expect(itemTypeOfPath("D:\\clip.MOV", context)).toBe("file/video");
    expect(itemTypeOfPath("D:\\data.bin", context)).toBe("file");
  });

  it("adds the known folder paths Windows reports to the defaults", () => {
    const knownFolders = knownFolderPaths(environment, (id) => (id === "{374DE290-123F-4565-9164-39C4925E467B}" ? "E:\\Downloads" : null));
    expect(itemTypeOfPath("E:\\Downloads", { environment, knownFolders })).toBe("folder/downloads");
    expect(itemTypeOfPath("C:\\Users\\me\\Downloads", { environment, knownFolders })).toBe("folder/downloads");
    expect(itemTypeOfPath("C:\\Users\\me\\Documents", { environment, knownFolders })).toBe("folder/documents");
  });
});

describe("classifyItem", () => {
  const classify = (link: Parameters<typeof buildShellLink>[0], directory?: boolean) => {
    const info = parseShellLink(buildShellLink(link));
    return info === null ? null : classifyItem(shortcutEvidence(info, environment), { environment, ...(directory !== undefined ? { directory } : {}) });
  };

  it("reads a shortcut to a single shell folder as its parsing name", () => {
    expect(parseShellLink(buildShellLink({ shellFolder: "{645FF040-5081-101B-9F08-00AA002F954E}" }))).toEqual({
      targetPath: "::{645FF040-5081-101B-9F08-00AA002F954E}"
    });
    expect(shortcutEvidence({ targetPath: "::{645FF040-5081-101B-9F08-00AA002F954E}" }, environment)).toEqual({ target: "::{645FF040-5081-101B-9F08-00AA002F954E}" });
    expect(classify({ shellFolder: "{645FF040-5081-101B-9F08-00AA002F954E}" })).toBe("place/recycle-bin");
    expect(classify({ shellFolder: "{26EE0668-A00A-44D7-9371-BEB064C98683}" })).toBe("place/control-panel");
    expect(classify({ shellFolder: "{00000000-1111-2222-3333-444444444444}" })).toBe("place");
  });

  it("unwraps explorer.exe <location> into the location, never File Explorer", () => {
    const explorer = "C:\\Windows\\explorer.exe";
    const evidence = shortcutEvidence({ targetPath: explorer, arguments: "shell:::{20D04FE0-3AEA-1069-A2D8-08002B30309D}" }, environment);
    expect(evidence).toEqual({ launcher: "explorer", target: "shell:::{20D04FE0-3AEA-1069-A2D8-08002B30309D}" });
    expect(classify({ target: explorer, args: "::{20d04fe0-3aea-1069-a2d8-08002b30309d}\\::{21EC2020-3AEA-1069-A2DD-08002B30309D}" })).toBe("place/control-panel");
    expect(classify({ target: explorer, args: "shell:RecycleBinFolder" })).toBe("place/recycle-bin");
    expect(classify({ target: explorer, args: "shell:My Pictures" })).toBe("folder/pictures");
    expect(classify({ target: explorer, args: "/e, \"D:\\Projects\"" })).toBe("folder");
    expect(classify({ target: explorer, args: "/select,\"D:\\Media\\clip.mov\"" })).toBe("folder");
    expect(classify({ target: explorer, args: "file:///D:/Media/clip.mov" })).toBe("file/video");
    expect(shortcutEvidence({ targetPath: explorer, arguments: "ms-settings:display" }, environment)).toEqual({ launcher: "explorer", urls: ["ms-settings:display"] });
    expect(shortcutEvidence({ targetPath: explorer }, environment)).toEqual({ target: explorer, paths: [explorer], exeNames: ["explorer.exe"] });
  });

  it("names programs, web addresses, and what a shortcut points at", () => {
    expect(classifyItem({ aumids: ["SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"] }, { environment })).toBe("program");
    expect(classifyItem({ urls: ["steam://rungameid/570"] }, { environment })).toBe("program");
    expect(classifyItem({ urls: ["https://example.com/"] }, { environment })).toBe("web");
    expect(classifyItem({ urls: ["FTP://files.example.com/"] }, { environment })).toBe("web");

    expect(classify({ target: "C:\\Tools\\tool.exe" })).toBe("program");
    expect(classify({ target: "D:\\Media\\clip.mov" })).toBe("file/video");
    expect(classify({ target: "D:\\Games\\云更新" }, true)).toBe("folder");
    expect(classifyItem({}, { environment })).toBeNull();
  });
});

describe("classifyEntry", () => {
  const asked: string[] = [];
  const context = {
    environment,
    isDirectory: (path: string) => {
      asked.push(path);
      return Promise.resolve(path === "D:\\site.v2" || path === "D:\\Projects");
    }
  };

  it("types a desktop entry by what a shortcut opens, else by itself, probing only where the type depends on it", async () => {
    asked.length = 0;
    expect(await classifyEntry("D:\\site.v2", null, context)).toBe("folder");
    expect(await classifyEntry("D:\\notes", null, context)).toBe("file");
    expect(await classifyEntry("D:\\tool.exe", null, context)).toBe("program");
    expect(await classifyEntry("D:\\Projects.lnk", { target: "D:\\Projects" }, context)).toBe("folder");
    expect(await classifyEntry("D:\\Clip.lnk", { target: "D:\\clip.mov" }, context)).toBe("file/video");
    expect(await classifyEntry("D:\\Bin.lnk", { target: "::{645FF040-5081-101B-9F08-00AA002F954E}" }, context)).toBe("place/recycle-bin");
    expect(await classifyEntry("::{20D04FE0-3AEA-1069-A2D8-08002B30309D}", null, context)).toBe("place/computer");
    expect(await classifyEntry("D:\\Broken.lnk", null, context)).toBeNull();
    expect(asked).toEqual(["D:\\site.v2", "D:\\notes", "D:\\Projects"]);
  });
});
