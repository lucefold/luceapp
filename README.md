# app-identity

One stable id per software product, and parallel sources that recognize it on
a real machine or map it to other platforms — plus one type per item for
everything on a desktop that is not a product (folders, known folders, shell
locations, drives, files by category, web links).

`Google.Chrome` is Chrome whether a machine shows `chrome.exe`, a shortcut
with AppUserModelID `Chrome`, or the Android app `com.android.chrome`. The id
is the only unique identifier; each of those is an entry in one **source**
that points at the id. Sources are parallel and independent: a consumer
loads the ones it uses, and each entry records where it came from.

- No runtime dependencies; runs in Node, Electron, and browsers.
- Windows evidence (shortcuts, internet shortcuts, PE version resources) is
  read from bytes — no COM, no native code, no blocking calls.
- Code: MIT. Dataset (`src/data/`): CC0.

## Ids

`Publisher.Product`, optionally a third or fourth segment
(`TeamViewer.TeamViewer.QuickSupport`); ASCII letters, digits, and `-` per
segment, at most 128 characters, compared case-insensitively.

- Publisher is the brand owner (the company or the project), not a
  distributor or packager (`Tencent.WeChat`, `Kong.Insomnia`).
- A winget id is reused verbatim when its publisher is the brand owner and
  it names the product itself (`Google.Chrome`, `Valve.Steam`); version,
  installer, architecture, language, region, and platform-edition ids are
  not (`Microsoft.VisualStudio.2022.Community` → `Microsoft.VisualStudio`,
  `Telegram.TelegramDesktop` → `Telegram.Telegram`). The `winget` source
  records winget ids either way.
- Casing never tells two ids apart; the canonical spelling is the source's.
  A reused winget id keeps winget's casing (`voidtools.Everything`,
  `flux.flux`), and a project known by its code-host handle keeps the
  handle as written (`qarmin.czkawka`, `gulbanana.gg`); any other id writes
  each segment in PascalCase (`TeamCherry.HollowKnight`).
- Versions and release years never appear in an id (`Crytek.HuntShowdown`
  for *Hunt: Showdown 1896*). A published id is never reused; a renamed
  product keeps its former id in `aliases` (`Crytek.HuntShowdown1896`).
- Granularity is the product. A channel or edition gets its own id only when
  users see it as a distinct program, and names its product in `variantOf`;
  consumers fall back from a variant to its product.

Why not winget ids, purl, CPE, SWID, AppStream ids, or Wikidata as the id:
winget ids name installers (versioned, channel, regional, opaque msstore ids,
packager-chosen publishers, several per product); purl is a package-manager
coordinate; CPE is a vulnerability vocabulary with poor consumer coverage;
SWID tags are almost never installed; AppStream ids are Linux-only and need a
vendor domain; Wikidata is a cross-reference hub, not a matching scheme.

## Registry and sources

`src/data/ids.json` is the registry:

```json
{ "id": "Crytek.HuntShowdown", "name": "Hunt: Showdown", "aliases": ["Crytek.HuntShowdown1896"], "origin": "steam-deepseek", "reviewed": "2026-11-28" }
```

`src/data/sources/<source>.json` hold the entries, each pointing at an id
and carrying its own `origin` (how it was made) and `reviewed` date:

| Source | Entry | Use |
| --- | --- | --- |
| `windows-exe` | `exe` file name or `path` pattern, optional `company`, `product`, `args` conditions | recognize a Windows program |
| `windows-app` | `aumid` (Win32-declared) or `msix` (package family name) | recognize a packaged or AUMID-declaring app |
| `steam` | `appId` (Steam app id) | recognize a Steam game or app from its `steam://rungameid/<appId>` launch URL |
| `url` | `url` pattern | recognize a product from a launcher URI (`com.epicgames.launcher://…`, `uplay://…`) or web address a shortcut opens |
| `android` | `package` | map to Android |
| `ios` | `appStoreId` | map to the App Store |
| `macos` | `bundleId` | map to the Mac App Store |
| `winget` | `packageId` | map to winget |

