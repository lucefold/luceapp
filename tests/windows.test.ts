import { describe, expect, it } from "vitest";
import { buildShellLink } from "../src/testing/index.ts";
import { createAppCatalog } from "../src/index.ts";
import {
  fileUrlPath,
  internetShortcutEvidence,
  isShellLink,
  parseInternetShortcut,
  parseShellLink,
  programEvidence,
  programPathForms,
  programVersionTarget,
  readItemEvidence,
  shortcutEvidence
} from "../src/windows/index.ts";
import { appsFolderAumid, resolvePath } from "../src/windows/paths.ts";


const environment = {
  ProgramFiles: "C:\\Program Files",
  "ProgramFiles(x86)": "C:\\Program Files (x86)",
  USERPROFILE: "C:\\Users\\me",
  LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local\\"
};

describe("parseShellLink", () => {
  it("reads the Unicode LinkInfo target, arguments, and AppUserModelID", () => {
    const bytes = buildShellLink({
      target: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      args: "--source-shortcut-location=desktop",
      appId: "Chrome"
    });
    expect(isShellLink(bytes)).toBe(true);
    expect(parseShellLink(bytes)).toEqual({
      targetPath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      arguments: "--source-shortcut-location=desktop",
      appUserModelId: "Chrome"
    });
  });

  it("prefers a Unicode source over a non-ASCII ANSI LinkInfo path", () => {
    const bytes = buildShellLink({ target: "D:\\图吧\\图吧.exe", ansiTarget: true, relativePath: "..\\..\\图吧\\图吧.exe" });
    expect(parseShellLink(bytes)?.targetPath).toBe("..\\..\\图吧\\图吧.exe");
  });

  it("rebuilds the target from the shell item ID list when LinkInfo is absent", () => {
    const bytes = buildShellLink({ idList: { drive: "D:\\", names: ["Program Files (x86)", "Battle.net", "Battle.net Launcher.exe"] } });
    expect(parseShellLink(bytes)?.targetPath).toBe("D:\\Program Files (x86)\\Battle.net\\Battle.net Launcher.exe");
  });

  it("rejects non-links and survives truncation", () => {
    expect(parseShellLink(new Uint8Array([1, 2, 3]))).toBeNull();
    const bytes = buildShellLink({ target: "C:\\x\\app.exe", args: "--flag", appId: "App" });
    for (const length of [0x4c, 0x60, 0x90, bytes.length - 8]) {
      expect(() => parseShellLink(bytes.slice(0, length))).not.toThrow();
    }
  });

  it("skips a malformed LinkInfo and keeps reading the arguments and AUMID", () => {
    const valid = buildShellLink({ args: "--flag", appId: "App" });
    const header = valid.slice(0, 0x4c);
    const view = new DataView(header.buffer);
    view.setUint32(20, view.getUint32(20, true) | 0x2, true);
    const brokenLinkInfo = new Uint8Array(8);
    new DataView(brokenLinkInfo.buffer).setUint32(0, 8, true);
    const bytes = new Uint8Array([...header, ...brokenLinkInfo, ...valid.slice(0x4c)]);
    expect(parseShellLink(bytes)).toEqual({ arguments: "--flag", appUserModelId: "App" });
  });

  it("keeps the RelativePath apart and prefers an absolute source for the target", () => {
    expect(parseShellLink(buildShellLink({ target: "C:\\Apps\\app.exe", relativePath: "..\\Apps\\app.exe" }))).toEqual({
      targetPath: "C:\\Apps\\app.exe",
      relativePath: "..\\Apps\\app.exe"
    });
  });
});

