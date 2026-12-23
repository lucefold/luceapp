# Maintenance

How the package turns what a machine shows into an app id, the rules each
part of the dataset follows, the tools that maintain it, and the measured
coverage. The protocol itself (ids, registry, sources, resolution) is in the
README.

Keep the package free of runtime dependencies and of any consumer's concepts:
consumers import it; it imports nothing from them. Its source uses `.ts`
import specifiers (`rewriteRelativeImportExtensions`) and imports the JSON
data with import attributes, so the tools run it directly with Node type
stripping; consumers that compile its source need the same compiler option,
and consumers of the built `dist` need nothing.

## Layout

| Entry | Owns |
| --- | --- |
| `luceapp` | the protocol: `isAppId`, `appIdKey`, the keys consumers compare by (`exeNameKey`, `identifierKey`, `pathKey`, `steamAppIdOfUrl`, `PROGRAM_FILE_PATTERN`), the model (`AppIdentity`, source entry types, `SOURCE_KINDS`), evidence types (`ItemFacts`, `ProgramFacts`), path and URL pattern helpers, `validateDataset`, `createAppCatalog` (`get`, `productOf`, `lineage`, `mapped`, `byMapped`, `resolve`), and the built-in providers (`BUILTIN_PROVIDERS`, `BUILTIN_IDS`, `builtinIdentity`, `fileIdOfExtension`, `fileIdOfName`) |
| `luceapp/data/<source>` | one part of the dataset: `ids` (`APP_IDS`), `windows-exe`, `windows-app`, `steam`, `url` (`URL`), `android`, `ios`, `macos`, `winget` |
| `luceapp/data` | `APP_IDENTITY_DATASET`, every part at once |
| `luceapp/windows` | byte readers: `.lnk` (`isShellLink`, `parseShellLink`), `.url` (`parseInternetShortcut`, `fileUrlPath`), PE version resource (`readPeVersionInfo`, `peVersionStrings`); `programPathForms`, `isShellParsingName`; evidence builders `readItemEvidence`, `shortcutEvidence`, `programEvidence`, `internetShortcutEvidence`, `programVersionTarget`, `withProgramVersion`; Windows ID resolution with `resolveEntry`, `resolveItem`, `idOfPath`, `idOfShellLocation`, `knownFolderPaths` |
| `luceapp/testing` | `buildShellLink`, synthetic `.lnk` bytes for tests |

Helpers only the maintenance tools need (`GENERIC_EXECUTABLES`,
`hasExeCondition`, `conditionKey`, `mappedValue`, …) are not exported; the
tools import the modules directly.

The `exports` map resolves the custom `source` condition to `src/*.ts`
(workspace consumers compile the source: every Sapphire Vite, Vitest, and
TypeScript config resolves `source` first); everything else gets the built
`dist`, which `prepack` builds. There is no `development` condition: a
consumer without `source` gets `dist`, never the source by accident.

Readers take bytes or a `RandomAccessFile` and never touch the file system
themselves, so callers own size limits, timeouts, caching, and process
placement.

## From a machine to an app id

