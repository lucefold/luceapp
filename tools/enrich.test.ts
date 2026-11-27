import assert from "node:assert/strict";
import test from "node:test";
import { createAppCatalog, type AppRecord } from "../src/index.ts";
import {
  acceptProposals,
  appleProposal,
  newRecordProposal,
  playPackages,
  programSightings,
  proposeAppleFill,
  proposeMsixFill,
  proposeNewRecords,
  scoopSightings,
  searchTerm,
  type NewRecordCandidates,
  type ProgramSighting,
  type Proposal
} from "./enrich.ts";
import type { AppleApp, AppleClient, DeepSeekClient } from "./services.ts";

const record = (overrides: Partial<AppRecord> & Pick<AppRecord, "id">): AppRecord => ({
  name: overrides.id,
  source: "curated",
  reviewed: "2026-11-27",
  ...overrides
});

const app = (trackId: number, trackName: string, bundleId: string, sellerName = "Vendor Inc."): AppleApp => ({
  trackId,
  trackName,
  bundleId,
  sellerName,
  artistName: sellerName
});

const telegram = record({ id: "Telegram.Telegram", name: "Telegram", android: ["org.telegram.messenger"], windows: { exe: ["telegram.exe"] } });
const iosApps = [app(686449807, "Telegram Messenger", "ph.telegra.Telegraph", "Telegram FZ-LLC"), app(1, "Telegram Themes", "com.x.themes")];
const macApps = [app(747648890, "Telegram", "ru.keepcoder.Telegram"), app(946399090, "Telegram Lite", "org.telegram.desktop")];

void test("searchTerm keeps the first name alternative without notes", () => {
  assert.equal(searchTerm("Feishu / Lark"), "Feishu");
  assert.equal(searchTerm("Microsoft 365 (Office)"), "Microsoft 365");
});

void test("apple proposals accept only candidates and keep the model's confidence", () => {
  const proposal = appleProposal(telegram, { ios: 686449807, macos: "747648890", confidence: "high", reason: "official" }, iosApps, macApps);
  assert.deepEqual(proposal?.fields, { ios: ["686449807"], macos: ["ru.keepcoder.Telegram"] });
  assert.deepEqual(proposal?.failed, []);
  assert.equal(proposal?.confidence, "high");

  const invented = appleProposal(telegram, { ios: 999, macos: null, confidence: "high" }, iosApps, macApps);
  assert.deepEqual(invented?.failed, ["ios 999 is not one of the candidates"]);

  assert.equal(appleProposal(telegram, { ios: null, macos: null, confidence: "high" }, iosApps, macApps), null);
  assert.equal(appleProposal(telegram, { ios: 686449807, confidence: "certain" }, iosApps, macApps)?.confidence, "low");
});

void test("playPackages reads package names from Google Play detail URLs", () => {
  assert.deepEqual(
    playPackages([
      { url: "https://play.google.com/store/apps/details?id=org.telegram.messenger&hl=en", title: "Telegram", snippet: "" },
      { url: "https://play.google.com/store/apps/details?hl=zh&id=org.telegram.messenger", title: "dup", snippet: "" },
      { url: "https://play.google.com/store/apps/developer?id=Telegram", title: "dev page", snippet: "" },
      { url: "https://example.com/details?id=com.fake", title: "not play", snippet: "" }
    ]),
    [{ packageName: "org.telegram.messenger", title: "Telegram" }]
  );
});

const catalog = createAppCatalog([telegram]);

void test("programSightings keeps distinct unresolved programs, not helpers or known executables", () => {
  const item = (file: string, exe: string, extra: object = {}) => ({ file, identity: null, evidence: { exeNames: [exe], paths: [`C:\\Apps\\${exe}`] }, ...extra });
  const sightings = programSightings(
    [
      item("C:\\Desktop\\PotPlayer.lnk", "potplayermini64.exe", { version: { companyName: "Kakao", productName: "PotPlayer" } }),
      item("C:\\Start\\PotPlayer 64 bit.lnk", "potplayermini64.exe"),
      item("C:\\Start\\Uninstall PotPlayer.lnk", "uninstall.exe"),
      item("C:\\Start\\Tool Updater.lnk", "toolupdater.exe"),
      item("C:\\Desktop\\Everything.lnk", "everything.exe"),
      item("C:\\Desktop\\Telegram.lnk", "telegram.exe"),
      item("C:\\Desktop\\Launcher.lnk", "launcher.exe"),
      { file: "C:\\Desktop\\Dota.url", identity: null, evidence: { url: "steam://rungameid/570" } },
      { ...item("C:\\Desktop\\Known.lnk", "known.exe"), identity: { id: "X.Y" } }
    ],
    catalog
  );
  assert.deepEqual(sightings, [
    { source: "scan", exes: ["everything.exe"], titles: ["Everything"], paths: ["C:\\Apps\\everything.exe"] },
    {
      source: "scan",
      exes: ["potplayermini64.exe"],
      titles: ["PotPlayer", "PotPlayer 64 bit"],
      paths: ["C:\\Apps\\potplayermini64.exe"],
      companyName: "Kakao",
      productName: "PotPlayer"
    }
  ]);
});

