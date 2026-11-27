import { describe, expect, it } from "vitest";
import {
  APP_RECORDS,
  appCatalog,
  appIdKey,
  createAppCatalog,
  exeNameKey,
  isAppId,
  packageFamilyOfAumid,
  pathKey,
  validateAppRecords,
  type AppRecord
} from "../src/index.ts";

const record = (overrides: Partial<AppRecord> & Pick<AppRecord, "id">): AppRecord => ({
  name: overrides.id,
  source: "curated",
  reviewed: "2026-11-27",
  ...overrides
});

describe("app ids", () => {
  it("accepts Publisher.Product with up to four segments", () => {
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
});

describe("keys", () => {
  it("normalizes executables, paths, and packaged AUMIDs", () => {
    expect(exeNameKey("C:\\Apps\\Chrome.EXE")).toBe("chrome.exe");
    expect(pathKey("D:/Games//Other/launcher.exe\\")).toBe("d:\\games\\other\\launcher.exe");
    expect(packageFamilyOfAumid("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify")).toBe("SpotifyAB.SpotifyMusic_zpdnekdrzrea0");
    expect(packageFamilyOfAumid("Microsoft.Windows.Explorer")).toBeNull();
    expect(packageFamilyOfAumid("Chrome")).toBeNull();
  });
});

describe("validateAppRecords", () => {
  const today = "2026-11-27";
  const now = new Date();
  const actualToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  it("accepts the bundled dataset", () => {
    expect(validateAppRecords(APP_RECORDS, { today: actualToday })).toEqual([]);
  });

  it("reports duplicate ids and aliases, bad variants, and provenance problems", () => {
    const problems = validateAppRecords(
      [
        record({ id: "A.One", android: ["com.a"], aliases: ["A.Old"] }),
        record({ id: "a.one", android: ["com.b"] }),
        record({ id: "B.Two", android: ["com.c"], aliases: ["A.Old"] }),
        record({ id: "C.Three", android: ["com.d"], variantOf: "No.Such" }),
        record({ id: "D.Four", android: ["com.e"], variantOf: "D.Four" }),
        record({ id: "E.Five", android: ["com.f"], source: "Hand Made", reviewed: "2999-01-01" }),
        record({ id: "NoDot", android: ["com.g"] })
      ],
      { today }
    );
    expect(problems).toEqual([
      `"a.one": id "a.one" is already used by "A.One"`,
      `"B.Two": id "A.Old" is already used by "A.One"`,
      `"NoDot": "NoDot" is not an app id`,
      `"C.Three": variantOf "No.Such" is not a record`,
      `"D.Four": a record cannot be a variant of itself`,
      `"E.Five": source "Hand Made" must be a lowercase slug`,
      `"E.Five": reviewed date 2999-01-01 is in the future`
    ]);
  });

  it("reports malformed, generic, and shared identifiers", () => {
    const problems = validateAppRecords(
      [
        record({ id: "A.One", windows: { exe: ["Chrome.exe", "update.exe"], aumid: ["Pub.X_abcdefghijklm!App", "com.electron.app", "D:\\Apps\\x"] } }),
        record({ id: "B.Two", windows: { exe: ["chrome.exe"], msix: ["not-a-family"], paths: ["relative\\x.exe"] } }),
        record({ id: "C.Three", android: ["not a package", "com.x", "COM.X"], ios: ["abc"], xref: { wikidata: "X1" } }),
        record({ id: "D.Four" }),
        record({ id: "E.Five", windows: { exe: ["dup.exe", "dup.exe"] } })
      ],
      { today }
    );
    expect(problems).toEqual([
      `"A.One": exe "Chrome.exe" must be a lowercase .exe file name`,
      `"A.One": generic executable "update.exe" is ambiguous`,
      `"A.One": packaged aumid "Pub.X_abcdefghijklm!App" belongs in msix as its package family name`,
      `"A.One": generic aumid "com.electron.app" is ambiguous`,
      `"A.One": aumid "D:\\Apps\\x" must be a non-empty id without paths, separators, or spaces`,
      `"B.Two": exe "chrome.exe" already belongs to "A.One"`,
      `"B.Two": invalid package family name "not-a-family"`,
      `"B.Two": path "relative\\x.exe" must be absolute or start with a %Folder% placeholder`,
      `"C.Three": invalid android package "not a package"`,
      `"C.Three": duplicate android package`,
      `"C.Three": invalid iOS app id "abc"`,
      `"C.Three": invalid Wikidata item "X1"`,
      `"D.Four": needs at least one platform identifier`,
      `"E.Five": duplicate exe "dup.exe"`
    ]);
  });
});

describe("createAppCatalog", () => {
  const catalog = createAppCatalog([
    record({
      id: "Vendor.App",
      aliases: ["Vendor.OldApp"],
      windows: {
        exe: ["app.exe"],
        aumid: ["Vendor.App.Win32"],
        msix: ["Vendor.App_abcdefghijklm"],
        paths: ["%ProgramFiles%\\Vendor\\launcher.exe"]
      },
      android: ["com.vendor.app"],
      ios: ["123456789"]
    }),
    record({ id: "Vendor.App.Beta", variantOf: "Vendor.App", windows: { exe: ["app-beta.exe"] } }),
    record({ id: "Other.Tool", windows: { exe: ["tool.exe"] }, android: ["com.vendor.app"] })
  ]);

  it("looks records up by id or alias, case-insensitively", () => {
    expect(catalog.get("vendor.app")?.id).toBe("Vendor.App");
    expect(catalog.get("Vendor.OldApp")?.id).toBe("Vendor.App");
    expect(catalog.get("No.Such")).toBeUndefined();
  });

  it("walks from a variant to its product", () => {
    expect(catalog.productOf("Vendor.App.Beta")?.id).toBe("Vendor.App");
    expect(catalog.productOf("Vendor.App")?.id).toBe("Vendor.App");
    expect(catalog.lineage("Vendor.App.Beta").map((entry) => entry.id)).toEqual(["Vendor.App.Beta", "Vendor.App"]);
    expect(catalog.lineage("Vendor.App").map((entry) => entry.id)).toEqual(["Vendor.App"]);
    expect(catalog.platformIds("Vendor.App.Beta", "android")).toEqual(["com.vendor.app"]);
  });

  it("maps platform ids back to every record listing them", () => {
    expect(catalog.byPlatformId("android", "COM.VENDOR.APP").map((entry) => entry.id)).toEqual(["Vendor.App", "Other.Tool"]);
    expect(catalog.byPlatformId("ios", "123456789").map((entry) => entry.id)).toEqual(["Vendor.App"]);
    expect(catalog.byPlatformId("macos", "x.y")).toEqual([]);
  });

  it("resolves by the strongest rule and reports it", () => {
    expect(catalog.resolve({ aumids: ["vendor.app.win32"], exeNames: ["tool.exe"] })).toMatchObject({
      id: "Vendor.App",
      rule: "aumid",
      strength: "strong"
    });
    expect(catalog.resolve({ aumids: ["Vendor.App_abcdefghijklm!Helper"] })).toMatchObject({ rule: "msix", key: "vendor.app_abcdefghijklm" });
    expect(catalog.resolve({ paths: ["C:\\Program Files\\Vendor\\launcher.exe", "%programfiles%\\vendor\\launcher.exe"], exeNames: ["launcher.exe"] })).toMatchObject({
      id: "Vendor.App",
      rule: "path",
      strength: "medium"
    });
    expect(catalog.resolve({ exeNames: ["update.exe", "C:\\x\\APP-BETA.exe"] })).toMatchObject({ id: "Vendor.App.Beta", rule: "exe", strength: "weak" });
    expect(catalog.resolve({ exeNames: ["unknown.exe"], aumids: ["Chrome"] })).toBeNull();
  });

  it("covers the bundled dataset", () => {
    expect(appCatalog.resolve({ exeNames: ["Weixin.exe"] })?.id).toBe("Tencent.WeChat");
    expect(appCatalog.resolve({ aumids: ["SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"] })?.id).toBe("Spotify.Spotify");
    expect(appCatalog.platformIds("Microsoft.Edge", "android")[0]).toBe("com.microsoft.emmx");
    expect(appCatalog.byPlatformId("android", "com.tencent.mm").map((entry) => entry.id)).toEqual(["Tencent.WeChat"]);
  });
});