Each step concerns one item as the user sees it (README, "Resolution: one
item, one identity"); reading its target is part of collecting that item's
evidence, not a change of subject.

1. **Read** the item: `.lnk` → `ShellLinkInfo` (target, arguments,
   AUMID); `.url` → URL; a program path as is.
2. **Unwrap launchers** (`evidence.ts`): Squirrel
   `Update.exe --processStart[AndWait] X.exe` names `X.exe` first;
   `explorer.exe shell:AppsFolder\<AUMID>` carries that AUMID and no File
   Explorer identity; a Chromium-family web-app shortcut (`--app-id=`)
   carries only its own AUMID, never its browser's executable; a
   `steam.exe -applaunch <appId>` (or `steam.exe steam://rungameid/<appId>`)
   shortcut carries `steam://rungameid/<appId>` and no Steam identity;
   `mmc.exe <console>.msc` names the console first. Every other shortcut keeps
   its `arguments` for `args` conditions, and environment variables in its
   target (`%comspec%`) are expanded before the file name is taken.
   `file:` URLs become program evidence; other URLs stay in `urls`.
3. **Path forms**: each program path is offered expanded and once per known
   folder it lies in, collapsed to that placeholder, longest folder first
   (`%LOCALAPPDATA%\X\x.exe`, `%USERPROFILE%\AppData\Local\X\x.exe`), so a
   pattern anchored at any placeholder matches. A shortcut target that is only
   a RelativePath is resolved against the shortcut's folder first, and
   `exeNames` only ever hold program file names (a shortcut to a document or
   a folder has none).
4. **Version strings** (`withProgramVersion`, `programVersionTarget`,
   `peVersionStrings`): the target program's PE CompanyName, ProductName, and
   OriginalFilename, read from an absolute `.exe` target reached directly or
   opened by `explorer.exe <program>` — none for an item reached through
   another launcher, whose target would be the launcher.
5. **Resolve** over the loaded recognition sources, in parallel:
   `windows-app` (exact AUMID, or the package family of a packaged AUMID —
   strong), `steam` (the app id of a `steam://rungameid|run|launch/<appId>`
   URL — strong; store pages and 64-bit mod or non-Steam shortcut ids are
   not apps), `url` (the most specific URL pattern any of the item's URLs
   matches — strong for a launcher URI, medium for a web address), and
   `windows-exe` (path patterns and the file name, else the
   OriginalFilename; the candidate with the most matched conditions wins —
   none weak, one medium, two or more strong — so a conditioned name can beat
   a bare path; a path pattern counts as a condition unless its program
   segment is only a wildcard). The strongest match wins; tie order in the
   README.

The `.lnk` reader is a bounds-checked [MS-SHLLINK] byte parser (LinkInfo,
string data, ID-list long names, property-store AUMID), not `IShellLinkW`
through COM: COM would be a blocking call per item, a native rebuild, and
yields no AUMID. The byte reader resolves Chinese and Japanese targets
correctly by preferring Unicode sources over ANSI LinkInfo paths (verified
against 96 real desktop shortcuts).

The PE reader touches only headers, the resource directory, and the version
block: 12 small reads (largest < 1 KB), 0.5–3 ms per program on real files
(notepad, explorer, Chrome, Weixin, Electron; 2026-11-27). Consumers that
read it per item should cache by path and modification time.

## Built-in providers

`src/data/providers.json` groups IDs by provider. Each group owns its `Default`
ID. Add a format under `File` with a canonical dot-separated ID, English name
and lowercase extensions without leading dots. Group alternate spellings of the
same format. Compound suffixes such as `tar.gz` take priority. Record known
folder IDs, shell names, CLSIDs and default paths on the corresponding built-in
record. Product IDs and aliases cannot claim a built-in provider prefix.

Add the ID to `packages/luceicon/tools/windows-11-icons.json` under its own
resource or an existing resource's `also` list. This controls only the Windows
example's artwork. `pnpm --filter @lucefold/luceicon icons:win11` refreshes local
examples. `pnpm test` checks provider ownership, suffix uniqueness and Windows
identifiers; `pnpm --filter @lucefold/luceicon test` checks the example mappings.

LuceIcon (`packages/luceicon`) has its own `typecheck`, `test`, `build`,
`build:preview`, `dev` and `icons:win11` scripts (`pnpm --filter @lucefold/luceicon
<script>`). The root scripts cover `luceapp` alone, so a consumer that checks
the package out as a workspace member (Luce's submodule) runs them without
LuceIcon's dependencies.

## Dataset rules

Everything is data only (CC0); every registry entry and source entry has an
`origin` and a `reviewed` date, and nothing enters unverified. `node
tools/luceapp.ts check` (and the package test) enforces the invariants:

- **Registry**: one identity per product; ids follow the README (casing
  included: winget's spelling for a reused winget id, a code-host handle as
  written, else PascalCase). `variantOf` only for a channel or edition the
  user sees as a distinct program, naming a registered id (not an alias);
  every source entry points at a registered id (not an alias); review dates
  are real calendar dates.
- **`windows-exe`** (the primary source): exactly one of `exe` (lowercase
  file name) and `path` (a path pattern, README); a name in
  `GENERIC_EXECUTABLES` (shared updaters and installers, generic names,
  runtime hosts such as `electron.exe` and `nw.exe`, web-app proxies) only
  with a condition or as a path; entries sharing a name must differ in their
  conditions or paths. A generic host (`python[w].exe`, `cmd.exe`,
  `rundll32.exe`, `wslg.exe`, `perfmon.exe`, `control.exe`) is recognized by
  an `args` fragment that names what it runs and no other install's: a
  script or batch file name (`spyder-script.py`, `vcvarsall.bat`), a product
  folder (`k-lite codec pack`), a switch (`/res`), or a WSL command
  (`-- tilix`), never a user's own path. `"args": ""` claims the host
  launched with no arguments (`cmd.exe` → Command Prompt). `company` /
  `product` are distinctive fragments of the PE strings (`Rockstar Games`,
  not `Inc.`; `Claude Code`), taken from a real program or the product's own
  version resource source — never guessed. Prefer a path when the name is
  generic and the install folder names the product (`英雄联盟\WeGameLauncher\
  launcher.exe`, `baidu\infoflow\iLauncher.exe`, `Nilesoft Shell\shell.exe`):
  start from `portablePathPattern` of a real install, an installer's default
  folder, or a Scoop manifest's layout, keep one or two named folders, and
  use `*` for version folders and versioned names (`bin\gimp-*.exe`). Anchor
  a path at `%Folder%` only when the product always installs there
  (`%SystemRoot%\System32\calc.exe`). A short or common name needs a
  condition or a path even when it is not in `GENERIC_EXECUTABLES` — the
  winget index and Scoop show how often names repeat: `claude.exe` is the
  desktop app by its Squirrel folder and Claude Code by ProductName,
  `chrome.exe` is Chrome by its install folder or ProductName (Dichromate
  ships one too), `calc.exe` by `System32`. A name with no verifiable
  condition stays out (`kimi.exe`: the Kimi CLIs; `arc.exe`: an archiver;
  Arc itself is recognized by its package family; `cemu.exe`: the TI
  emulator CEmu's qmake build carries ProductName `CEmu`, which a `Cemu`
  condition also matches, and no install folder could be verified).
- **`windows-app`** uses `msix` for a single product's package family. When
  separate products share a package, register their full `aumid` values instead.
  For example, the Windows Mail and Calendar entries share one package with an
  account-management helper. A family-wide match would incorrectly assign the
  same product to all three. The validator requires different products in such
  a group and rejects a simultaneous `msix` rule. For Win32, `aumid` holds
  only stable IDs. Avoid installed versions (`Zotero.Zotero.6.0.36`,
  `Mathworks.MATLAB.MATLAB.R2025b`), install hashes (`Blend.f01f3b9e`, Firefox's
  `1B531FC1C5ABAC3F;…`), paths and framework defaults such as `com.electron.app`.
  An Office product-generation suffix like `….EXE.15` is stable.
- **`steam`**: one product per Steam app id (decimal, 32-bit). Only apps a
  user launches (store type `game` or `application`), never DLC, demos,
  soundtracks, or dedicated servers; an edition that replaced the original
  under the same app id is the product (`Disco Elysium - The Final Cut` →
  `ZAUM.DiscoElysium`). Publisher is the brand owner: the developer studio,
  or the publisher when it owns the franchise.
- **`url`**: one product per normalized pattern. A launcher URI keys the
  platform's stable app id, not a per-install value (Epic: the third,
  `appName` part of `apps/<namespace>:<catalogItem>:<appName>`, with `*` for
  the other two; Ubisoft: `uplay://launch/<gameId>`). A web address names
  the product's own site or web app at the narrowest host and path that is
  still the product (`https://store.steampowered.com`, not
  `https://*.steampowered.com`, which takes in the help site); never
  a support, download, donation, or documentation page — those are links
  about a product, not the product. Steam launch URLs belong in `steam`.
- **Mapping sources** (`android`, `ios`, `macos`, `winget`): the product's own
  ids, primary first — never a lookalike, a client of a related service, or a
  third-party port. Another vendor's equivalent is allowed only marked
  `"relation": "counterpart"` (the Windows system apps' Google/AOSP
  pairings). `macos` holds Mac App Store bundle ids only; `winget` only ids
  present in the winget source index.

Provenance values in use: `curated` (by hand from vendor documentation and
store listings), `legacy-sapphire` (the legacy Sapphire exe↔package list,
corrected), `scoop-lawnicons` (Scoop shortcut names × Lawnicons appfilter
names, reviewed), `scan-deepseek` and `scoop-deepseek` (enrichment of
scanned and Scoop-listed programs), `itunes-deepseek` (App Store ids),
`steam-deepseek` (Steam apps named from their store details),
`winget-index` (package families). A migrated value keeps the origin of the
record it came from.

## Maintenance tools

`node tools/luceapp.ts` (`pnpm tool`) writes review lists to `tmp/`;
only `accept` writes the dataset.

| Command | Does |
| --- | --- |
| `check [--appfilter <file>...]` | validates the dataset; with appfilters, lists identities whose Android ids no pack covers |
| `candidates --scoop <bucket>... --appfilter <file>... --out tmp/…` | pairs Scoop shortcut names with appfilter `name` attributes (Lawnicons, Arcticons) |
| `winget --index <index.db> --out tmp/…` | checks the `winget` source against the winget source index and lists unlisted matches by package family, command, or name |
| `scan [--dir <folder>...] [--start-menu] --out tmp/…` | resolves desktop entries and optional Start Menu shortcuts to a single `identity`, includes program version strings, reports `byId` counts and product coverage of launchable items |
| `enrich new [--scan <scan.json>] [--scoop <bucket>...] [--index <index.db>] [--apple] [--concurrency <n>] --out tmp/…` | DeepSeek-assisted identities for programs no `windows-exe` entry covers |
| `enrich msix --index <index.db> --out tmp/…` | package family names the winget index lists for an identity's winget packages (no model) |
| `enrich fill --out tmp/…` | DeepSeek-assisted App Store ids and Mac bundle ids (secondary) |
| `enrich steam [--scan <scan.json>] [--top] [--appid <id>...] --out tmp/…` | identities for Steam apps that scanned shortcuts launch, Steam's most played chart lists, or that are given |
| `accept <proposals.json>...` | merges proposals that passed every gate with high confidence into the registry and sources, then validates |

The winget index is `Public/index.db` inside
`https://cdn.winget.microsoft.com/cache/source.msix` (MIT data, ~22 MB,
SQLite schema v1 read through `node:sqlite`).

## Releasing

`luceapp` and `@lucefold/luceicon` share a version. Update both manifests and
keep LuceIcon's `luceapp` peer range compatible. Push the reviewed commit to
`main`. Pull requests and pushes to `main` run the Windows checks and builds
with read-only access.

Create an annotated `v<version>` tag on that commit and push the tag. Run
`publish.yml` manually for each package. For example, to inspect the LuceApp
archive for 0.2.0, run
`gh workflow run publish.yml -R lucefold/luceapp --ref v0.2.0 -f mode=preview -f package=luceapp`.
Download the `npm-package` artifact for that run. Use `mode=publish` for the
release and verify `dist.integrity` against that run's archive. Release
`luceapp` first, then select `package=@lucefold/luceicon`. If only one
package needs publishing, select just that package.

The publish job requires a tag matching both versions and uses the archive
from the check job. Set up [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)
per package for `lucefold/luceapp`, workflow `publish.yml`, with `npm publish`
allowed. For a new package, a maintainer can first publish the reviewed
preview archive with `npm publish <archive.tgz> --access public --registry=https://registry.npmjs.org/`
and complete npm's two-factor check. Configure its trusted publisher for
subsequent versions.

## Enrichment

Windows desktop recognition comes first; App Store ids are secondary.

Nothing that names a person leaves the machine or enters the CC0 dataset:
the prompt carries a sighting's install paths only as `%Folder%` placeholder
forms or portable patterns, and `portablePathPattern` drops the profile
folder under `Users`.

`tools/enrich.ts` uses DeepSeek (`DEEPSEEK_API_KEY`) to decide, never to
supply. A program sighting is an unresolved program from a `scan` (with its
PE version strings; a generic executable name only with a CompanyName or an
install folder that names it; one sighting per install location) or a
Scoop app whose shortcuts name executables no entry claims (main and extras
buckets: 2,031 apps with shortcuts; their description and homepage go into
the prompt). For each one it gathers candidates from authoritative sources —
the sighting's own executables, the winget index (by command and name),
Google Play detail URLs in DeepSeek web-search hits (Play itself is not
fetched), and with `--apple` Apple's iTunes Search API (US store, then the
Chinese store) — and asks the model which candidates are the same product by
the same vendor. Sightings run six at a time (`--concurrency`); DeepSeek
requests are spaced by their start and overlap, while Apple stays serialized
at its ~20 requests a minute. `--limit` and `--concurrency` take positive
whole numbers. Each proposal records its failed gates:

- every executable must come from the sighting, and every Android package,
  App Store id, Mac app, and winget id from the candidates (an invented
  identifier fails);
- a new identity's id must be an app id, and its executables must not
  identify another product already.

`accept` takes only proposals without failed gates and with `high`
confidence, in order. It adds the identity (new) and the source entries,
each with the proposal's origin and today's date; a proposal landing on an
identity added earlier in the batch fills it. A generic executable is added
as the sighting's portable path pattern (`portablePathPattern`, CompanyName as
a further condition when known), else with its CompanyName as the condition;
one that an unconditional entry already gives another product, with its
CompanyName, else as the path pattern. An executable with neither is dropped
(the proposal is rejected when none is left). Package families
another identity owns are dropped, and so are Steam apps (the proposal is
rejected when none of its Steam apps is left). Nothing is written if the
merged dataset does not validate.

`enrich steam` takes Steam app ids from a scan's unresolved launch URLs,
Steam's most played chart (`--top`, `ISteamChartsService/GetMostPlayedGames`,
about 100 apps), or `--appid`, skips ids the `steam` source covers, and
reads each app's English store details (`store.steampowered.com/api/appdetails`,
keyless, spaced 1.6 s for its ~200 requests per 5 minutes). DLC, demos, and
other non-product store types are skipped without a proposal. The model only
names the product: it gets the app (id, name, developers, publishers) and the
registered identities whose names match, and answers an existing id (fill)
or a new `Provider.Name` ID and English name. Gates: the id must be an
app id; an existing id must be one of the candidates; a new id's publisher
segment must match a developer or publisher of the app when those are
written in Latin letters.

