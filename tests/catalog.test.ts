import { describe, expect, it } from "vitest";
import {
  appIdKey,
  createAppCatalog,
  exeNameKey,
  isAppId,
  pathKey,
  SOURCE_KINDS,
  steamAppIdOfUrl,
  validateDataset,
  type AppIdentity,
  type AppIdentityDataset
} from "../src/index.ts";
import { packageFamilyOfAumid } from "../src/keys.ts";
import { APP_IDENTITY_DATASET } from "../src/data/index.ts";

const provenance = { origin: "curated", reviewed: "2026-11-27" };
const identity = (id: string, extra: Partial<AppIdentity> = {}): AppIdentity => ({ id, name: id, ...provenance, ...extra });

describe("app ids", () => {
  it("accepts Provider.Name with up to four segments", () => {
    for (const id of ["Google.Chrome", "Google.Chrome.Canary", "37signals.Basecamp", "CPUID.CPU-Z", "a.b.c.d"]) {
      expect(isAppId(id), id).toBe(true);
    }
  });

  it("rejects single segments, empty or punctuated segments, and five segments", () => {
    for (const id of ["Chrome", "Google.", ".Chrome", "Google..Chrome", "Google.Chrome!", "-x.y", "a.b.c.d.e", "Google Chrome.X"]) {
      expect(isAppId(id), id).toBe(false);
    }
    expect(isAppId(`A.${"b".repeat(127)}`)).toBe(false);
  });

  it("compares case-insensitively", () => {
    expect(appIdKey(" Google.Chrome ")).toBe("google.chrome");
  });

  it("lists the recognition sources, then the mapping sources", () => {
    expect(SOURCE_KINDS).toEqual(["windows-exe", "windows-app", "steam", "url", "android", "ios", "macos", "winget"]);
  });

});

describe("keys", () => {
  it("normalizes executables, paths, and packaged AUMIDs", () => {
    expect(exeNameKey("C:\\Apps\\Chrome.EXE")).toBe("chrome.exe");
    expect(exeNameKey(" D:\\Tools/bin/App.EXE ")).toBe("app.exe");
    expect(exeNameKey("D:/Tools\\")).toBe("");
    expect(pathKey("D:/Games//Other/launcher.exe\\")).toBe("d:\\games\\other\\launcher.exe");
    expect(packageFamilyOfAumid("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify")).toBe("SpotifyAB.SpotifyMusic_zpdnekdrzrea0");
    expect(packageFamilyOfAumid("Microsoft.Windows.Explorer")).toBeNull();
  });

  it("reads Steam app ids from launch URLs only", () => {
    expect(steamAppIdOfUrl("steam://rungameid/367520")).toBe("367520");
    expect(steamAppIdOfUrl("STEAM://run/570//-novid")).toBe("570");
    expect(steamAppIdOfUrl("steam://launch/730/dialog")).toBe("730");
    expect(steamAppIdOfUrl("steam://rungameid/12345678901234567890")).toBeNull();
    expect(steamAppIdOfUrl("steam://rungameid/0")).toBeNull();
    expect(steamAppIdOfUrl("steam://store/570")).toBeNull();
    expect(steamAppIdOfUrl("https://store.steampowered.com/app/570/")).toBeNull();
  });
});