Mapping entries may be `"relation": "counterpart"`: another vendor's
equivalent (a phone's own calculator for Windows Calculator), left out of
`mapped()` unless asked for.

### `windows-exe` entries

```json
{ "id": "Tencent.WeChat", "exe": "weixin.exe", "origin": "curated", "reviewed": "2026-11-28" }
{ "id": "Anthropic.ClaudeCode", "exe": "claude.exe", "product": "Claude Code", "origin": "curated", "reviewed": "2026-11-28" }
{ "id": "RiotGames.LeagueOfLegends", "path": "英雄联盟\\WeGameLauncher\\launcher.exe", "origin": "curated", "reviewed": "2026-11-28" }
```

An entry recognizes a program in one of two ways, then every named
condition must hold:

- `exe`: the program's file name (or, for a renamed copy, its PE
  OriginalFilename): an `.exe`, or an `.msc` console or `.cpl` applet that
  Windows opens as a tool (`eventvwr.msc`).
- `path`: where the program is installed, as a path pattern. A pattern that
  starts with a folder name matches the end of the program path on any drive
  and under any install root (`英雄联盟\WeGameLauncher\launcher.exe` matches
  `D:\WeGameApps\英雄联盟\WeGameLauncher\launcher.exe`); one that starts with
  a drive or a `%Folder%` placeholder (`%ProgramFiles%`, `%LOCALAPPDATA%`, …)
  matches the whole path. `*` matches within one folder or file name (a
  version folder, `AnthropicClaude\app-*\claude.exe`; a versioned program,
  `bin\gimp-*.exe`), and a whole `**` segment matches any number of folders.
  Matching is case-insensitive and stops at folder boundaries.

`company` / `product` are text the PE CompanyName / ProductName contains
(case-insensitive); `args` is text the launch arguments contain
(case-insensitive, spacing collapsed), which is how a generic host names what
it runs: `{ "exe": "pythonw.exe", "args": "spyder-script.py" }`,
`{ "exe": "cmd.exe", "args": "vsdevcmd.bat" }`,
`{ "exe": "perfmon.exe", "args": "/res" }` (Resource Monitor); `"args": ""`
requires that the item passes no arguments (`cmd.exe` alone is Command
Prompt). A path match counts as a condition, and more matched
conditions mean a stronger match (none: weak, one: medium, two or more:
strong); a program segment with a wildcard inside a name
(`图吧工具箱*\图吧工具箱*.exe`) still names the program and counts like an
exact name. A pattern whose program segment is only a wildcard (`*.exe`)
covers a whole install folder (`Windows Kits\10\**\*.exe`): it adds no
condition, and a program name wins a tie with it, so a product inside the
folder (`windbg.exe`) keeps its own identity. A generic name
(`launcher.exe`, `update.exe`, `electron.exe`, `shell.exe`, …) is allowed
only with a condition or as a path, and two products may share a name when
their conditions or paths differ. `portablePathPattern(path)` turns a real
program path into a pattern that survives other drives and install roots (it
stops at `Program Files`, `AppData`, user folders, and the user profile under
`Users`, whose name never enters a pattern, and turns version folders into
`*`); `pathPatternProblems` and `compilePathPattern` check and match
patterns.

### `url` entries

```json
{ "id": "Snapbreak.DoorsParadox", "url": "com.epicgames.launcher://apps/*:*:91e82f342ebf42309703e9ba363daedf", "origin": "curated", "reviewed": "2026-11-28" }
{ "id": "Bilibili.Bilibili", "url": "https://bilibili.com", "origin": "curated", "reviewed": "2026-11-28" }
```

A pattern is `scheme://host/segment/…`. Scheme and host compare
case-insensitively, `http` equals `https`, and a leading `www.`, user info,
ports, the query, and the fragment are ignored. The host is literal or `*.`
plus a domain of two or more labels (every subdomain and the domain itself).
Path segments are percent-decoded, compare case-insensitively, and match the
URL's first segments (a prefix), with `*` inside a segment and a whole `**`
segment for any number of segments, so
`com.epicgames.launcher://apps/*:*:<appName>` matches Epic's launch
shortcuts for one game. The most specific matching pattern wins; a launcher
URI is a strong match, a web address (`http`, `https`, `ftp`) medium (a site,
not an installed program). Steam launch URLs belong in `steam`, and `file:`
URLs are programs (`windows-exe`). `urlPatternProblems`, `compileUrlPattern`,
and `normalizeUrl` check and match patterns.

