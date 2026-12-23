import assert from "node:assert/strict";
import test from "node:test";
import { createAppCatalog, type AppIdentityDataset } from "../src/index.ts";
import {
  acceptProposals,
  appleProposal,
  newRecordPrompt,
  newRecordProposal,
  playPackages,
  programSightings,
  proposeAppleFill,
  proposeMsixFill,
  proposeNewRecords,
  proposeSteam,
  scoopSightings,
  searchTerm,
  steamIdentityCandidates,
  steamProposal,
  steamSightings,
  type NewRecordCandidates,
  type ProgramSighting,
  type Proposal
} from "./enrich.ts";
import type { AppleApp, AppleClient, DeepSeekClient, SteamApp, SteamClient } from "./services.ts";

const p = { origin: "curated", reviewed: "2026-11-27" };
const dataset: AppIdentityDataset = {
  ids: [
    { id: "Telegram.Telegram", name: "Telegram", ...p },
    { id: "Riot.Client", name: "Riot Client", ...p }
  ],
  sources: {
    "windows-exe": [
      { id: "Telegram.Telegram", exe: "telegram.exe", ...p },
      { id: "Riot.Client", exe: "launcher.exe", company: "Riot Games", ...p }
    ],
    android: [{ id: "Telegram.Telegram", package: "org.telegram.messenger", ...p }],
    winget: [{ id: "Telegram.Telegram", packageId: "Telegram.TelegramDesktop", ...p }]
  }
};
const catalog = createAppCatalog(dataset);
const telegram = dataset.ids[0]!;

const app = (trackId: number, trackName: string, bundleId: string, sellerName = "Vendor Inc."): AppleApp => ({
  trackId,
  trackName,
  bundleId,
  sellerName,
  artistName: sellerName
});
const iosApps = [app(686449807, "Telegram Messenger", "ph.telegra.Telegraph", "Telegram FZ-LLC"), app(1, "Telegram Themes", "com.x.themes")];
const macApps = [app(747648890, "Telegram", "ru.keepcoder.Telegram"), app(946399090, "Telegram Lite", "org.telegram.desktop")];

void test("searchTerm keeps the first name alternative without notes", () => {
  assert.equal(searchTerm("Feishu / Lark"), "Feishu");
  assert.equal(searchTerm("Microsoft 365 (Office)"), "Microsoft 365");
});