void test("scoopSightings lists each app's unclaimed shortcut executables once", () => {
  const sightings = scoopSightings(
    [
      {
        app: "autoit",
        description: "Scripting language for Windows automation",
        homepage: "https://www.autoitscript.com",
        shortcuts: [
          { exe: "AutoIt3_x64.exe", name: "AutoIt" },
          { exe: "SciTE\\SciTE.exe", name: "SciTE Script Editor" },
          { exe: "Uninstall.exe", name: "Uninstall AutoIt" }
        ]
      },
      { app: "telegram", shortcuts: [{ exe: "Telegram.exe", name: "Telegram" }] },
      { app: "scite", shortcuts: [{ exe: "scite.exe", name: "SciTE" }] }
    ],
    catalog
  );
  assert.deepEqual(sightings, [
    {
      source: "scoop",
      exes: ["autoit3_x64.exe", "scite.exe"],
      titles: ["AutoIt", "SciTE Script Editor"],
      paths: [],
      productName: "AutoIt",
      description: "Scripting language for Windows automation",
      homepage: "https://www.autoitscript.com"
    }
  ]);
});

const candidates: NewRecordCandidates = {
  winget: [{ id: "Daum.PotPlayer", name: "PotPlayer", publisher: "kakao" }],
  play: [{ packageName: "com.kakao.tv", title: "KakaoTV" }],
  ios: [app(5, "PotPlayer Remote", "com.x.remote")],
  mac: []
};
const sighting: ProgramSighting = { source: "scan", exes: ["potplayermini64.exe"], titles: ["PotPlayer"], paths: [], productName: "PotPlayer" };

void test("new-record proposals carry only candidate identifiers and report every failed gate", () => {
  const good = newRecordProposal(sighting, { skip: false, id: "Daum.PotPlayer", name: "PotPlayer", winget: ["Daum.PotPlayer"], confidence: "high" }, candidates, catalog);
  assert.equal(good?.kind, "new");
  assert.equal(good?.source, "scan-deepseek");
  assert.deepEqual(good?.fields, { name: "PotPlayer", exe: ["potplayermini64.exe"], winget: ["Daum.PotPlayer"] });
  assert.deepEqual(good?.failed, []);

  const bad = newRecordProposal(
    { ...sighting, exes: ["telegram.exe"] },
    { id: "Pot Player", name: "", android: ["com.invented"], ios: [5, 6], confidence: "high" },
    candidates,
    catalog
  );
  assert.deepEqual(bad?.failed, [
    '"Pot Player" is not an app id',
    "no name",
    'exe "telegram.exe" already belongs to "Telegram.Telegram"',
    'android "com.invented" is not a candidate',
    'ios "6" is not a candidate'
  ]);
  assert.deepEqual(bad?.fields.ios, ["5"]);

  assert.equal(newRecordProposal(sighting, { skip: true, reason: "helper" }, candidates, catalog), null);
  const existing = newRecordProposal({ ...sighting, exes: ["telegram-x.exe"] }, { id: "telegram.telegram", name: "Telegram", confidence: "high" }, candidates, catalog);
  assert.equal(existing?.kind, "fill");
  assert.equal(existing?.id, "Telegram.Telegram");
});

void test("new-record proposals take the model's executables only from the sighting", () => {
  const scoop: ProgramSighting = { source: "scoop", exes: ["autoit3_x64.exe", "scite.exe"], titles: ["AutoIt"], paths: [] };
  const picked = newRecordProposal(scoop, { id: "AutoIt.AutoIt", name: "AutoIt", exe: ["AutoIt3_x64.exe", "notepad.exe"], confidence: "high" }, candidates, catalog);
  assert.deepEqual(picked?.fields.exe, ["autoit3_x64.exe"]);
  assert.deepEqual(picked?.failed, ['exe "notepad.exe" is not a candidate']);
  const none = newRecordProposal(scoop, { id: "AutoIt.AutoIt", name: "AutoIt", confidence: "high" }, candidates, catalog);
  assert.deepEqual(none?.failed, ["no executable chosen"]);
});

void test("msix fill proposes the package families of a record's winget packages", () => {
  const records = [
    record({ id: "Vendor.App", windows: { msix: ["Vendor.Known_abcdefghijklm"] }, xref: { winget: ["Vendor.App", "Vendor.App.Beta"] } }),
    record({ id: "Other.Tool", windows: { exe: ["tool.exe"] } })
  ];
  const families: Record<string, string[]> = {
    "Vendor.App": ["Vendor.Known_abcdefghijklm", "Vendor.New_abcdefghijklm"],
    "Vendor.App.Beta": ["Vendor.New_abcdefghijklm", "not a family"]
  };
  assert.deepEqual(
    proposeMsixFill(records, { families: (id) => families[id] ?? [] }).map((proposal) => [proposal.id, proposal.fields]),
    [["Vendor.App", { msix: ["Vendor.New_abcdefghijklm"] }]]
  );
});