describe("validateDataset", () => {
  const today = "2026-11-27";
  const now = new Date();
  const actualToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  it("accepts the bundled dataset", () => {
    expect(validateDataset(APP_IDENTITY_DATASET, { today: actualToday })).toEqual([]);
  });

  it("reports registry problems: ids, aliases, variants, provenance", () => {
    const problems = validateDataset(
      {
        ids: [
          identity("A.One", { aliases: ["A.Old"] }),
          identity("a.one"),
          identity("B.Two", { aliases: ["A.Old"] }),
          identity("C.Three", { variantOf: "No.Such" }),
          identity("D.Four", { variantOf: "D.Four" }),
          identity("E.Five", { origin: "Hand Made", reviewed: "2999-01-01" }),
          identity("F.Six", { variantOf: "A.Old", reviewed: "2026-02-30" }),
          identity("NoDot")
        ],
        sources: {}
      },
      { today }
    );
    expect(problems).toEqual([
      `"a.one": id "a.one" is already used by "A.One"`,
      `"B.Two": id "A.Old" is already used by "A.One"`,
      `"NoDot": "NoDot" is not an app id`,
      `"C.Three": variantOf "No.Such" is not registered`,
      `"D.Four": an identity cannot be a variant of itself`,
      `"E.Five": origin "Hand Made" must be a lowercase slug`,
      `"E.Five": reviewed date 2999-01-01 is in the future`,
      `"F.Six": reviewed must be a YYYY-MM-DD date`,
      `"F.Six": variantOf "A.Old" is an alias of "A.One"`
    ]);

  });

  it("reports source problems: references, formats, generic names, and conflicts", () => {
    const problems = validateDataset(
      {
        ids: [identity("A.One", { aliases: ["A.Old"] }), identity("B.Two")],
        sources: {
          "windows-exe": [
            { id: "A.One", exe: "Chrome.exe", ...provenance },
            { id: "A.One", exe: "launcher.exe", ...provenance },
            { id: "A.One", exe: "launcher.exe", company: "Riot Games", ...provenance },
            { id: "B.Two", exe: "launcher.exe", company: "riot games", ...provenance },
            { id: "B.Two", exe: "tool.exe", path: "Vendor\\tool.exe", ...provenance },
            { id: "B.Two", path: "tool.exe", ...provenance },
            { id: "B.Two", path: "%Nope%\\Vendor\\tool.exe", ...provenance },
            { id: "B.Two", path: "*\\tool.exe", ...provenance },
            { id: "A.One", path: "Riot Games\\launcher.exe", ...provenance },
            { id: "B.Two", path: "riot games/LAUNCHER.exe", ...provenance },
            { id: "No.Such", exe: "x.exe", ...provenance },
            { id: "A.Old", exe: "y.exe", ...provenance }
          ],
          "windows-app": [
            { id: "A.One", aumid: "Pub.X_abcdefghijklm!App", ...provenance },
            { id: "A.One", aumid: "com.electron.app", ...provenance },
            { id: "B.Two", msix: "not-a-family", ...provenance },
            { id: "B.Two", ...provenance }
          ],
          android: [
            { id: "A.One", package: "not a package", ...provenance },
            { id: "A.One", package: "com.x", ...provenance },
            { id: "A.One", package: "COM.X", ...provenance }
          ],
          ios: [{ id: "A.One", appStoreId: "abc", ...provenance }],
          steam: [
            { id: "A.One", appId: "570", ...provenance },
            { id: "B.Two", appId: "570", ...provenance },
            { id: "B.Two", appId: "0570", ...provenance }
          ]
        }
      },
      { today }
    );
    expect(problems).toEqual([
      `windows-exe "Chrome.exe" → "A.One": exe must be a lowercase program file name (.exe, .msc, .cpl)`,
      `windows-exe "launcher.exe" → "A.One": generic executable needs a company, product, or args condition, or a path`,
      `windows-exe "tool.exe" → "B.Two": needs exactly one of exe and path`,
      `windows-exe "tool.exe" → "B.Two": path pattern needs a folder and the program`,
      `windows-exe "%Nope%\\Vendor\\tool.exe" → "B.Two": unknown folder placeholder %nope%`,
      `windows-exe "*\\tool.exe" → "B.Two": a suffix pattern needs at least one named folder`,
      `windows-exe "x.exe" → "No.Such": "No.Such" is not a registered id`,
      `windows-exe "y.exe" → "A.Old": "A.Old" is not a registered id (it is an alias)`,
      `windows-exe "launcher.exe" → "B.Two": the same conditions already identify "A.One"`,
      `windows-exe "riot games/LAUNCHER.exe" → "B.Two": the same conditions already identify "A.One"`,
      `windows-app "Pub.X_abcdefghijklm!App" → "A.One": a packaged aumid belongs in msix as its package family name`,
      `windows-app "com.electron.app" → "A.One": generic aumid is ambiguous`,
      `windows-app "not-a-family" → "B.Two": invalid package family name`,
      `windows-app "" → "B.Two": needs exactly one of aumid and msix`,
      `steam "570" → "B.Two": already identifies "A.One"`,
      `steam "0570" → "B.Two": invalid Steam app id`,
      `android "not a package" → "A.One": invalid android id`,
      `android "COM.X" → "A.One": duplicate entry`,
      `ios "abc" → "A.One": invalid ios id`
    ]);
  });
});