## Resolution: one item, one identity

A resolution always concerns exactly one item, the thing as the user sees it:
a desktop shortcut, an internet shortcut, a program file, a Start Menu
entry, a media session. Its result is at most one identity. The item is the
subject, never its resolved target on its own: a shortcut to `pythonw.exe`
that runs Spyder is Spyder, two shortcuts to `cmd.exe` are Command Prompt
and a Visual Studio developer prompt, and a Steam shortcut is its game. The
item's evidence has two layers, read in this order:

1. **The item's own facts** (`ItemFacts`): the AUMID it declares, the URL it
   opens, the arguments it passes. A launcher the item goes through (Squirrel,
   `explorer.exe shell:AppsFolder`, `steam.exe`, `mmc.exe`) is unwrapped while
   reading them.
2. **The program it launches** (`ProgramFacts`): the target after launcher
   unwrapping, or the program file itself — its paths, file names, and PE
   version strings.

`resolve` weighs both and returns the strongest match; on a tie the item's
own declarations win over its program, in the order `windows-app`, `steam`,
`url`, then `windows-exe` (whose `args` conditions read layer 1). Evidence of two items
is never merged, and a consumer that shows a shortcut resolves that
shortcut, not the file it points at.

## Item types

Most of a desktop is not a product: folders, Downloads, the Recycle Bin, a
drive, documents, pictures, a web link. Every item whose target is known gets
exactly one **type** from a closed vocabulary (`src/data/item-types.json`),
so a consumer — an icon pack, a launcher, a file grouping — can address all
of it. The classifiers return null only when there is nothing to type: a
shortcut that could not be read, or evidence that names nothing it opens.

| Type | What | Recognized by |
| --- | --- | --- |
| `program` | software: a program file (`.exe`, `.msc`, `.cpl`), an AUMID or AppsFolder item (`shell:AppsFolder\<AUMID>`), a non-web URI (`steam://…`, `ms-settings:`) | the evidence above |
| `web` | a web address (`http`, `https`, `ftp`) | the URL |
| `place`, `place/computer`, `place/recycle-bin`, `place/network`, `place/control-panel`, `place/libraries`, `place/quick-access` | a shell location with no file-system path | shell CLSID (shortcut ID list, `::{…}`), `shell:` canonical name |
| `drive`, `drive/system`, `drive/network` | a volume root, the Windows drive, a `\\server\share` root | the path |
| `folder`, `folder/desktop`, `folder/documents`, `folder/downloads`, `folder/music`, `folder/pictures`, `folder/videos`, `folder/home`, `folder/onedrive`, `folder/start-menu`, `folder/startup`, `folder/app-data`, `folder/program-files`, `folder/windows` | a folder, or a known folder | KNOWNFOLDERID path, shell CLSID, `shell:` name |
| `file`, `file/text`, `file/document`, `file/spreadsheet`, `file/presentation`, `file/image`, `file/video`, `file/audio`, `file/archive`, `file/disk-image`, `file/installer`, `file/script`, `file/code`, `file/font` | a file, by category | file extension |

- A type id is lowercase segments joined by `/`; it never looks like an app
  id, so the two can share a key space. A type's parent is its prefix
  (`folder/downloads` → `folder`): consumers fall back along
  `itemTypeLineage`. Types are never removed or renamed.
- The type is a fallback name, never an identity: two items of the same type
  are not the same thing, and a consumer uses an item's app id first, then a
  specific key it owns (a file extension), then the type lineage.
- The type describes the same one item `resolve` takes: what the shortcut,
  internet shortcut, or file opens, as the user sees it.
- Each record carries the standard identifiers that recognize it — file
  extensions, Windows KNOWNFOLDERIDs, shell CLSIDs, `shell:` canonical names,
  default paths — and the freedesktop Icon Naming Specification name that
  draws it (`folder-download`, `user-trash`), so a Linux icon theme maps onto
  the same vocabulary.