void test("accept merges passing proposals, keeps the rest out, and resolves conflicts per proposal", () => {
  const proposals: Proposal[] = [
    { kind: "fill", id: "telegram.telegram", fields: { ios: ["686449807"], exe: ["telegram.exe"] }, confidence: "high", reason: "", failed: [], evidence: {} },
    {
      kind: "new",
      id: "Daum.PotPlayer",
      fields: { name: "PotPlayer", exe: ["potplayermini64.exe"], winget: ["Daum.PotPlayer"] },
      confidence: "high",
      reason: "",
      failed: [],
      source: "scan-deepseek",
      evidence: {}
    },
    { kind: "new", id: "Daum.PotPlayer", fields: { name: "PotPlayer", exe: ["potplayer.exe"] }, confidence: "high", reason: "", failed: [], evidence: {} },
    { kind: "new", id: "Copy.Cat", fields: { name: "Copy", exe: ["potplayer.exe", "telegram.exe"] }, confidence: "high", reason: "", failed: [], evidence: {} },
    { kind: "new", id: "Low.Confidence", fields: { name: "X", exe: ["x.exe"] }, confidence: "medium", reason: "", failed: [], evidence: {} },
    { kind: "new", id: "Failed.Gate", fields: { name: "Y", exe: ["y.exe"] }, confidence: "high", reason: "", failed: ["no name"], evidence: {} }
  ];
  const result = acceptProposals([telegram], proposals, "2026-11-28");
  assert.deepEqual(
    result.accepted.map((proposal) => proposal.id),
    ["telegram.telegram", "Daum.PotPlayer", "Daum.PotPlayer"]
  );
  assert.deepEqual(
    result.rejected.map((proposal) => [proposal.id, proposal.failed]),
    [
      ["Copy.Cat", ["every executable is claimed by another record"]],
      ["Low.Confidence", []],
      ["Failed.Gate", ["no name"]]
    ]
  );
  assert.deepEqual(result.records, [
    { ...telegram, ios: ["686449807"], reviewed: "2026-11-28" },
    {
      id: "Daum.PotPlayer",
      name: "PotPlayer",
      windows: { exe: ["potplayermini64.exe", "potplayer.exe"] },
      xref: { winget: ["Daum.PotPlayer"] },
      source: "scan-deepseek",
      reviewed: "2026-11-28"
    }
  ]);
});

void test("the pipelines ask the model with candidates from the sources and gate its answers", async () => {
  const searches: string[] = [];
  const deepseek: DeepSeekClient = {
    search: (query) => {
      searches.push(query);
      return Promise.resolve([{ url: "https://play.google.com/store/apps/details?id=com.daum.potplayer", title: "PotPlayer", snippet: "" }]);
    },
    json: (_system, user) => {
      const prompt = JSON.parse(user) as { product?: { id: string }; program?: { exes: string[] } };
      if (prompt.product) return Promise.resolve({ ios: 686449807, macos: 747648890, confidence: "high", reason: "official apps" });
      if (prompt.program?.exes[0] === "broken.exe") return Promise.reject(new Error("timeout"));
      return Promise.resolve({ id: "Daum.PotPlayer", name: "PotPlayer", android: ["com.daum.potplayer"], confidence: "high", reason: "same product" });
    }
  };
  const apple: AppleClient = {
    search: (term, entity) => Promise.resolve(term === "Telegram" ? (entity === "software" ? iosApps : macApps) : [])
  };
  const fill = await proposeAppleFill([telegram], { deepseek, apple });
  assert.deepEqual(fill.map((proposal) => [proposal.id, proposal.fields]), [["Telegram.Telegram", { ios: ["686449807"], macos: ["ru.keepcoder.Telegram"] }]]);

  const winget = { candidates: () => [], families: () => [] };
  const broken: ProgramSighting = { source: "scan", exes: ["broken.exe"], titles: ["Broken"], paths: [] };
  const fresh = await proposeNewRecords([sighting, broken], { deepseek, winget }, { concurrency: 2 });
  assert.deepEqual(
    fresh.map((proposal) => [proposal.kind, proposal.id, proposal.fields.android, proposal.failed]),
    [
      ["new", "Daum.PotPlayer", ["com.daum.potplayer"], []],
      ["new", "", undefined, ["model call failed: timeout"]]
    ]
  );
  assert.deepEqual(searches.sort(), ["Broken app site:play.google.com", "PotPlayer app site:play.google.com"]);
});