describe("createAppCatalog", () => {
  const dataset: AppIdentityDataset = {
    ids: [
      identity("Vendor.App", { aliases: ["Vendor.OldApp"] }),
      identity("Vendor.App.Beta", { variantOf: "Vendor.App" }),
      identity("Riot.Client"),
      identity("Other.Launcher"),
      identity("Os.Calculator"),
      identity("Tencent.LeagueOfLegends"),
      identity("Xiaomi.PCManager"),
      identity("Vendor.Tool"),
      identity("Os.Services"),
      identity("Spyder.Spyder"),
      identity("Os.ResourceMonitor"),
      identity("Os.CommandPrompt"),
      identity("Vendor.DevPrompt")
    ],
    sources: {
      "windows-exe": [
        { id: "Vendor.App", exe: "app.exe", ...provenance },
        { id: "Vendor.App.Beta", exe: "app-beta.exe", ...provenance },
        { id: "Riot.Client", exe: "launcher.exe", company: "Riot Games", ...provenance },
        { id: "Riot.Client", path: "Riot Games\\launcher.exe", company: "Riot Games", ...provenance },
        { id: "Other.Launcher", exe: "launcher.exe", product: "Other Launcher", ...provenance },
        { id: "Tencent.LeagueOfLegends", path: "英雄联盟\\WeGameLauncher\\launcher.exe", ...provenance },
        { id: "Xiaomi.PCManager", path: "XiaomiPCManager\\*\\XiaomiPcManager.exe", ...provenance },
        { id: "Vendor.Tool", path: "%ProgramFiles%\\Vendor\\**\\*.exe", ...provenance },
        { id: "Os.Services", exe: "services.msc", ...provenance },
        { id: "Spyder.Spyder", exe: "pythonw.exe", args: "spyder-script.py", ...provenance },
        { id: "Os.ResourceMonitor", exe: "perfmon.exe", args: "/res", ...provenance },
        { id: "Os.CommandPrompt", exe: "cmd.exe", args: "", ...provenance },
        { id: "Vendor.DevPrompt", exe: "cmd.exe", args: "vsdevcmd.bat", ...provenance }
      ],
      steam: [{ id: "Vendor.App", appId: "367520", ...provenance }],
      "windows-app": [
        { id: "Vendor.App", aumid: "Vendor.App.Win32", ...provenance },
        { id: "Vendor.App", msix: "Vendor.App_abcdefghijklm", ...provenance }
      ],
      android: [
        { id: "Vendor.App", package: "com.vendor.app", ...provenance },
        { id: "Os.Calculator", package: "com.google.android.calculator", relation: "counterpart", ...provenance }
      ]
    }
  };
  const catalog = createAppCatalog(dataset);

  it("looks identities up by id or alias and walks variants to their product", () => {
    expect(catalog.get("vendor.oldapp")?.id).toBe("Vendor.App");
    expect(catalog.productOf("Vendor.App.Beta")?.id).toBe("Vendor.App");
    expect(catalog.lineage("Vendor.App.Beta").map((entry) => entry.id)).toEqual(["Vendor.App.Beta", "Vendor.App"]);
  });

  it("maps products through mapping sources, falling back from a variant and keeping counterparts apart", () => {
    expect(catalog.mapped("android", "Vendor.App.Beta")).toEqual(["com.vendor.app"]);
    expect(catalog.mapped("android", "Os.Calculator")).toEqual([]);
    expect(catalog.mapped("android", "Os.Calculator", { counterparts: true })).toEqual(["com.google.android.calculator"]);
    expect(catalog.byMapped("android", "COM.VENDOR.APP").map((entry) => entry.id)).toEqual(["Vendor.App"]);
    expect(catalog.byMapped("android", "com.google.android.calculator")).toEqual([]);
    expect(catalog.byMapped("android", "com.google.android.calculator", { counterparts: true }).map((entry) => entry.id)).toEqual(["Os.Calculator"]);
    expect(catalog.mapped("ios", "Vendor.App")).toEqual([]);
  });

  it("recognizes executables, with conditions narrowing shared names and raising strength", () => {
    expect(catalog.resolve({ exeNames: ["C:\\x\\APP.exe"] })).toMatchObject({ id: "Vendor.App", source: "windows-exe", rule: "exe", strength: "weak", conditions: [] });
    expect(catalog.resolve({ exeNames: ["launcher.exe"] })).toBeNull();
    expect(catalog.resolve({ exeNames: ["launcher.exe"], version: { companyName: "Riot Games, Inc." } })).toMatchObject({
      id: "Riot.Client",
      strength: "medium",
      conditions: ["company"]
    });
    expect(
      catalog.resolve({
        exeNames: ["launcher.exe"],
        paths: ["D:\\Riot Games\\launcher.exe"],
        version: { companyName: "Riot Games, Inc." }
      })
    ).toMatchObject({ id: "Riot.Client", rule: "path", strength: "strong", conditions: ["path", "company"] });
    expect(catalog.resolve({ exeNames: ["launcher.exe"], version: { productName: "Other Launcher 2" } })?.id).toBe("Other.Launcher");
  });

  it("tells a host launched without arguments from the same host running something", () => {
    expect(catalog.resolve({ exeNames: ["cmd.exe"] })).toMatchObject({ id: "Os.CommandPrompt", conditions: ["args"] });
    expect(catalog.resolve({ exeNames: ["cmd.exe"], arguments: '/k "C:\\VS\\Common7\\Tools\\VsDevCmd.bat"' })?.id).toBe("Vendor.DevPrompt");
    expect(catalog.resolve({ exeNames: ["cmd.exe"], arguments: "/c build.bat" })).toBeNull();
  });

  it("recognizes what a generic host runs by its launch arguments", () => {
    expect(catalog.resolve({ exeNames: ["pythonw.exe"], arguments: "D:\\ProgramData\\anaconda3\\Scripts\\Spyder-Script.py" })).toMatchObject({
      id: "Spyder.Spyder",
      rule: "exe",
      strength: "medium",
      conditions: ["args"]
    });
    expect(catalog.resolve({ exeNames: ["pythonw.exe"], arguments: "other.py" })).toBeNull();
    expect(catalog.resolve({ exeNames: ["pythonw.exe"] })).toBeNull();
    expect(catalog.resolve({ exeNames: ["perfmon.exe"], arguments: "/res" })?.id).toBe("Os.ResourceMonitor");
    expect(catalog.resolve({ exeNames: ["perfmon.exe"] })).toBeNull();
  });

  it("ranks a whole-folder path below an exact program name, and recognizes .msc consoles", () => {
    const paths = ["C:\\Program Files\\Vendor\\bin\\app.exe", "%ProgramFiles%\\Vendor\\bin\\app.exe"];
    expect(catalog.resolve({ exeNames: ["app.exe"], paths })).toMatchObject({ id: "Vendor.App", rule: "exe", strength: "weak" });
    expect(catalog.resolve({ exeNames: ["other.exe"], paths: paths.map((path) => path.replace("app.exe", "other.exe")) })).toMatchObject({
      id: "Vendor.Tool",
      rule: "path",
      strength: "weak",
      conditions: []
    });
    expect(catalog.resolve({ exeNames: ["services.msc"] })?.id).toBe("Os.Services");
  });

  it("counts a partial-wildcard program segment as a path condition, like an exact name", () => {
    const toolbox = createAppCatalog({
      ids: [identity("Tuba.Toolbox"), identity("By.Name")],
      sources: {
        "windows-exe": [
          { id: "Tuba.Toolbox", path: "图吧工具箱*\\图吧工具箱*.exe", ...provenance },
          { id: "By.Name", exe: "图吧工具箱2025.exe", company: "Tuba", ...provenance }
        ]
      }
    });
    expect(toolbox.resolve({ paths: ["D:\\Tools\\图吧工具箱2025\\图吧工具箱2025.exe"] })).toMatchObject({
      id: "Tuba.Toolbox",
      rule: "path",
      strength: "medium",
      conditions: ["path"]
    });
    expect(
      toolbox.resolve({ exeNames: ["图吧工具箱2025.exe"], paths: ["D:\\Tools\\图吧工具箱2025\\图吧工具箱2025.exe"], version: { companyName: "Tuba" } })?.id
    ).toBe("Tuba.Toolbox");
  });

  it("breaks ties between sources in favor of the item's own declarations", () => {
    const tie = createAppCatalog({
      ids: [identity("Item.Declared"), identity("Program.Named")],
      sources: {
        url: [{ id: "Item.Declared", url: "https://example.com", ...provenance }],
        "windows-exe": [{ id: "Program.Named", exe: "tool.exe", company: "Program", ...provenance }]
      }
    });
    expect(tie.resolve({ urls: ["https://example.com/x"], exeNames: ["tool.exe"], version: { companyName: "Program Inc." } })?.id).toBe("Item.Declared");
  });

  it("prefers exact AUMIDs over package families and strong declarations over strong programs", () => {
    const mixed = createAppCatalog({
      ids: dataset.ids,
      sources: {
        ...dataset.sources,
        url: [
          { id: "Vendor.Tool", url: "game://launch", ...provenance },
          { id: "Vendor.Tool", url: "https://example.com", ...provenance }
        ]
      }
    });
    const program = { fileName: "D:/Riot Games/Launcher.exe", version: { companyName: "Ｒｉｏｔ  Games" } };
    const urls = ["game://launch/42", "steam://run/367520"];
    expect(mixed.resolve({ ...program, urls, aumids: ["Vendor.App_abcdefghijklm!App", " Vendor.App.Win32 "] })?.rule).toBe("aumid");
    expect(mixed.resolve({ ...program, urls })?.rule).toBe("steam");
    expect(mixed.resolve({ ...program, urls: ["game://launch/42"] })?.rule).toBe("url");
    expect(mixed.resolve({ ...program, urls: ["https://example.com"] })).toMatchObject({ rule: "path", conditions: ["path", "company"] });
  });

  it("rates a web address medium whatever its web scheme, and a launcher URI strong", () => {
    const sites = createAppCatalog({
      ids: [identity("Site.Files"), identity("Game.Launcher")],
      sources: {
        url: [
          { id: "Site.Files", url: "ftp://files.example.com", ...provenance },
          { id: "Game.Launcher", url: "game://launch", ...provenance }
        ]
      }
    });
    expect(sites.resolve({ urls: ["ftp://files.example.com/pub"] })).toMatchObject({ id: "Site.Files", strength: "medium", key: "ftp://files.example.com" });
    expect(sites.resolve({ urls: ["game://launch/42"] })).toMatchObject({ id: "Game.Launcher", strength: "strong" });
  });

  it("lets a path naming the exact program win a tie with an equally conditioned name", () => {
    const tie = createAppCatalog({
      ids: [identity("By.Path"), identity("By.Name")],
      sources: {
        "windows-exe": [
          { id: "By.Name", exe: "tool.exe", company: "Vendor", ...provenance },
          { id: "By.Path", path: "Vendor\\tool.exe", ...provenance }
        ]
      }
    });
    expect(tie.resolve({ exeNames: ["tool.exe"], paths: ["D:\\Vendor\\tool.exe"], version: { companyName: "Vendor" } })).toMatchObject({
      id: "By.Path",
      rule: "path",
      strength: "medium"
    });
  });

  it("keeps an empty args condition apart from no args condition", () => {
    const entries = [
      { id: "A.One", exe: "host.exe", company: "Vendor", ...provenance },
      { id: "B.Two", exe: "host.exe", company: "Vendor", args: "", ...provenance },
      { id: "B.Two", exe: "host.exe", company: "VENDOR ", args: "", ...provenance }
    ];
    expect(validateDataset({ ids: [identity("A.One"), identity("B.Two")], sources: { "windows-exe": entries } }, { today: "2026-11-28" })).toEqual([
      `windows-exe "host.exe" → "B.Two": duplicate entry`
    ]);
  });

  it("recognizes programs by where they are installed", () => {
    expect(catalog.resolve({ exeNames: ["launcher.exe"], paths: ["D:\\WeGameApps\\英雄联盟\\WeGameLauncher\\launcher.exe"] })).toMatchObject({
      id: "Tencent.LeagueOfLegends",
      rule: "path",
      strength: "medium",
      conditions: ["path"],
      key: "d:\\wegameapps\\英雄联盟\\wegamelauncher\\launcher.exe"
    });
    expect(catalog.resolve({ paths: ["D:\\Games\\X英雄联盟\\WeGameLauncher\\launcher.exe"] })).toBeNull();
    expect(catalog.resolve({ paths: ["C:\\Program Files\\MI\\XiaomiPCManager\\5.3.0.334\\XiaomiPcManager.exe"] })?.id).toBe("Xiaomi.PCManager");
    expect(catalog.resolve({ paths: ["C:\\XiaomiPCManager\\a\\b\\XiaomiPcManager.exe"] })).toBeNull();
    expect(catalog.resolve({ paths: ["C:\\Program Files\\Vendor\\bin\\x64\\tool.exe", "%ProgramFiles%\\Vendor\\bin\\x64\\tool.exe"] })?.id).toBe("Vendor.Tool");
    expect(catalog.resolve({ paths: ["%ProgramFiles%\\Vendor\\tool.exe"] })?.id).toBe("Vendor.Tool");
    expect(catalog.resolve({ paths: ["D:\\Vendor\\bin\\tool.exe"] })).toBeNull();
  });

  it("keeps exact paths first on ties but compares every matching rule even at strong strength", () => {
    const custom = createAppCatalog({
      ids: dataset.ids,
      sources: {
        "windows-exe": [
          { id: "Vendor.Tool", path: "Vendor\\app*.exe", company: "Vendor", ...provenance },
          { id: "Vendor.App", path: "Vendor\\app.exe", company: "Vendor", ...provenance },
          { id: "Vendor.App.Beta", exe: "app.exe", company: "Vendor", product: "App", args: "--beta", ...provenance }
        ]
      }
    });
    const paths = [" D:/Vendor//APP.exe ", "d:\\vendor\\app.exe", "%ProgramFiles%\\Vendor\\app.exe"];
    const facts = { paths, exeNames: ["app.exe"], version: { companyName: "Vendor", productName: "App" } };
    expect(custom.resolve(facts)).toMatchObject({ id: "Vendor.App", key: "d:\\vendor\\app.exe", conditions: ["path", "company"] });
    expect(custom.resolve({ ...facts, arguments: "--BETA" })).toMatchObject({ id: "Vendor.App.Beta", conditions: ["company", "product", "args"] });
  });

  it("keeps the first matching name ahead of later names and OriginalFilename", () => {
    const exeNames = [" ", "unknown.exe", "App.EXE", "cmd.exe"];
    expect(catalog.resolve({ exeNames, version: { originalFilename: "cmd.exe" } })).toMatchObject({ id: "Vendor.App", rule: "exe", key: "app.exe" });
  });

  it("recognizes a renamed executable by its PE OriginalFilename", () => {
    expect(catalog.resolve({ exeNames: ["app (1).exe"], version: { originalFilename: "App.exe" } })).toMatchObject({
      id: "Vendor.App",
      rule: "original-filename",
      key: "app.exe"
    });
  });

  it("prefers strong app evidence over a weaker executable match", () => {
    expect(catalog.resolve({ aumids: ["vendor.app.win32"], exeNames: ["app-beta.exe"] })).toMatchObject({ id: "Vendor.App", source: "windows-app", rule: "aumid" });
    expect(catalog.resolve({ aumids: ["Vendor.App_abcdefghijklm!Helper"] })).toMatchObject({ rule: "msix", key: "vendor.app_abcdefghijklm", strength: "strong" });
    expect(catalog.resolve({ aumids: ["Chrome"], exeNames: ["unknown.exe"] })).toBeNull();
  });

  it("recognizes Steam apps by the launch URLs their shortcuts open", () => {
    expect(catalog.resolve({ urls: ["steam://rungameid/367520"] })).toMatchObject({ id: "Vendor.App", source: "steam", rule: "steam", strength: "strong", key: "367520" });
    expect(catalog.resolve({ urls: ["steam://rungameid/1"] })).toBeNull();
    expect(catalog.resolve({ urls: ["https://store.steampowered.com/app/367520/"] })).toBeNull();
  });

  it("uses only the sources a consumer loads", () => {
    const exeOnly = createAppCatalog({ ids: dataset.ids, sources: { "windows-exe": dataset.sources["windows-exe"] ?? [] } });
    expect(exeOnly.resolve({ aumids: ["Vendor.App.Win32"] })).toBeNull();
    expect(exeOnly.mapped("android", "Vendor.App")).toEqual([]);
  });

  it("covers the bundled dataset", () => {
    const bundled = createAppCatalog(APP_IDENTITY_DATASET);
    expect(bundled.resolve({ exeNames: ["Weixin.exe"] })?.id).toBe("Tencent.WeChat");
    expect(bundled.resolve({ aumids: ["SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"] })?.id).toBe("Spotify.Spotify");
    expect(bundled.mapped("android", "Microsoft.Edge")[0]).toBe("com.microsoft.emmx");
    expect(bundled.mapped("android", "Microsoft.Calculator")).toEqual([]);
    expect(bundled.mapped("android", "Microsoft.Calculator", { counterparts: true }).length).toBeGreaterThan(0);
    expect(bundled.byMapped("android", "com.tencent.mm").map((entry) => entry.id)).toEqual(["Tencent.WeChat"]);
  });
});
