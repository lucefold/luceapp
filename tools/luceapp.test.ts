import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import { createAppCatalog } from "../src/index.ts";
import { buildShellLink } from "../src/testing/index.ts";
import { countFlag, parseAppFilterItems, proposeCandidates, readScanItems, reviewWinget, scanFolders, scoopShortcuts, type WingetIndex } from "./luceapp.ts";
import { nameKey, programSightings, steamSightings } from "./enrich.ts";

void test("candidates pair Scoop shortcuts with appfilter names, skipping known and generic executables", () => {
  const items = parseAppFilterItems(`<resources>
    <!-- <item component="ComponentInfo{com.ignored/x}" drawable="x" name="Ignored"/> -->
    <item component="ComponentInfo{io.anytype.app/x}" drawable="anytype" name="Anytype" />
    <item component="ComponentInfo{com.cpuid.cpu_z/x}" drawable="cpu_z" name="CPU Z" />
    <item component="ComponentInfo{com.known/x}" drawable="k" name="Known App" />
    <item component="ComponentInfo{com.generic/x}" drawable="g" name="Updater" />
  </resources>`);
  assert.equal(items.length, 4);
  const shortcuts = [
    ...scoopShortcuts("anytype", { shortcuts: [["Anytype.exe", "Anytype"]] }),
    ...scoopShortcuts("cpu-z", { architecture: { "64bit": { shortcuts: [["cpuz_x64.exe", "CPU-Z"]] } } }),
    ...scoopShortcuts("known", { shortcuts: [["known.exe", "Known App"]] }),
    ...scoopShortcuts("updater", { shortcuts: [["bin\\update.exe", "Updater"], ["readme.txt", "Updater docs"]] })
  ];
  assert.deepEqual(
    proposeCandidates(shortcuts, items, new Set(["known.exe"])).map((candidate) => [candidate.exe, candidate.android]),
    [
      ["anytype.exe", ["io.anytype.app"]],
      ["cpuz_x64.exe", ["com.cpuid.cpu_z"]]
    ]
  );
  assert.equal(nameKey("Don't Sleep!"), "dontsleep");
  assert.equal(nameKey("Café"), "cafe");
});

void test("winget review reports listed ids the index lacks and unlisted matches", () => {
  const index: WingetIndex = {
    ids: new Set(["vendor.app", "vendor.app.beta", "other.thing"]),
    byFamily: (family) => (family === "vendor.app_abcdefghijklm" ? ["Vendor.App"] : []),
    byCommand: (command) => (command === "app" ? ["Vendor.App.Beta"] : []),
    byName: (key) => (key === "vendorapp" ? ["Vendor.App", "Other.Thing"] : []),
    describe: () => null,
    familiesOf: () => []
  };
  const p = { origin: "curated", reviewed: "2026-11-27" };
  const reviews = reviewWinget(
    {
      ids: [
        { id: "Vendor.App", name: "Vendor App", ...p },
        { id: "Quiet.One", name: "Quiet", ...p }
      ],
      sources: {
        "windows-exe": [{ id: "Vendor.App", exe: "app.exe", ...p }],
        "windows-app": [{ id: "Vendor.App", msix: "Vendor.App_abcdefghijklm", ...p }],
        android: [{ id: "Quiet.One", package: "com.quiet", ...p }],
        winget: [
          { id: "Vendor.App", packageId: "Vendor.App", ...p },
          { id: "Vendor.App", packageId: "Vendor.Gone", ...p }
        ]
      }
    },
    index
  );
  assert.deepEqual(reviews, [
    {
      id: "Vendor.App",
      missing: ["Vendor.Gone"],
      candidates: [
        { winget: "Other.Thing", why: ["name"] },
        { winget: "Vendor.App.Beta", why: ["command:app.exe"] }
      ]
    }
  ]);
});

