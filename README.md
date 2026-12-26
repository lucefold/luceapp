# LuceApp

LuceApp uses a single `Provider.Name` ID for the thing a desktop entry opens.
An application can resolve to `Tencent.WeChat`, a document to `File.PDF`,
a folder to `Folder.Downloads` and the Recycle Bin to `Shell.RecycleBin`.
All four use the same catalog, comparison rules and lookup API.

`Google.Chrome` is Chrome whether a machine shows `chrome.exe`, a shortcut
with AppUserModelID `Chrome`, or the Android app `com.android.chrome`. The id
is the only unique identifier; each of those is an entry in one **source**
that points at the id. Sources are parallel and independent: a consumer
loads the ones it uses, and each entry records where it came from.

- No runtime dependencies; runs in Node, Electron, and browsers.
- Windows evidence (shortcuts, internet shortcuts, PE version resources) is
  read from bytes — no COM, no native code, no blocking calls.
- Code: MIT. Dataset (`src/data/`): CC0.
- Maintained by [Lucefold](https://github.com/lucefold) (棱镜折光).

## Ids

`Provider.Name` accepts two to four segments, up to 128 characters in total.
Segments contain ASCII letters, digits and `-`. IDs compare case-insensitively.
`File`, `Folder`, `Drive` and `Shell` are reserved [built-in providers](#built-in-providers).

For software products, the brand owner (company or project) is the provider.
For example, `Tencent.WeChat` and `Kong.Insomnia` use the publisher's name.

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
| `windows-app` | `aumid` (exact entry) or `msix` (package family name) | recognize a packaged or AUMID-declaring app |
| `steam` | `appId` (Steam app id) | recognize a Steam game or app from its `steam://rungameid/<appId>` launch URL |
| `url` | `url` pattern | recognize a product from a launcher URI (`com.epicgames.launcher://…`, `uplay://…`) or web address a shortcut opens |
| `android` | `package` | map to Android |
| `ios` | `appStoreId` | map to the App Store |
| `macos` | `bundleId` | map to the Mac App Store |
| `winget` | `packageId` | map to winget |

Mapping entries may be `"relation": "counterpart"`: another vendor's
equivalent (a phone's own calculator for Windows Calculator), left out of
`mapped()` unless asked for.

Use `msix` for a packaged application's family. If two products share the
same family, use the exact `aumid` of each entry. For example, Mail and
Calendar each have their own identity in `microsoft.windowscommunicationsapps`.
An unregistered helper in that package falls back to `Shell.Program` in the
Windows resolver. The catalog checks exact IDs before matching families.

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

## Built-in providers

Every catalog includes the [built-in IDs](src/data/providers.json), even
when the caller supplies an empty product registry. `catalog.identities`
enumerates both. `BUILTIN_PROVIDERS` groups the built-ins by provider and
`BUILTIN_IDS` lists their records. `builtinIdentity(id)` looks one up
case-insensitively without a catalog. The same `catalog.get`, `catalog.resolve`
and `catalog.lineage` APIs work for software and files.

| Provider | Examples | Recognition |
| --- | --- | --- |
| `File` | `File.PDF`, `File.DOCX`, `File.XLSX`, `File.PNG`, `File.TarGz` | Filename or suffix |
| `Folder` | `Folder.Documents`, `Folder.Downloads`, `Folder.OneDrive` | Known folder path, Shell name or CLSID |
| `Drive` | `Drive.System`, `Drive.Network` | Drive or network share root |
| `Shell` | `Shell.RecycleBin`, `Shell.Computer`, `Shell.Program`, `Shell.Web` | Shell location or unresolved launch target |

```ts
import { createAppCatalog, fileIdOfExtension, fileIdOfName } from "luceapp";
import { idOfPath, idOfShellLocation } from "luceapp/windows";

const catalog = createAppCatalog({ ids: [], sources: {} });
catalog.resolve({ fileName: "Annual report.PDF" })?.id; // File.PDF
catalog.resolve({ extension: "docx" })?.id;             // File.DOCX
catalog.get("file.jpeg")?.extensions;                  // ["jpeg", "jpg", "jpe", "jfif"]
fileIdOfExtension(".JPG");                              // File.JPEG
fileIdOfName("backups/2026.11.tar.gz");                // File.TarGz
idOfPath("C:\\", { environment: { SystemDrive: "C:" } }); // Drive.System
idOfShellLocation("shell:Downloads");                  // Folder.Downloads
catalog.lineage("File.PDF").map(({ id }) => id);        // ["File.PDF", "File.Default"]
```

`catalog.lineage` walks from the identity to its product (`variantOf`) and
then to its provider's `.Default`. `Shell.Program` and `Shell.Web` have no
fallback: an unresolved program or web link is not a Shell location. A built-in may name a product as its
`variantOf`: `Shell.ControlPanel` is the Shell location of
`Microsoft.ControlPanel`, so its lineage with the published registry is
`Shell.ControlPanel` → `Microsoft.ControlPanel` → `Shell.Default`, and an icon
keyed by the product covers the Shell location too.

`fileIdOfName` accepts a known file's path or name. It tries the longest
registered suffix on the last path segment. Suffixes are case-insensitive
and `fileIdOfExtension` accepts an optional leading dot. Unknown file
formats and extensionless files resolve to `File.Default`. File recognition
uses the name alone. For example, `.ts` means TypeScript. Program files
(`.exe`, `.msc`, `.cpl`) get `Shell.Program` when a product cannot be
identified. When both `fileName` and `extension` are present, the name wins.

On Windows, `resolveEntry` handles directories, shortcuts and ordinary
files together. It prefers the product that a shortcut launches and uses
the target's built-in ID otherwise. `resolveItem` accepts collected evidence
without probing the filesystem. Unknown programs and web links get
`Shell.Program` and `Shell.Web`. Unreadable shortcuts return `null`.
Without a `catalog` in the context, both resolve built-in IDs only, which
suits a consumer that resolves the product separately. `resolveEntry` asks
`isDirectory` about local targets that are neither program files nor known
locations.
`knownFolderPaths(environment, resolve)` accepts a callback that maps
KNOWNFOLDERIDs to real paths, including relocated folders. Pass `directory`
when known to distinguish a dotted folder from a file. Without that fact,
`idOfPath` treats an extensionless path as a folder.

### Migrate from 0.1

- Replace `itemTypeOfExtension` with `fileIdOfExtension`, `itemTypeOfPath`
  with `idOfPath` and `itemTypeOfShellLocation` with `idOfShellLocation`.
  Use `catalog.get(id)` and `catalog.lineage(id)` for metadata and fallback.
- Replace `classifyEntry` and `classifyItem` with `resolveEntry` and
  `resolveItem` and use the result's `id`. Supply `catalog` in the context to resolve products first.
- Replace `folder/downloads` with `Folder.Downloads` and `place/recycle-bin`
  with `Shell.RecycleBin`. For `file/document`, assign the relevant formats
  separately, such as `File.PDF` and `File.DOCX`. Use `File.Default` for
  shared fallback artwork. See the [icon pack migration](packages/luceicon/README.md#migrate-from-luceicon1).
- Regenerate scan reports before enrichment. Read `item.identity?.id` and
  `byId` in place of `item.type` and `byType`.

## Usage

Build a catalog from the registry and the sources you use:

```ts
import { createAppCatalog } from "luceapp";
import { APP_IDS } from "luceapp/data/ids";
import { WINDOWS_EXE } from "luceapp/data/windows-exe";
import { WINDOWS_APP } from "luceapp/data/windows-app";
import { STEAM } from "luceapp/data/steam";
import { URLS } from "luceapp/data/url";
import { ANDROID } from "luceapp/data/android";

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

`luceapp/data` exports `APP_IDENTITY_DATASET`, every source at
once; `luceapp/data/<source>` (`ids`, `windows-exe`,
`windows-app`, `steam`, `url`, `android`, `ios`, `macos`, `winget`) one part.
`resolve` picks the strongest match over the loaded recognition sources (tie
order above); `mapped` and `byMapped` leave counterparts out unless asked;
`validateDataset` checks a dataset's invariants.

### Windows evidence

```ts
import { readItemEvidence, resolveEntry, withProgramVersion } from "luceapp/windows";

const evidence = await readItemEvidence(path, (file) => fs.readFile(file), process.env);
const withVersion = evidence && (await withProgramVersion(evidence, openRandomAccess));
const match = await resolveEntry(path, withVersion, { catalog, environment: process.env, isDirectory });
const id = match?.id; // e.g. Tencent.WeChat, File.PDF or Folder.Downloads
```

A host that caches version strings itself reads them with
`readPeVersionInfo` for the file `programVersionTarget(evidence)` names and
turns them into the evidence shape with `peVersionStrings(info)`.

`luceapp/windows` reads `.lnk` files ([MS-SHLLINK] byte parser:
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


`luceapp/testing` builds synthetic `.lnk` bytes for tests.

## Icon packs

[LuceIcon](packages/luceicon/README.md) (`@lucefold/luceicon`) matches static
SVG and PNG artwork to a single LuceApp ID. In the Aurora example
`pack.resolve("File.PDF").path` is `icons/File.PDF.svg`. Use
`pack.resolveAppearance(id, "dark")` for mode-specific artwork and tint.
The [packaging command](packages/luceicon/README.md#distribute-a-pack) creates
one `.luceicon` ZIP with the manifest, artwork and credits.
Run `pnpm install` and `pnpm --filter @lucefold/luceicon dev --open` from this repository to
preview Aurora or local Windows 11 icons, open your own artwork folder and
export a `manifest.json`.

## Maintaining the data

```powershell
pnpm install
pnpm test                      # package tests + tool tests, includes dataset validation
node tools/luceapp.ts check
node tools/luceapp.ts scan --out tmp/scan.json
node tools/luceapp.ts enrich new --scan tmp/scan.json --scoop <scoop bucket>... --index <winget index.db> --out tmp/new.json   # needs DEEPSEEK_API_KEY
node tools/luceapp.ts enrich msix --index <winget index.db> --out tmp/msix.json
node tools/luceapp.ts accept tmp/new.json tmp/msix.json
```

`windows-exe` is the primary source. Every tool, the review workflow, the
origin values, and the measured coverage are in `docs/maintenance.md`.
Contributions add or correct entries under the same rules: the product's own
identifiers only, conditions for shared or generic executable names, nothing
unverified.