describe("programPathForms", () => {
  it("adds the longest known folder as a portable placeholder", () => {
    expect(programPathForms("C:\\Program Files (x86)\\Steam\\steam.exe", environment)).toEqual([
      "C:\\Program Files (x86)\\Steam\\steam.exe",
      "%ProgramFiles(x86)%\\Steam\\steam.exe"
    ]);
    expect(programPathForms("c:/users/me/AppData/Local/Programs/app/app.exe", environment)).toEqual([
      "c:\\users\\me\\AppData\\Local\\Programs\\app\\app.exe",
      "%LOCALAPPDATA%\\Programs\\app\\app.exe",
      "%USERPROFILE%\\AppData\\Local\\Programs\\app\\app.exe"
    ]);
  });

  it("reads only relevant variables and follows later changes to the environment", () => {
    let enumerations = 0;
    const variables = new Proxy({ systemroot: "D:/Windows", get UNRELATED(): string { throw new Error("unexpected read"); } }, {
      ownKeys(target) { enumerations++; return Reflect.ownKeys(target); }
    });
    expect(programPathForms("%SystemRoot%/System32/tool.exe", variables)).toEqual(["D:\\Windows\\System32\\tool.exe", "%SystemRoot%\\System32\\tool.exe"]);
    expect(enumerations).toBe(1);
    variables.systemroot = "E:\\Windows";
    expect(programPathForms("D:/Windows/System32/tool.exe", variables)).toEqual(["D:\\Windows\\System32\\tool.exe"]);
    expect(programPathForms("%SystemRoot%/System32/tool.exe", variables)[0]).toBe("E:\\Windows\\System32\\tool.exe");
  });

  it("offers every enclosing known folder, so a pattern anchored at any of them matches", () => {
    const forms = programPathForms("C:\\Users\\me\\AppData\\Local\\Vendor\\app.exe", environment);
    expect(createAppCatalog({ ids: [{ id: "Vendor.App", name: "App", origin: "curated", reviewed: "2026-11-28" }], sources: {
      "windows-exe": [{ id: "Vendor.App", path: "%USERPROFILE%\\AppData\\Local\\Vendor\\app.exe", origin: "curated", reviewed: "2026-11-28" }]
    } }).resolve({ paths: forms })).toMatchObject({ id: "Vendor.App", conditions: ["path"] });
  });

  it("resolves a relative path against a folder, never above its root", () => {
    expect(resolvePath("C:\\Users\\me\\Desktop", "..\\..\\Tools\\app.exe")).toBe("C:\\Users\\Tools\\app.exe");
    expect(resolvePath("C:\\Users\\me\\Desktop", ".\\app.exe")).toBe("C:\\Users\\me\\Desktop\\app.exe");
    expect(resolvePath("D:\\a", "..\\..\\..\\x.exe")).toBe("D:\\x.exe");
    expect(resolvePath("\\\\nas\\share\\d", "..\\..\\x.exe")).toBe("\\\\nas\\share\\x.exe");
    expect(resolvePath("D:\\a", "E:\\x.exe")).toBe("E:\\x.exe");
  });

  it("expands %Var% input, keeps unknown paths expanded only, and ignores relative paths", () => {
    expect(programPathForms("%programfiles%\\App\\app.exe", environment)).toEqual([
      "C:\\Program Files\\App\\app.exe",
      "%ProgramFiles%\\App\\app.exe"
    ]);
    expect(programPathForms("D:\\Tools\\x.exe", environment)).toEqual(["D:\\Tools\\x.exe"]);
    expect(programPathForms("app.exe", environment)).toEqual([]);
    expect(programPathForms(undefined, environment)).toEqual([]);
  });
});