Review the proposal files before accepting — the gates prove every
identifier exists, not that the model matched the right product — and mark
rejections in the file (`failed`), so `accept` keeps them out.

## History of the data

- 2026-11-25 (as the Sapphire icon-pack identity table): 165 candidates from
  Scoop main+extras × Lawnicons, 93 accepted, plus 7 corrected legacy
  Sapphire pairs and 5 exe additions — 210 entries. Rejected kinds of match:
  same-name different products (Insomnia, Reaper, Rider, Beaker), clients of
  a related service (GitHub Desktop → GitHub, Git → Git+), third-party mobile
  ports, generic exe names (`auth.exe`, `session.exe`).
- 2026-11-27: migrated to `Publisher.Product` ids against the winget index
  (163 of 210 had a winget candidate; every listed winget id is present);
  packaged AUMIDs became package families; 15 stable Win32 AUMIDs observed
  by `scan` were added (`Chrome`, `MSEdge`, `Microsoft.Office.WINWORD.EXE.15`, …).
- 2026-11-28, App Store ids for existing identities: 157 of 164 proposals
  accepted. Kept out in review although every identifier existed:
  Microsoft.Photos → Google Photos (another vendor's product),
  Microsoft.Copilot → the Microsoft 365 Office app, NordPass's Mac value (the
  Safari-extension app), and 5 medium-confidence answers. Package families
  from the winget index for 9 identities; the one listed under OpenAI.ChatGPT
  (`openai.codex`, the Codex app) stays out.