```ts
import { ITEM_TYPES, itemTypeLineage } from "@sapphire/app-identity";
import { classifyEntry, classifyItem, itemTypeOfShellLocation, readItemEvidence } from "@sapphire/app-identity/windows";

// One desktop entry: a shortcut by what it opens, anything else by itself.
await classifyEntry(path, await readItemEvidence(path, readFile, process.env), { environment: process.env, isDirectory });
// → "folder/downloads", "place/recycle-bin", "program", "web", "file/video", … or null for an unreadable shortcut
classifyItem({ urls: ["https://bilibili.com"] }, { environment: process.env });  // → "web" (from evidence alone, no directory check)
itemTypeOfShellLocation("::{645FF040-5081-101B-9F08-00AA002F954E}");             // → "place/recycle-bin"
itemTypeOfShellLocation("shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"); // → "program"
itemTypeLineage("folder/downloads");                                             // → ["folder/downloads", "folder"]
```

Shell locations without a file-system path are Shell parsing names
(`::{CLSID}`, `shell:Downloads`) wherever they appear — a shortcut whose
target is one shell folder, `explorer.exe <location>`, a host's own desktop
item — and `itemTypeOfShellLocation` (which `itemTypeOfPath` uses) names them
by their last `::{CLSID}` segment or `shell:` name, and something inside a
`shell:` folder by its own name (`shell:Downloads\a.pdf` is a document); a
location the vocabulary has no name for, including an unlisted `shell:` name,
is `place`; an app inside AppsFolder is a `program`. `ITEM_TYPES` (root entry
only) is the whole vocabulary. `knownFolderPaths(environment, resolve)` builds
the machine's known folder paths once: `resolve` maps a KNOWNFOLDERID to its
real path (`SHGetKnownFolderPath`, Electron `app.getPath`) in hosts that can
ask Windows, on top of every type's default paths
(`%USERPROFILE%\Downloads`), which alone miss folders the user or OneDrive
moved. `directory` is the caller's check of the target; without it a path
with no extension counts as a folder, and `classifyEntry` asks `isDirectory`
only where the type depends on it.

## Usage

Build a catalog from the registry and the sources you use:

```ts
import { createAppCatalog } from "@sapphire/app-identity";
import { APP_IDS } from "@sapphire/app-identity/data/ids";
import { WINDOWS_EXE } from "@sapphire/app-identity/data/windows-exe";
import { WINDOWS_APP } from "@sapphire/app-identity/data/windows-app";
import { STEAM } from "@sapphire/app-identity/data/steam";
import { URLS } from "@sapphire/app-identity/data/url";
import { ANDROID } from "@sapphire/app-identity/data/android";

const catalog = createAppCatalog({
  ids: APP_IDS,
  sources: { "windows-exe": WINDOWS_EXE, "windows-app": WINDOWS_APP, steam: STEAM, url: URLS, android: ANDROID }
});

catalog.resolve({ exeNames: ["Weixin.exe"] });
// → { id: "Tencent.WeChat", source: "windows-exe", rule: "exe", strength: "weak", conditions: [], … }
catalog.resolve({ exeNames: ["claude.exe"], version: { companyName: "Anthropic PBC", productName: "Claude Code" } });
// → { id: "Anthropic.ClaudeCode", rule: "exe", strength: "medium", conditions: ["product"], … }
catalog.resolve({ exeNames: ["launcher.exe"], paths: ["D:\\WeGameApps\\英雄联盟\\WeGameLauncher\\launcher.exe"] });
// → { id: "RiotGames.LeagueOfLegends", rule: "path", strength: "medium", conditions: ["path"], … }
catalog.resolve({ exeNames: ["pythonw.exe"], arguments: "C:\\ProgramData\\anaconda3\\Scripts\\spyder-script.py" });
// → { id: "Spyder.Spyder", rule: "exe", strength: "medium", conditions: ["args"], … }
catalog.resolve({ aumids: ["SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"] });
// → { id: "Spotify.Spotify", source: "windows-app", rule: "msix", strength: "strong", … }
catalog.resolve({ urls: ["steam://rungameid/367520"] });
// → { id: "TeamCherry.HollowKnight", source: "steam", rule: "steam", strength: "strong", … }
catalog.resolve({ urls: ["https://www.bilibili.com/video/BV1"] });
// → { id: "Bilibili.Bilibili", source: "url", rule: "url", strength: "medium", key: "https://bilibili.com", … }

catalog.mapped("android", "Microsoft.Edge");                     // → ["com.microsoft.emmx", "com.microsoft.emmx.dev", …]
catalog.mapped("android", "Microsoft.Calculator");               // → [] (only counterparts)
catalog.mapped("android", "Microsoft.Calculator", { counterparts: true }); // → ["com.google.android.calculator", …]
catalog.byMapped("android", "com.tencent.mm");                   // → [Tencent.WeChat]
catalog.byMapped("android", "com.google.android.calculator", { counterparts: true }); // → [Microsoft.Calculator]
catalog.lineage("TeamViewer.TeamViewer.QuickSupport");           // → [QuickSupport, TeamViewer]
catalog.get("Crytek.HuntShowdown1896");                           // → Crytek.HuntShowdown (by alias)
```

