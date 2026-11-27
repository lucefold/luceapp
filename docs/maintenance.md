# Maintenance

How the package turns what a machine shows into an app id, the rules the
dataset follows, the tools that maintain it, and the measured coverage. The
protocol itself (ids, records, resolution) is summarized in the README.

Keep the package free of runtime dependencies and of any consumer's concepts:
consumers import it; it imports nothing from them. Its source uses `.ts`
import specifiers (`rewriteRelativeImportExtensions`), so the tools run it
directly with Node type stripping, and consumers that compile its source need
the same compiler option.

## Layout

| Entry | Owns |
| --- | --- |
| `@sapphire/app-identity` | `isAppId`, key normalizers, `AppRecord`, `validateAppRecords`, `createAppCatalog` / `appCatalog` (`get`, `productOf`, `lineage`, `byPlatformId`, `platformIds`, `resolve`), the dataset `APP_RECORDS` |
| `@sapphire/app-identity/windows` | byte readers: `.lnk` (`parseShellLink`), `.url` (`parseInternetShortcut`), PE version resource (`readPeVersionInfo`); `programPathForms`; evidence builders `readItemEvidence`, `shortcutEvidence`, `programEvidence`, `internetShortcutEvidence` |
| `@sapphire/app-identity/testing` | `buildShellLink`, synthetic `.lnk` bytes for tests |

Readers take bytes or a `RandomAccessFile` and never touch the file system
themselves, so callers own size limits, timeouts, and process placement.

## From a machine to an app id

1. **Read** the item: `.lnk` → `ShellLinkInfo` (target, arguments,
   AUMID); `.url` → URL; a program path as is.
2. **Unwrap launchers** (`evidence.ts`): Squirrel
   `Update.exe --processStart X.exe` names `X.exe` first;
   `explorer.exe shell:AppsFolder\<AUMID>` carries that AUMID and no File
   Explorer identity; a Chromium web-app shortcut (`--app-id=`) carries only
   its own AUMID, never its browser's executable. `file:` URLs become program
   evidence; other URLs stay `url`.
3. **Path forms**: each program path is offered expanded and with its longest
   known folder collapsed to a placeholder (`%ProgramFiles%`, `%LOCALAPPDATA%`,
   …), so records and packs key portable paths.
4. **Resolve**: `aumid` (exact) → `msix` (package family of a packaged AUMID)
   → `path` → `exe`, strongest first, reporting `strong` / `medium` / `weak`.

The `.lnk` reader is a bounds-checked [MS-SHLLINK] byte parser (LinkInfo,
string data, ID-list long names, property-store AUMID), not `IShellLinkW`
through COM: COM would be a blocking call per item, a native rebuild, and
yields no AUMID. The byte reader resolves Chinese and Japanese targets
correctly by preferring Unicode sources over ANSI LinkInfo paths (verified
against 96 real desktop shortcuts).

The PE reader touches only headers, the resource directory, and the version
block: 12 small reads (largest < 1 KB), 0.5–3 ms per program on real files
(notepad, explorer, Chrome, Weixin, Electron; 2026-11-27). It is for
diagnostics and candidate generation, not per-item hot paths.

## Dataset rules

`src/data/records.json` is data only (CC0); every record has a `source` and a
`reviewed` date, and nothing enters unverified. `node tools/app-identity.ts
check` (and the package test) enforces the invariants:

- One record per product; ids follow the README (winget id verbatim when it
  names the product, never installer/arch/language/region/platform-edition
  ids such as `…Desktop`, `….Mainland`, `….x64`). `variantOf` only for a
  channel or edition the user sees as a distinct program.
- `windows.exe`: lowercase file names, unique across the dataset, never in
  `GENERIC_EXECUTABLES` (shared updaters, generic names, runtime hosts, web-app
  proxies).
- `windows.msix` holds package family names; a packaged AUMID never goes in
  `windows.aumid`. `windows.aumid` holds only stable Win32 AUMIDs: no version
  (`Zotero.Zotero.6.0.36`, `Mathworks.MATLAB.MATLAB.R2025b`), no install hash
  (`Blend.f01f3b9e`, Firefox's `1B531FC1C5ABAC3F;…`), no path, never a
  framework default (`GENERIC_AUMIDS`: `com.electron.app`).
- Android, iOS, and macOS ids are the product's own — never a lookalike that
  shares a category, a client of a related service, or a third-party port.
- `xref.winget` lists only ids present in the winget source index.

## Maintenance tools

`node tools/app-identity.ts` (`pnpm tool`) writes review lists to `tmp/`;
only `accept` writes the dataset.

| Command | Does |
| --- | --- |
| `check [--appfilter <file>...]` | validates the dataset; with appfilters, lists records whose Android ids no pack covers |
| `candidates --scoop <bucket>... --appfilter <file>... --out tmp/…` | pairs Scoop shortcut names with appfilter `name` attributes (Lawnicons, Arcticons) |
| `winget --index <index.db> --out tmp/…` | checks `xref.winget` against the winget source index and lists unlisted matches by package family, command, or name |
| `scan [--dir <folder>...] --out tmp/…` | resolves everything on this machine's desktops and Start Menu, with version strings of unresolved programs |
| `enrich fill --out tmp/…` | DeepSeek-assisted App Store ids and Mac bundle ids for existing records |
| `enrich new --scan <scan.json> [--index <index.db>] --out tmp/…` | DeepSeek-assisted records for programs a scan could not resolve |
| `accept <proposals.json>...` | merges proposals that passed every gate with high confidence, then validates |

The winget index is `Public/index.db` inside
`https://cdn.winget.microsoft.com/cache/source.msix` (MIT data, ~22 MB,
SQLite schema v1 read through `node:sqlite`).

## Enrichment

`tools/enrich.ts` uses DeepSeek (`DEEPSEEK_API_KEY`) to decide, never to
supply. For each record or scanned program it gathers candidates from
authoritative sources — Apple's iTunes Search API (US store, then the Chinese
store when no candidate shares the name), Google Play detail URLs in DeepSeek
web-search hits (Play itself is not fetched), the winget index, and the
observed executable — and asks the model which candidates are the same
product by the same vendor. Each proposal records its failed gates:

- every Android package, App Store id, Mac app, and winget id must be one of
  the candidates (an invented identifier fails);
- a new record's id must be an app id, and its executable must not belong to
  a record already;
- `accept` takes only proposals without failed gates and with `high`
  confidence, merges them (new records get `source: "deepseek"`, filled
  records keep their source; both get today's `reviewed`), and writes
  nothing if the merged dataset does not validate.

Review the proposal files before accepting: the gates prove every identifier
exists, not that the model matched the right product.

The macOS field holds Mac App Store bundle ids only: products distributed
outside the store (Chrome, Firefox) get no `macos` value from enrichment.

History of the data:

- 2026-11-25 (as the icon-pack identity table): 165 candidates from Scoop
  main+extras × Lawnicons, 93 accepted, plus 7 corrected legacy Sapphire pairs
  and 5 exe additions — 210 entries. Rejected kinds of match: same-name
  different products (Insomnia, Reaper, Rider, Beaker), clients of a related
  service (GitHub Desktop → GitHub, Git → Git+), third-party mobile ports,
  generic exe names (`auth.exe`, `session.exe`).
- 2026-11-27: migrated to `Publisher.Product` ids against the winget index
  (163 of 210 had a winget candidate; every listed `xref.winget` id is present);
  packaged AUMIDs became `windows.msix` families; 15 stable Win32 AUMIDs
  observed by `scan` were added (`Chrome`, `MSEdge`,
  `Microsoft.Office.WINWORD.EXE.15`, …).

The winget review also shows why `exe` is the weak rule: other packages ship
the same executable names as dataset records — `claude.exe` (Claude Code CLI),
`kimi.exe` (Kimi CLI), `chrome.exe` (Dichromate), `arc.exe`, `calc.exe`,
`cemu.exe` (CE-Programming CEmu). Prefer AUMID, package family, or path
evidence when adding a record whose executable name is short or common.

## Real-machine coverage

`node tools/app-identity.ts scan` on a development machine (2026-11-27; 499 items
across both desktops and both Start Menu trees):

| Items | Count | Resolved |
| --- | --- | --- |
| Desktop program shortcuts | 106 | 27 (25%) |
| Start Menu program shortcuts | 245 | 40 (16%) |
| AUMID-only shortcuts (File Explorer, Control Panel, Run, Bandizip) | 4 | 1 |
| Documents, uninstallers, helpers, no target | 102 | — |
| `steam://` / Epic URIs | 27 | — (no record kind yet) |
| Web links | 15 | — |

Of the 68 resolutions, 25 are strong (AUMID) and 43 weak (exe). 93 program
shortcuts carry a Win32 AUMID, which distinguishes apps sharing a host
executable (three Anaconda apps all target `pythonw.exe`). Unresolved programs
are mostly desktop-only software with no record yet (Microsoft developer
tools, NVIDIA, Git, Qt, EA, WeGame, PotPlayer), the input for the next data
round.

## Not done yet

- Authenticode signer subjects as evidence (needs a certificate parser and
  signer data).
- MSI advertised shortcuts (Darwin descriptor, block `0xA0000006`) and ARP
  uninstall keys: ProductCode → product needs registry reads in a utility
  process and UpgradeCode data.
- Game-platform URIs (`steam://rungameid/<id>`) as evidence for a record kind.
- Non-ASCII `file:` URLs in `.url` files: the reader decodes UTF-16 (BOM) or
  UTF-8, while Windows writes ANSI and puts non-ANSI URLs, UTF-7 encoded, into
  an `[InternetShortcut.W]` section that is not read yet.
- `resolve` returns one record per item, by the strongest rule: a consumer
  that needs a field (say Android ids) the winning record lacks does not see a
  weaker rule's record that has it.

## Validation

```powershell
pnpm typecheck
pnpm test
pnpm lint
node tools/app-identity.ts check
```