void test("apple proposals accept only candidates and keep the model's confidence", () => {
  const wanted = { ios: true, macos: true };
  const proposal = appleProposal(telegram, wanted, { ios: 686449807, macos: "747648890", confidence: "high", reason: "official" }, iosApps, macApps);
  assert.deepEqual(proposal?.fields, { ios: ["686449807"], macos: ["ru.keepcoder.Telegram"] });
  assert.deepEqual(proposal?.failed, []);
  assert.equal(proposal?.origin, "itunes-deepseek");
  assert.deepEqual(appleProposal(telegram, wanted, { ios: 999, macos: null, confidence: "high" }, iosApps, macApps)?.failed, ["ios 999 is not one of the candidates"]);
  assert.equal(appleProposal(telegram, wanted, { ios: null, macos: null, confidence: "high" }, iosApps, macApps), null);
  assert.equal(appleProposal(telegram, { ios: false, macos: true }, { ios: 686449807, macos: null, confidence: "high" }, iosApps, macApps), null);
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

void test("programSightings keeps unresolved programs; generic names only with a company or a named install folder", () => {
  const item = (file: string, exe: string, version?: object, path = `C:\\Apps\\${exe}`) => ({
    file,
    identity: { id: "Shell.Program" },
    evidence: { exeNames: [exe], paths: [path], ...(version ? { version } : {}) }
  });
  const sightings = programSightings(
    [
      item("C:\\Desktop\\PotPlayer.lnk", "potplayermini64.exe", { companyName: "Kakao", productName: "PotPlayer" }),
      item("C:\\Start\\PotPlayer 64 bit.lnk", "potplayermini64.exe"),
      item("C:\\Start\\Uninstall PotPlayer.lnk", "uninstall.exe"),
      item("C:\\Start\\Tool Updater.lnk", "toolupdater.exe"),
      item("C:\\Desktop\\Telegram.lnk", "telegram.exe"),
      item("C:\\Desktop\\Launcher.lnk", "launcher.exe", undefined, "C:\\Program Files\\launcher.exe"),
      item("C:\\Desktop\\LoL.lnk", "launcher.exe", undefined, "D:\\WeGameApps\\英雄联盟\\WeGameLauncher\\launcher.exe"),
      item("C:\\Desktop\\Riot.lnk", "launcher.exe", { companyName: "Riot Games, Inc." }),
      item("C:\\Desktop\\Battle.lnk", "launcher.exe", { companyName: "Blizzard Entertainment" }, "C:\\Program Files\\launcher.exe"),
      { file: "C:\\Desktop\\Dota.url", identity: { id: "Shell.Program" }, evidence: { urls: ["steam://rungameid/570"] } }
    ],
    catalog
  );
  assert.deepEqual(sightings, [
    { source: "scan", exes: ["launcher.exe"], titles: ["LoL"], paths: ["D:\\WeGameApps\\英雄联盟\\WeGameLauncher\\launcher.exe"] },
    { source: "scan", exes: ["launcher.exe"], titles: ["Battle"], paths: ["C:\\Program Files\\launcher.exe"], companyName: "Blizzard Entertainment" },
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
const sighting: ProgramSighting = { source: "scan", exes: ["potplayermini64.exe"], titles: ["PotPlayer"], paths: [], companyName: "Kakao", productName: "PotPlayer" };

void test("the new-record prompt carries placeholder or portable install paths, never a user's own", () => {
  const program: ProgramSighting = {
    source: "scan",
    exes: ["app.exe"],
    titles: ["App"],
    paths: ["C:\\Users\\alice\\AppData\\Local\\Vendor\\app.exe", "%LOCALAPPDATA%\\Vendor\\app.exe", "D:\\Users\\bob\\Tools\\Vendor\\app.exe"]
  };
  const prompt = newRecordPrompt(program, { winget: [], play: [], ios: [], mac: [] });
  assert.deepEqual((JSON.parse(prompt) as { program: { paths: string[] } }).program.paths, [
    "%LOCALAPPDATA%\\Vendor\\app.exe",
    "Vendor\\app.exe",
    "Tools\\Vendor\\app.exe"
  ]);
  assert.doesNotMatch(prompt, /alice|bob/);
});

void test("new-record proposals carry only candidate identifiers and report every failed gate", () => {
  const good = newRecordProposal(sighting, { skip: false, id: "Daum.PotPlayer", name: "PotPlayer", winget: ["Daum.PotPlayer"], confidence: "high" }, candidates, catalog);
  assert.equal(good?.kind, "new");
  assert.equal(good?.origin, "scan-deepseek");
  assert.deepEqual(good?.fields, { name: "PotPlayer", exe: ["potplayermini64.exe"], company: "Kakao", winget: ["Daum.PotPlayer"] });
  assert.deepEqual(good?.failed, []);

  const bad = newRecordProposal(
    { source: "scan", exes: ["telegram.exe"], titles: [], paths: [] },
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

  assert.equal(newRecordProposal(sighting, { skip: true, reason: "helper" }, candidates, catalog), null);
  const existing = newRecordProposal({ ...sighting, exes: ["telegram-x.exe"] }, { id: "telegram.telegram", name: "Telegram", confidence: "high" }, candidates, catalog);
  assert.equal(existing?.kind, "fill");
  assert.equal(existing?.id, "Telegram.Telegram");
  const builtin = newRecordProposal(sighting, { id: "Shell.Program", name: "Program", confidence: "high" }, candidates, catalog);
  assert.deepEqual(builtin?.failed, ['"Shell.Program" uses a reserved built-in provider']);
});

void test("new-record proposals take the model's executables only from the sighting", () => {
  const scoop: ProgramSighting = { source: "scoop", exes: ["autoit3_x64.exe", "scite.exe"], titles: ["AutoIt"], paths: [] };
  const picked = newRecordProposal(scoop, { id: "AutoIt.AutoIt", name: "AutoIt", exe: ["AutoIt3_x64.exe", "notepad.exe"], confidence: "high" }, candidates, catalog);
  assert.deepEqual(picked?.fields.exe, ["autoit3_x64.exe"]);
  assert.deepEqual(picked?.failed, ['exe "notepad.exe" is not a candidate']);
  assert.deepEqual(newRecordProposal(scoop, { id: "AutoIt.AutoIt", name: "AutoIt", confidence: "high" }, candidates, catalog)?.failed, ["no executable chosen"]);
});

void test("msix fill proposes unclaimed package families of an identity's own winget packages", () => {
  const families: Record<string, string[]> = { "Telegram.TelegramDesktop": ["TelegramMessengerLLP.TelegramDesktop_t4vj0pshhgkwm", "not a family"] };
  assert.deepEqual(
    proposeMsixFill(dataset, { families: (id) => families[id] ?? [] }).map((proposal) => [proposal.id, proposal.fields, proposal.origin]),
    [["Telegram.Telegram", { msix: ["TelegramMessengerLLP.TelegramDesktop_t4vj0pshhgkwm"] }, "winget-index"]]
  );
});

void test("neither a new fill nor a stale proposal claims a shared app family", () => {
  const family = "Publisher.Suite_abcdefghijklm";
  const lookup = { families: () => [family] };
  const pending = proposeMsixFill(dataset, lookup);
  assert.equal(pending.length, 1);
  const apps = dataset.ids.map(({ id }, i) => ({ ...p, id, aumid: `${family.toLowerCase()}!Tool${i}` }));
  const updated = { ...dataset, sources: { ...dataset.sources, "windows-app": apps } };
  assert.deepEqual(proposeMsixFill(updated, lookup), []);
  assert.deepEqual(acceptProposals(updated, pending, p.reviewed).dataset.sources["windows-app"], apps);
});

void test("accept writes identities and source entries, with conditions where an executable is shared", () => {
  const proposal = (id: string, fields: Proposal["fields"], extra: Partial<Proposal> = {}): Proposal => ({
    kind: "new",
    id,
    fields,
    confidence: "high",
    reason: "",
    failed: [],
    origin: "scan-deepseek",
    evidence: {},
    ...extra
  });
  const result = acceptProposals(
    dataset,
    [
      proposal("telegram.telegram", { ios: ["686449807"], exe: ["telegram.exe"] }, { kind: "fill", origin: "itunes-deepseek" }),
      proposal("Daum.PotPlayer", { name: "PotPlayer", exe: ["potplayermini64.exe"], winget: ["Daum.PotPlayer"] }),
      proposal("Daum.PotPlayer", { name: "PotPlayer", exe: ["potplayer.exe"], android: ["com.daum.potplayer"] }),
      proposal("Blizzard.BattleNet", { name: "Battle.net", exe: ["launcher.exe"], company: "Blizzard Entertainment" }),
      proposal("Copy.Cat", { name: "Copy", exe: ["telegram.exe"] }),
      proposal("Shared.Name", { name: "Shared", exe: ["telegram.exe"], company: "Shared Inc." }),
      proposal("Tencent.LeagueOfLegends", { name: "League of Legends", exe: ["launcher.exe"], path: "英雄联盟\\WeGameLauncher\\launcher.exe" }),
      proposal("Copy.Path", { name: "Copy path", exe: ["telegram.exe"], path: "Copy\\telegram.exe" }),
      proposal("No.Company", { name: "Generic", exe: ["launcher.exe"] }),
      proposal("Low.Confidence", { name: "X", exe: ["x.exe"] }, { confidence: "medium" }),
      proposal("Failed.Gate", { name: "Y", exe: ["y.exe"] }, { failed: ["no name"] }),
      proposal("Unknown.Fill", { exe: ["z.exe"] }, { kind: "fill" }),
      proposal("Shell.NewTool", { name: "New Tool", exe: ["newtool.exe"] })
    ],
    "2026-11-28"
  );
  assert.deepEqual(
    result.accepted.map((entry) => entry.id),
    ["telegram.telegram", "Daum.PotPlayer", "Daum.PotPlayer", "Blizzard.BattleNet", "Shared.Name", "Tencent.LeagueOfLegends", "Copy.Path"]
  );
  assert.deepEqual(
    result.rejected.map((entry) => [entry.id, entry.failed.at(-1) ?? ""]),
    [
      ["Copy.Cat", "every executable already identifies another product"],
      ["No.Company", "every executable already identifies another product"],
      ["Low.Confidence", ""],
      ["Failed.Gate", "no name"],
      ["Unknown.Fill", "fill for an unregistered id"],
      ["Shell.NewTool", '"Shell.NewTool" uses a reserved built-in provider']
    ]
  );
  const added = { reviewed: "2026-11-28" };
  assert.deepEqual(result.dataset.ids.slice(2), [
    { id: "Daum.PotPlayer", name: "PotPlayer", origin: "scan-deepseek", ...added },
    { id: "Blizzard.BattleNet", name: "Battle.net", origin: "scan-deepseek", ...added },
    { id: "Shared.Name", name: "Shared", origin: "scan-deepseek", ...added },
    { id: "Tencent.LeagueOfLegends", name: "League of Legends", origin: "scan-deepseek", ...added },
    { id: "Copy.Path", name: "Copy path", origin: "scan-deepseek", ...added }
  ]);
  assert.deepEqual(result.dataset.sources["windows-exe"]?.slice(2), [
    { id: "Daum.PotPlayer", exe: "potplayermini64.exe", origin: "scan-deepseek", ...added },
    { id: "Daum.PotPlayer", exe: "potplayer.exe", origin: "scan-deepseek", ...added },
    { id: "Blizzard.BattleNet", exe: "launcher.exe", company: "Blizzard Entertainment", origin: "scan-deepseek", ...added },
    { id: "Shared.Name", exe: "telegram.exe", company: "Shared Inc.", origin: "scan-deepseek", ...added },
    { id: "Tencent.LeagueOfLegends", path: "英雄联盟\\WeGameLauncher\\launcher.exe", origin: "scan-deepseek", ...added },
    { id: "Copy.Path", path: "Copy\\telegram.exe", origin: "scan-deepseek", ...added }
  ]);
  assert.deepEqual(result.dataset.sources.ios, [{ id: "Telegram.Telegram", appStoreId: "686449807", origin: "itunes-deepseek", ...added }]);
  assert.deepEqual(result.dataset.sources.android?.at(-1), { id: "Daum.PotPlayer", package: "com.daum.potplayer", origin: "scan-deepseek", ...added });

  const merged = createAppCatalog(result.dataset);
  assert.equal(merged.resolve({ exeNames: ["launcher.exe"], version: { companyName: "Blizzard Entertainment" } })?.id, "Blizzard.BattleNet");
  assert.equal(merged.resolve({ exeNames: ["telegram.exe"] })?.id, "Telegram.Telegram");
  assert.equal(merged.resolve({ exeNames: ["telegram.exe"], version: { companyName: "Shared Inc." } })?.id, "Shared.Name");
  assert.equal(merged.resolve({ exeNames: ["launcher.exe"], paths: ["F:\\WeGameApps\\英雄联盟\\WeGameLauncher\\launcher.exe"] })?.id, "Tencent.LeagueOfLegends");
  assert.equal(merged.resolve({ exeNames: ["telegram.exe"], paths: ["C:\\Copy\\telegram.exe"] })?.id, "Copy.Path");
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
  const fill = await proposeAppleFill({ ...dataset, ids: [telegram] }, { deepseek, apple });
  assert.deepEqual(fill.map((proposal) => [proposal.id, proposal.fields]), [["Telegram.Telegram", { ios: ["686449807"], macos: ["ru.keepcoder.Telegram"] }]]);

  const winget = { candidates: () => [], families: () => [] };
  const broken: ProgramSighting = { source: "scan", exes: ["broken.exe"], titles: ["Broken"], paths: [] };
  const fresh = await proposeNewRecords([sighting, broken], { deepseek, winget, catalog }, { concurrency: 2 });
  assert.deepEqual(
    fresh.map((proposal) => [proposal.kind, proposal.id, proposal.fields.android, proposal.failed]),
    [
      ["new", "Daum.PotPlayer", ["com.daum.potplayer"], []],
      ["new", "", undefined, ["lookup or model call failed: timeout"]]
    ]
  );
  assert.deepEqual(searches.sort(), ["Broken app site:play.google.com", "PotPlayer Kakao app site:play.google.com"]);
});

void test("steam proposals name a store app, fill a matching identity, and gate the publisher", () => {
  const hollow: SteamApp = { appId: "367520", type: "game", name: "Hollow Knight", developers: ["Team Cherry"], publishers: ["Team Cherry"] };
  const good = steamProposal(hollow, { id: "TeamCherry.HollowKnight", name: "Hollow Knight", confidence: "high", reason: "the game" }, [], catalog);
  assert.deepEqual([good?.kind, good?.id, good?.fields, good?.failed], ["new", "TeamCherry.HollowKnight", { name: "Hollow Knight", steam: ["367520"] }, []]);
  const wrongOwner = steamProposal(hollow, { id: "Valve.HollowKnight", name: "Hollow Knight", confidence: "high" }, [], catalog);
  assert.deepEqual(wrongOwner?.failed, [`publisher "Valve" is not a developer or publisher of the app`]);
  const taken = steamProposal(hollow, { id: "Telegram.Telegram", name: "Telegram", confidence: "high" }, [], catalog);
  assert.deepEqual(taken?.failed, [`"Telegram.Telegram" already names "Telegram", which is not a candidate`]);
  const fill = steamProposal({ ...hollow, name: "Telegram" }, { id: "telegram.telegram", name: "Telegram", confidence: "high" }, [telegram], catalog);
  assert.deepEqual([fill?.kind, fill?.id, fill?.fields], ["fill", "Telegram.Telegram", { steam: ["367520"] }]);
  const chinese = steamProposal({ ...hollow, developers: ["灵游坊"], publishers: [] }, { id: "SGame.PhantomBladeZero", name: "Phantom Blade Zero", confidence: "high" }, [], catalog);
  assert.deepEqual(chinese?.failed, []);
  assert.equal(steamProposal(hollow, { skip: true }, [], catalog), null);
});

void test("Steam identity candidates exclude built-in identities", () => {
  const folder = catalog.get("Folder.Downloads");
  assert.ok(folder);
  assert.deepEqual(steamIdentityCandidates(folder.name, catalog), []);
  assert.deepEqual(steamIdentityCandidates("Telegram", catalog), [telegram]);
});

void test("steam sightings and the steam pipeline skip covered apps and non-products", async () => {
  const covered = createAppCatalog({ ...dataset, sources: { ...dataset.sources, steam: [{ id: "Telegram.Telegram", appId: "1", ...p }] } });
  const items = [
    { file: "C:\\Desktop\\A.url", identity: { id: "Shell.Program" }, evidence: { urls: ["steam://rungameid/367520"] } },
    { file: "C:\\Desktop\\B.url", identity: { id: "Shell.Program" }, evidence: { urls: ["steam://rungameid/1"] } },
    { file: "C:\\Desktop\\C.url", identity: { id: "Shell.Web" }, evidence: { urls: ["https://store.steampowered.com/app/2/"] } },
    { file: "C:\\Desktop\\D.url", identity: { id: "Vendor.Game" }, evidence: { urls: ["steam://rungameid/42"] } }
  ];
  assert.deepEqual(steamSightings(items, covered), ["367520"]);

  const apps: Record<string, SteamApp> = {
    "367520": { appId: "367520", type: "game", name: "Hollow Knight", developers: ["Team Cherry"], publishers: ["Team Cherry"] },
    "2": { appId: "2", type: "dlc", name: "Soundtrack", developers: [], publishers: [] }
  };
  const steam: SteamClient = { appDetails: (appId) => Promise.resolve(apps[appId] ?? null), mostPlayed: () => Promise.resolve([]) };
  const deepseek: DeepSeekClient = {
    search: () => Promise.resolve([]),
    json: () => Promise.resolve({ id: "TeamCherry.HollowKnight", name: "Hollow Knight", confidence: "high", reason: "" })
  };
  const proposals = await proposeSteam(["367520", "2", "1", "3", "x"], { deepseek, steam, catalog: covered });
  assert.deepEqual(proposals.map((proposal) => [proposal.id, proposal.fields.steam]), [["TeamCherry.HollowKnight", ["367520"]]]);

  const result = acceptProposals(
    { ...dataset, sources: { ...dataset.sources, steam: [{ id: "Telegram.Telegram", appId: "1", ...p }] } },
    [...proposals, { ...proposals[0]!, id: "Other.Game", fields: { name: "Other", steam: ["1"] } }],
    "2026-11-28"
  );
  assert.deepEqual(result.dataset.sources.steam?.at(-1), { id: "TeamCherry.HollowKnight", appId: "367520", origin: "steam-deepseek", reviewed: "2026-11-28" });
  assert.deepEqual(result.rejected.map((proposal) => proposal.failed.at(-1)), ["every Steam app already identifies another product"]);
  assert.equal(createAppCatalog(result.dataset).resolve({ urls: ["steam://rungameid/367520"] })?.id, "TeamCherry.HollowKnight");
});