`@sapphire/app-identity/data` exports `APP_IDENTITY_DATASET`, every source at
once; `@sapphire/app-identity/data/<source>` (`ids`, `windows-exe`,
`windows-app`, `steam`, `url`, `android`, `ios`, `macos`, `winget`) one part.
`resolve` picks the strongest match over the loaded recognition sources (tie
order above); `mapped` and `byMapped` leave counterparts out unless asked;
`validateDataset` checks a dataset's invariants.

### Windows evidence

```ts
import { readItemEvidence, withProgramVersion } from "@sapphire/app-identity/windows";

const evidence = await readItemEvidence(path, (file) => fs.readFile(file), process.env);
const withVersion = evidence && (await withProgramVersion(evidence, openRandomAccess));
const identity = withVersion && catalog.resolve(withVersion);
```

A host that caches version strings itself reads them with
`readPeVersionInfo` for the file `programVersionTarget(evidence)` names and
turns them into the evidence shape with `peVersionStrings(info)`.

`@sapphire/app-identity/windows` reads `.lnk` files ([MS-SHLLINK] byte parser:
target, RelativePath, arguments, AUMID, the parsing name of a single shell
folder target; `readItemEvidence` resolves a target that is only a
RelativePath against the shortcut's folder),
`.url` internet shortcuts (the first `URL=` counts), and PE version resources
(`readPeVersionInfo` over a random-access source), and unwraps launchers:
Squirrel `Update.exe --processStart X.exe`, `explorer.exe shell:AppsFolder\<AUMID>`,
any other `explorer.exe <location>` (the path, Shell parsing name, or URI it
opens — `/select,<item>` opens the item's folder — never File Explorer itself),
Chromium-family web-app shortcuts (`--app-id=`), which never resolve to
their browser, `mmc.exe <console>.msc` (the console first), and Steam game shortcuts (`steam.exe -applaunch <appId>` or a
`steam://` argument), which carry the game's launch URL instead of Steam.
Non-file URLs (`.url` files, unwrapped Steam shortcuts) are evidence `urls`,
and other shortcuts keep their `arguments`; `exeNames` only ever name program
files. Readers take bytes or a random-access source; callers own file
access, limits, timeouts, and caching.


`@sapphire/app-identity/testing` builds synthetic `.lnk` bytes for tests.

## Maintaining the data

```powershell
pnpm install
pnpm test                      # package tests + tool tests, includes dataset validation
node tools/app-identity.ts check
node tools/app-identity.ts scan --out tmp/scan.json
node tools/app-identity.ts enrich new --scan tmp/scan.json --scoop <scoop bucket>... --index <winget index.db> --out tmp/new.json   # needs DEEPSEEK_API_KEY
node tools/app-identity.ts enrich msix --index <winget index.db> --out tmp/msix.json
node tools/app-identity.ts accept tmp/new.json tmp/msix.json
```

`windows-exe` is the primary source. Every tool, the review workflow, the
origin values, and the measured coverage are in `docs/maintenance.md`.
Contributions add or correct entries under the same rules: the product's own
identifiers only, conditions for shared or generic executable names, nothing
unverified.