void test("scan resolves shortcuts, internet shortcuts, and programs in the given folders", async () => {
  const root = await mkdtemp(join(tmpdir(), "luceapp-scan-"));
  try {
    await mkdir(join(root, "Programs", "Tencent"), { recursive: true });
    await writeFile(join(root, "Chrome.lnk"), buildShellLink({ target: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", appId: "Chrome" }));
    await writeFile(join(root, "Programs", "Tencent", "Weixin.lnk"), buildShellLink({ target: "D:\\Tencent\\Weixin\\Weixin.exe" }));
    await writeFile(join(root, "Calculator.lnk"), buildShellLink({ target: "C:\\Windows\\explorer.exe", args: "shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App" }));
    await writeFile(join(root, "Dota 2.url"), "[InternetShortcut]\r\nURL=steam://rungameid/570\r\n");
    await writeFile(join(root, "notes.txt"), "ignored");
    await writeFile(join(root, "Notes.lnk"), buildShellLink({ target: "D:\\Docs\\notes.txt" }));
    const report = await scanFolders([{ path: root, layout: "shortcuts" }], { ProgramFiles: "C:\\Program Files" });
    assert.equal(report.scanned, 5);
    assert.equal(report.launchable, 4);
    assert.equal(report.resolved, 4);
    assert.deepEqual(report.byId, { "Google.Chrome": 1, "Microsoft.Calculator": 1, "Tencent.WeChat": 1, "Valve.Dota2": 1, "File.TXT": 1 });
    assert.deepEqual(report.byRule, { aumid: 1, msix: 1, exe: 1, steam: 1, builtin: 1 });
    assert.deepEqual(report.byLauncher, { "apps-folder": 1 });
    assert.equal(report.urls, 1);
    const byFile = new Map(report.items.map((item) => [basename(item.file), item.identity?.id ?? null]));
    assert.deepEqual(Object.fromEntries(byFile), {
      "Calculator.lnk": "Microsoft.Calculator",
      "Chrome.lnk": "Google.Chrome",
      "Dota 2.url": "Valve.Dota2",
      "Notes.lnk": "File.TXT",
      "Weixin.lnk": "Tencent.WeChat"
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

void test("scan resolves every desktop entry and keeps unknown programs and games for enrichment", async () => {
  const root = await mkdtemp(join(tmpdir(), "luceapp-desktop-"));
  try {
    await mkdir(join(root, "Projects", "Inner"), { recursive: true });
    await writeFile(join(root, "Projects", "Inner", "Tool.lnk"), buildShellLink({ target: "D:\\Tools\\tool.exe" }));
    await writeFile(join(root, "desktop.ini"), "[.ShellClassInfo]");
    await writeFile(join(root, "Roadmap.pdf"), "%PDF");
    await writeFile(join(root, "This PC.lnk"), buildShellLink({ shellFolder: "{20D04FE0-3AEA-1069-A2D8-08002B30309D}" }));
    await writeFile(join(root, "Downloads.lnk"), buildShellLink({ target: "C:\\Windows\\explorer.exe", args: "shell:Downloads" }));
    await writeFile(join(root, "Site.url"), "[InternetShortcut]\r\nURL=https://example.com/\r\n");
    await mkdir(join(root, "Archive.lnk"));
    await mkdir(join(root, "Tools.exe"));
    await writeFile(join(root, "Broken.lnk"), "bad link");
    await writeFile(join(root, "Game.url"), "[InternetShortcut]\r\nURL=steam://rungameid/12345\r\n");
    await writeFile(join(root, "Editor.lnk"), buildShellLink({ target: "D:\\Tools\\editor.exe" }));
    await writeFile(join(root, "README"), "text");
    await writeFile(join(root, "Backup.tar.gz"), "archive");
    const catalog = createAppCatalog({ ids: [], sources: {} });
    const report = await scanFolders([{ path: root, layout: "items" }], { USERPROFILE: "C:\\Users\\me", SystemRoot: "C:\\Windows" }, catalog);
    const ids = Object.fromEntries(report.items.map((item) => [basename(item.file), item.identity?.id ?? null]));
    assert.deepEqual(ids, {
      "Archive.lnk": "Folder.Default",
      "Backup.tar.gz": "File.TarGz",
      "Broken.lnk": null,
      "Downloads.lnk": "Folder.Downloads",
      "Editor.lnk": "Shell.Program",
      "Game.url": "Shell.Program",
      Projects: "Folder.Default",
      README: "File.Default",
      "Roadmap.pdf": "File.PDF",
      "Site.url": "Shell.Web",
      "This PC.lnk": "Shell.Computer",
      "Tools.exe": "Folder.Default"
    });
    assert.equal(report.launchable, 3);
    assert.equal(report.resolved, 0);
    assert.equal(report.byId.none, 1);
    assert.equal(report.byId["Shell.Program"], 2);
    const file = join(root, "scan.json");
    await writeFile(file, JSON.stringify(report));
    const items = readScanItems(file);
    assert.deepEqual(programSightings(items, catalog).map((item) => item.exes), [["editor.exe"]]);
    assert.deepEqual(steamSightings(items, catalog), ["12345"]);
    await writeFile(file, JSON.stringify({ byType: {}, items: [] }));
    assert.throws(() => readScanItems(file), /rerun .*scan/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

void test("count flags take positive whole numbers and name the flag otherwise", () => {
  assert.equal(countFlag("limit", undefined, 7), 7);
  assert.equal(countFlag("concurrency", "3", 6), 3);
  for (const value of ["0", "-1", "1.5", "six", ""]) assert.throws(() => countFlag("concurrency", value, 6), /--concurrency needs a positive whole number/);
});