- 2026-11-28, registry and parallel sources: the records were split into the
  registry and sources, every value keeping its record's provenance; the
  Windows system apps' Android pairings were marked `counterpart`.
- 2026-11-28, Windows programs: 1,925 programs no entry covered (162 scanned,
  1,763 from Scoop shortcuts) gave 1,851 proposals; 1,648 were accepted —
  1,628 new identities, `windows-exe` 227 → 2,014 entries, `winget` 175 →
  1,153, `android` 231 → 317. Kept out in review: `nw.exe` (the NW.js
  runtime), `exe.exe`, `auth.exe`, `bt.exe`, `github.exe`; `scite.exe` was
  dropped from AutoIt (SciTE is its own product); four publishers' spellings
  were aligned with the registry's. Most ids that differ from a winget
  candidate drop a version or edition the winget id carries
  (`Microsoft.VisualStudio`, `SublimeHQ.SublimeText`) or use the brand owner
  over the winget packager (`Kong.Insomnia`). Package families for 20 more
  identities (PowerToys, Windows Terminal, WSL, PowerShell, NanaZip, …).
- 2026-11-28, desktop review: the misses on the development machine's
  desktops. `Clash.Clash` had fused Clash Verge and Clash for Windows; it
  was split into `ClashVergeRev.ClashVergeRev` and
  `Fndroid.ClashForWindows`, with Clash for Android a counterpart of both.
  19 products added by hand, three of them by install path (League of Legends
  via WeGame's generic `launcher.exe`, Baidu Infoflow's `iLauncher.exe`, Tuba
  Toolbox's year-named folder and executable). Left out: personal builds,
  one-off tools, unpublished games, and two programs whose product could not
  be confirmed (`weflow.exe`, `now playing.exe`).
- 2026-11-28, Steam: the 18 Steam apps this machine's shortcuts launch plus
  Steam's most played chart, 114 app ids; 10 were DLC, servers, or not
  described by the store, 104 proposals all passed their gates. Review
  changed four ids (`KRAFTON.PUBGBattlegrounds` and
  `ArrowheadGameStudios.Helldivers2` for readability,
  `FacepunchStudios.GarrysMod` to match Rust, `ElectronicArts.TheSims4` for
  the brand owner); two filled existing identities (Delta Force, OBS
  Studio), and GTA V's Enhanced and Legacy apps share one identity: 101 new
  identities, 104 `steam` entries.
- 2026-11-28, whole-machine review (desktops and Start Menu): 28 Windows
  built-in tools as `Microsoft.<Tool>` (Task Manager, Control Panel, Run,
  Event Viewer, Services, Task Scheduler, Magnifier, …; `.msc` consoles
  became valid program files), the Windows SDK and DirectX SDK as
  whole-folder path patterns, EA app, K-Lite Codec Pack, Razer Synapse,
  Rockstar Games Launcher, SVP, OpenSSL, Doors: Paradox (Epic), tools of
  registered products (Weasel's server and deployer, Huorong's log viewer,
  Xshell's Xagent, Send to OneNote, Office language preferences, VPet's
  launcher, legacy Sapphire builds), and the first `url` entries (product
  sites, the Steam sites, Epic). Left out: documentation, release notes,
  donation and download pages, uninstallers and maintenance tools, command
  prompts (`cmd.exe`), `rundll32.exe` configuration applets, `.bat`
  launchers, WSL GUI apps (`wslg.exe`), Anaconda's `python[w].exe`
  shortcuts (their AUMIDs carry the install's environment name), personal
  builds, and programs whose product could not be confirmed.
- 2026-11-28, host programs: `args` conditions and `mmc.exe` unwrapping
  recognized 37 more shortcuts — Hyper-V Manager, Resource Monitor, Windows
  Tools, Anaconda Navigator, Jupyter Notebook, Spyder, Anaconda Prompt, five
  K-Lite configuration applets, 16 Visual Studio and two Qt developer
  prompts, the DirectX SDK prompt, and four WSL apps (Clash Verge, Files,
  Tilix, Edge). The plain Command Prompt followed with the empty `args`
  condition (`cmd.exe` launched without arguments). Still out: the Ubuntu
  installer.
- 2026-11-28, review round: short, shared, and versioned names got verified
  conditions or install paths (`chrome.exe`, `claude.exe`, `calc.exe`,
  `cemu.exe`, `mc.exe`, `shell.exe`, `configure.exe`, `gg.exe`, `pd.exe`,
  `wp.exe`, `hm.exe`, `start_windows.exe`, `gimp-3.2.exe`,
  `pcmeterv0.4.exe`); Claude Code joined as `Anthropic.ClaudeCode`; `kimi.exe`
  and `arc.exe` left (no condition could be verified);
  `Crytek.HuntShowdown1896` became `Crytek.HuntShowdown` (old id an alias).
  The desktop scan kept every identity and type (103 / 115); Tuba Toolbox's
  partial-wildcard path rose from weak to medium.

## Real-machine coverage

On 2026-12-23, Windows 11 build 26300 exposed 30 Microsoft launch entries in
`Get-StartApps` with the Store publisher suffix `_8wekyb3d8bbwe`. The previous
public data matched 8. Adding Notepad matched 9. After checking the other
entries against AppsFolder and the package manifests, all 30 matched. The
separate `Microsoft.Windows.Photos` entry also resolved alongside OneDrive
Photos. Six Shell-generated shortcuts for each of the 31 targets covered a
direct PIDL and five Explorer argument forms, with neutral filenames. Correct
product matches rose from 54 to 186 of 186. This set was used to curate the
mappings. The Windows account-management helper shares Mail and Calendar's
family and stays unassigned.

A benchmark on Node 24.15 used the same dataset as `3983eac` for both builds.
For three program path forms with version and argument evidence, median catalog
lookup fell from 32.86 to 6.35 microseconds. A strong application declaration
with program evidence took 11.00 then 0.87 microseconds. These measurements
exclude file I/O. On Windows, enumerating all values of `process.env` for
each placeholder cost more than the matching itself. Direct variable reads
and a per-call fallback for key casing avoid retaining stale environment data.

`node tools/luceapp.ts scan` counts desktop entries by `identity.id`. The
product coverage denominator includes product matches, `Shell.Program` and
`Shell.Web`. Only product matches count in the numerator. An unresolved
program remains a candidate for enrichment. On the development machine on
2026-12-13 the desktops (user and Public, their own entries only) held 142
entries, and every one has an ID: **103 / 119 launchable items (87%)** — 70
by executable name, 3 by path, 12 by AUMID, 1 by package family, 16 Steam, 1
URL — plus 15 `Shell.Program`, 1 `Shell.Web`, 7 `Folder.Default` and 16
files by format (`File.DOCX` 5, `File.TXT` 4, `File.BMP` 2, `File.JSON`,
`File.MP4`, `File.QML`, `File.H`, `File.Default` 1 each). The 16 launchable
misses are personal builds, unpublished games, and programs whose product
could not be confirmed. The 2026-11-28 figure on the same machine was
103 / 115 (90%).

Earlier rounds counted every item on the desktops and both Start Menu trees
(`scan --start-menu`). The 2026-11-28 enrichment used this machine's scan as
one input, so its gain there is partly self-measured.

| Round (2026) | Desktop and Start Menu items resolved |
| --- | --- |
| 11-27, before the dataset rounds | 67 of 351 program shortcuts |
| 11-28, Windows programs | 247 / 499 |
| 11-28, paths and Steam | 273 / 499 |
| 11-28, whole-machine review and `url` | 348 / 499 |
| 11-28, `args` conditions | 382 / 499 |

## Not done yet

- Authenticode signer subjects as a `windows-exe` condition (needs a
  certificate parser).
- MSI advertised shortcuts (Darwin descriptor, block `0xA0000006`) and ARP
  uninstall keys as sources: ProductCode → product needs registry reads in a
  utility process and UpgradeCode data.
- Steam game executables under `steamapps\common\<installdir>` (the app id
  is in that library's `appmanifest_<appId>.acf`, which needs directory reads
  the byte readers do not do).
- Non-ASCII `file:` URLs in `.url` files: the reader decodes UTF-16 (BOM) or
  UTF-8, while Windows writes ANSI and puts non-ANSI URLs, UTF-7 encoded, into
  an `[InternetShortcut.W]` section that is not read yet.
- A persistent review ledger: a rejection lives only in a proposal file, so
  a later run proposes it again (the Codex package family did).

## Validation

```powershell
pnpm typecheck
pnpm test
pnpm lint
node tools/luceapp.ts check
```