describe("shortcutEvidence", () => {
  it("names the target program", () => {
    expect(shortcutEvidence({ targetPath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", appUserModelId: "Chrome" }, environment)).toEqual({
      target: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      aumids: ["Chrome"],
      paths: ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"],
      exeNames: ["chrome.exe"]
    });
  });

  it("unwraps Squirrel Update.exe --processStart shortcuts", () => {
    expect(
      shortcutEvidence({ targetPath: "C:\\Users\\me\\AppData\\Local\\Discord\\Update.exe", arguments: '--processStart "Discord.exe"' }, environment)
    ).toEqual({
      target: "C:\\Users\\me\\AppData\\Local\\Discord\\Update.exe",
      launcher: "squirrel",
      paths: ["C:\\Users\\me\\AppData\\Local\\Discord\\Update.exe", "%LOCALAPPDATA%\\Discord\\Update.exe", "%USERPROFILE%\\AppData\\Local\\Discord\\Update.exe"],
      exeNames: ["discord.exe", "update.exe"]
    });
    expect(shortcutEvidence({ targetPath: "C:\\x\\Update.exe", arguments: "--processStart=Slack.exe --flag" }, {}).exeNames).toEqual([
      "slack.exe",
      "update.exe"
    ]);
  });

  it("reads the app of an explorer.exe AppsFolder shortcut instead of File Explorer", () => {
    expect(
      shortcutEvidence({ targetPath: "C:\\Windows\\explorer.exe", arguments: "shell:AppsFolder\\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify" }, environment)
    ).toEqual({ target: "C:\\Windows\\explorer.exe", launcher: "apps-folder", aumids: ["SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"] });
    expect(
      shortcutEvidence(
        { targetPath: "C:\\Windows\\explorer.exe", arguments: 'shell:::{4234D49B-0245-4DF3-B780-3893943456E1}\\"Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"' },
        environment
      ).aumids
    ).toEqual(["Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"]);
    expect(shortcutEvidence({ targetPath: "C:\\Windows\\explorer.exe" }, environment).exeNames).toEqual(["explorer.exe"]);
    expect(shortcutEvidence({ targetPath: "shell:AppsFolder\\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify" }, environment)).toEqual({
      target: "shell:AppsFolder\\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify",
      launcher: "apps-folder",
      aumids: ["SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"]
    });
    expect(appsFolderAumid('"shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"')).toBe("Microsoft.WindowsCalculator_8wekyb3d8bbwe!App");
    expect(appsFolderAumid("::{4234D49B-0245-4DF3-B780-3893943456E1}\\Chrome")).toBe("Chrome");
    expect(appsFolderAumid("shell:Downloads\\a.exe")).toBeNull();
  });

  it("uses the single AppsFolder destination even if Explorer's link has a different grouping ID", () => {
    const id = "Microsoft.WindowsNotepad_8wekyb3d8bbwe!App";
    const target = `shell:AppsFolder\\${id}`;
    for (const args of [target, `  "${target}"  `, `shell:AppsFolder\\"${id}"`, `/e,${target}`]) {
      const link = { targetPath: "explorer.exe", arguments: args, appUserModelId: "Chrome" };
      expect(shortcutEvidence(link, {}).aumids).toEqual([id]);
    }
    for (const args of [`/select,${target}`, `/select,${target}\\`, `${target} --test`, `${target}\\subfolder`, `https://example.org/?q=${target}`, `"${target}`]) {
      expect(appsFolderAumid(args)).toBeNull();
      expect(shortcutEvidence({ targetPath: "explorer.exe", arguments: args }, {}).aumids).toBeUndefined();
    }
  });

  it("does not turn an unrelated argument or a partial Steam ID into a launched product", () => {
    const other = shortcutEvidence({ targetPath: "other.exe", arguments: "--processStart Discord.exe" }, {});
    expect(other.exeNames).toEqual(["other.exe"]);
    expect(other.launcher).toBeUndefined();
    expect(shortcutEvidence({ targetPath: "Update.exe", arguments: '--processStart "Discord.exe".bak' }, {}).exeNames).toEqual(["update.exe"]);
    expect(shortcutEvidence({ targetPath: "steam.exe", arguments: '-applaunch "570"' }, {}).urls).toEqual(["steam://rungameid/570"]);
    for (const args of ["-applaunch 570abc", "-applaunch 570.1", "-applaunch 570/abc", '--name="example -applaunch 570 arg"', "--url=https://site/?a=steam://run/570"]) {
      expect(shortcutEvidence({ targetPath: "steam.exe", arguments: args }, {}).urls).toBeUndefined();
    }
    expect(shortcutEvidence({ targetPath: "steam.exe", arguments: '"steam://run/570"' }, {}).urls).toEqual(["steam://run/570"]);
  });

  it("gives exeNames only to program files", () => {
    expect(shortcutEvidence({ targetPath: "D:\\Docs\\report.pdf", arguments: "/p" }, environment)).toEqual({
      target: "D:\\Docs\\report.pdf",
      paths: ["D:\\Docs\\report.pdf"],
      arguments: "/p"
    });
    expect(shortcutEvidence({ targetPath: "D:\\Projects" }, environment).exeNames).toBeUndefined();
    expect(shortcutEvidence({ targetPath: "C:\\x\\Update.exe", arguments: '--processStart "notes.txt"' }, {}).exeNames).toEqual(["update.exe"]);
  });

  it("gives web-app shortcuts no browser identity", () => {
    expect(
      shortcutEvidence(
        {
          targetPath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome_proxy.exe",
          arguments: "--profile-directory=Default --app-id=agimnkijcaahngcdmfeangaknmldooml",
          appUserModelId: "Chrome._crx_agimnkijcaahngcdmfeangaknmldooml"
        },
        environment
      )
    ).toEqual({
      target: "C:\\Program Files\\Google\\Chrome\\Application\\chrome_proxy.exe",
      launcher: "web-app",
      aumids: ["Chrome._crx_agimnkijcaahngcdmfeangaknmldooml"]
    });
  });

  it("does not classify installed web apps as their host or third-party proxies as browsers", () => {
    for (const [targetPath, appUserModelId] of [["chrome_proxy.exe", "Chrome"], ["msedge.exe", "MSEdge"]] as const) {
      const web = shortcutEvidence({ targetPath, arguments: "--app-id=example", appUserModelId }, {});
      expect(web).toEqual({ target: targetPath, launcher: "web-app" });
    }
    expect(shortcutEvidence({ targetPath: "local_proxy.exe", arguments: "--app-id=example" }, {}).exeNames).toEqual(["local_proxy.exe"]);
    expect(shortcutEvidence({ targetPath: "msedge.exe", arguments: '"--app-id=example"' }, {}).launcher).toBe("web-app");
    expect(shortcutEvidence({ targetPath: "msedge.exe", arguments: "--app-id=" }, {}).exeNames).toEqual(["msedge.exe"]);
  });

  it("returns empty evidence for an empty link", () => {
    expect(shortcutEvidence({}, environment)).toEqual({});
  });

  it("names an MMC console first, keeps other arguments, and expands %comspec%", () => {
    const windows = { windir: "C:\\Windows", SystemRoot: "C:\\Windows", ComSpec: "C:\\Windows\\system32\\cmd.exe" };
    expect(shortcutEvidence({ targetPath: "%windir%\\System32\\mmc.exe", arguments: '"%windir%\\System32\\virtmgmt.msc"' }, windows)).toEqual({
      target: "C:\\Windows\\System32\\mmc.exe",
      launcher: "mmc",
      paths: ["C:\\Windows\\System32\\virtmgmt.msc", "%SystemRoot%\\System32\\virtmgmt.msc"],
      exeNames: ["virtmgmt.msc", "mmc.exe"],
      arguments: '"%windir%\\System32\\virtmgmt.msc"'
    });
    expect(shortcutEvidence({ targetPath: "C:\\Windows\\System32\\mmc.exe", arguments: "compmgmt.msc /s" }, windows).exeNames).toEqual(["compmgmt.msc", "mmc.exe"]);
    expect(shortcutEvidence({ targetPath: "%comspec%", arguments: '/k "C:\\VS\\Common7\\Tools\\VsDevCmd.bat"' }, windows)).toMatchObject({
      exeNames: ["cmd.exe"],
      arguments: '/k "C:\\VS\\Common7\\Tools\\VsDevCmd.bat"'
    });
    expect(shortcutEvidence({ targetPath: "C:\\Windows\\System32\\cmd.exe", arguments: "   " }, windows).arguments).toBeUndefined();
  });

  it("gives Steam game shortcuts the game's launch URL and no Steam identity", () => {
    const steam = "C:\\Program Files (x86)\\Steam\\steam.exe";
    expect(shortcutEvidence({ targetPath: steam, arguments: "-applaunch 367520 -windowed" }, environment)).toEqual({
      target: steam,
      launcher: "steam",
      urls: ["steam://rungameid/367520"]
    });
    expect(shortcutEvidence({ targetPath: steam, arguments: "steam://rungameid/570" }, environment).urls).toEqual(["steam://rungameid/570"]);
    expect(shortcutEvidence({ targetPath: steam, arguments: "-silent" }, environment).exeNames).toEqual(["steam.exe"]);
  });

  it("treats --app-id as a web app only on Chromium-family hosts, and unwraps --processStartAndWait", () => {
    expect(shortcutEvidence({ targetPath: "D:\\Tools\\sync.exe", arguments: "--app-id=backup" }, {}).exeNames).toEqual(["sync.exe"]);
    expect(shortcutEvidence({ targetPath: "C:\\x\\msedge_proxy.exe", arguments: "--app-id=abc" }, {}).launcher).toBe("web-app");
    expect(shortcutEvidence({ targetPath: "C:\\x\\Update.exe", arguments: '--processStartAndWait "Slack.exe"' }, {}).exeNames).toEqual([
      "slack.exe",
      "update.exe"
    ]);
  });
});

describe("readItemEvidence", () => {
  const files: Record<string, Uint8Array> = {
    "C:\\d\\Chrome.lnk": buildShellLink({ target: "C:\\Apps\\chrome.exe" }),
    "C:\\Users\\me\\Desktop\\Tool.lnk": buildShellLink({ relativePath: "..\\Tools\\tool.exe" }),
    "C:\\Users\\me\\Desktop\\图吧.lnk": buildShellLink({ target: "D:\\图吧\\图吧.exe", ansiTarget: true, relativePath: "..\\..\\..\\图吧\\图吧.exe" }),
    "C:\\d\\Dota.url": new TextEncoder().encode("[InternetShortcut]\nURL=steam://rungameid/570\n"),
    "C:\\d\\broken.lnk": new Uint8Array([1, 2, 3])
  };
  const readFile = (path: string) => (files[path] ? Promise.resolve(files[path]) : Promise.reject(new Error("ENOENT")));

  it("dispatches by extension and never throws", async () => {
    expect((await readItemEvidence("C:\\d\\Chrome.lnk", readFile, {}))?.exeNames).toEqual(["chrome.exe"]);
    expect(await readItemEvidence("C:\\d\\Dota.url", readFile, {})).toEqual({ urls: ["steam://rungameid/570"] });
    expect((await readItemEvidence("C:\\Apps\\Code.EXE", readFile, {}))?.exeNames).toEqual(["code.exe"]);
    expect(await readItemEvidence("C:\\d\\broken.lnk", readFile, {})).toBeNull();
    expect(await readItemEvidence("C:\\d\\missing.url", readFile, {})).toBeNull();
    expect(await readItemEvidence("C:\\d\\notes.txt", readFile, {})).toBeNull();
    expect(await readItemEvidence("shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App", readFile, {})).toEqual({
      target: "shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App",
      launcher: "apps-folder",
      aumids: ["Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"]
    });
    expect(await readItemEvidence("::{645FF040-5081-101B-9F08-00AA002F954E}", readFile, {})).toBeNull();
  });

  it("resolves a target that is only a RelativePath against the shortcut's folder", async () => {
    expect(await readItemEvidence("C:\\Users\\me\\Desktop\\Tool.lnk", readFile, {})).toEqual({
      target: "C:\\Users\\me\\Tools\\tool.exe",
      paths: ["C:\\Users\\me\\Tools\\tool.exe"],
      exeNames: ["tool.exe"]
    });
    expect((await readItemEvidence("C:\\Users\\me\\Desktop\\图吧.lnk", readFile, {}))?.target).toBe("C:\\图吧\\图吧.exe");
  });
});

describe("programVersionTarget", () => {
  it("names an absolute .exe target reached directly or opened by explorer.exe, never another launcher's", () => {
    expect(programVersionTarget({ target: "C:\\Tools\\tool.exe" })).toBe("C:\\Tools\\tool.exe");
    expect(programVersionTarget({ target: "C:\\Tools\\tool.exe", launcher: "explorer" })).toBe("C:\\Tools\\tool.exe");
    expect(programVersionTarget({ target: "C:\\x\\Update.exe", launcher: "squirrel" })).toBeNull();
    expect(programVersionTarget({ target: "..\\Tools\\tool.exe" })).toBeNull();
    expect(programVersionTarget({ target: "C:\\Tools\\tool.msc" })).toBeNull();
  });
});

describe("internet shortcuts", () => {
  it("reads the URL of the [InternetShortcut] section", () => {
    const text = "[{000214A0-0000-0000-C000-000000000046}]\r\nProp3=19,0\r\n[InternetShortcut]\r\nIDList=\r\nURL=steam://rungameid/570\r\nIconFile=C:\\Steam\\dota.ico\r\n";
    expect(parseInternetShortcut(new TextEncoder().encode(text))).toEqual({ url: "steam://rungameid/570" });
    expect(parseInternetShortcut(new TextEncoder().encode("[Other]\nURL=x"))).toBeNull();
    const utf16 = new Uint8Array([0xff, 0xfe, ...new Uint8Array(Buffer.from("[InternetShortcut]\nURL=https://example.com/\n", "utf16le"))]);
    expect(parseInternetShortcut(utf16)).toEqual({ url: "https://example.com/" });
    expect(parseInternetShortcut(new TextEncoder().encode("[InternetShortcut]\nURL=https://first.example/\nURL=https://second.example/\n"))).toEqual({
      url: "https://first.example/"
    });
  });

  it("turns file: URLs into program evidence and keeps other URLs", () => {
    expect(fileUrlPath("file:///C:/Program%20Files/App/app.exe")).toBe("C:\\Program Files\\App\\app.exe");
    expect(fileUrlPath("file://server/share/app.exe")).toBe("\\\\server\\share\\app.exe");
    expect(fileUrlPath("https://example.com")).toBeNull();
    expect(internetShortcutEvidence({ url: "file:///C:/Program%20Files/App/app.exe" }, environment)).toEqual(
      programEvidence("C:\\Program Files\\App\\app.exe", environment)
    );
    expect(internetShortcutEvidence({ url: "steam://rungameid/570" }, environment)).toEqual({ urls: ["steam://rungameid/570"] });
    expect(internetShortcutEvidence({}, environment)).toEqual({});
  });
});

describe("programEvidence", () => {
  it("names the program and its path forms", () => {
    expect(programEvidence("C:\\Tools\\Code.exe", {})).toEqual({ target: "C:\\Tools\\Code.exe", paths: ["C:\\Tools\\Code.exe"], exeNames: ["code.exe"] });
    expect(programEvidence("C:\\Docs\\a.pdf", {})).toEqual({ target: "C:\\Docs\\a.pdf", paths: ["C:\\Docs\\a.pdf"] });
  });
});
