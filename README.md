# app-identity

One stable id per software product, and the evidence to recognize it on a
real machine.

`Google.Chrome` is Chrome whether a machine shows it as `chrome.exe`, a
shortcut with AppUserModelID `Chrome`, `%ProgramFiles%\Google\Chrome\…`, or
the Android app `com.android.chrome`. This package gives every product such an
id (`Publisher.Product`), ships a reviewed dataset that maps each platform's
identifiers to it, resolves what a Windows machine shows to the product with a
reported strength, and reads the evidence from shortcuts and programs without
COM or any blocking call.

- No runtime dependencies; runs in Node, Electron, and browsers.
- Code: MIT. Dataset (`src/data/records.json`): CC0.

## Ids

`Publisher.Product`, optionally a third or fourth segment (`Google.Chrome.Canary`);
ASCII letters, digits, and `-` per segment, at most 128 characters, compared
case-insensitively.

- Publisher is the brand owner, not the distributor (`Tencent.WeChat`).
- A winget id is reused verbatim when it names the product itself
  (`Google.Chrome`, `Valve.Steam`); installer, architecture, language, region,
  and platform-edition ids are not (`Alibaba.DingTalk.Mainland` →
  `Alibaba.DingTalk`, `Telegram.TelegramDesktop` → `Telegram.Telegram`).
- Versions never appear in an id. A published id is never reused; a renamed
  product keeps its former id in `aliases`.
- Granularity is the product. A channel or edition gets its own record only
  when users see it as a distinct program, and names its product in
  `variantOf`; consumers fall back from a variant to its product.

Why not winget ids, purl, CPE, SWID, AppStream ids, or Wikidata as the id:
winget ids name installers (versioned, channel, regional, opaque msstore ids,
several per product); purl is a package-manager coordinate; CPE is a
vulnerability vocabulary with poor consumer coverage; SWID tags are almost
never installed; AppStream ids are Linux-only and need a vendor domain;
Wikidata is a cross-reference hub, not a matching scheme. They are recorded as
cross-references where useful.

## Records

```json
{
  "id": "Tencent.WeChat",
  "name": "WeChat",
  "windows": { "exe": ["wechat.exe", "weixin.exe"], "aumid": [], "msix": [], "paths": [] },
  "android": ["com.tencent.mm"],
  "ios": ["414478124"],
  "macos": ["com.tencent.xinWeChat"],
  "xref": { "winget": ["Tencent.WeChat", "Tencent.WeChat.Universal"] },
  "source": "curated",
  "reviewed": "2026-11-24"
}
```

| Field | Holds |
| --- | --- |
| `windows.exe` | lowercase executable file names, unique across the dataset, never a generic launcher or host (`update.exe`, `electron.exe`, …) |
| `windows.aumid` | stable Win32 AppUserModelIDs (`Chrome`, `Microsoft.Office.WINWORD.EXE.15`) |
| `windows.msix` | package family names of packaged apps (every app of the package matches) |
| `windows.paths` | portable program paths (`%ProgramFiles%\Vendor\App\launcher.exe`) for ambiguous executable names |
| `android`, `ios`, `macos` | Android package names, App Store numeric ids, Mac bundle ids — the product's own, primary first |
| `variantOf`, `aliases` | the product of a channel record; former ids |
| `xref` | `winget` ids that install the product, `wikidata` item |
| `source`, `reviewed` | provenance slug and review date |

The rules are enforced by `validateAppRecords`; see `docs/maintenance.md`.

## Usage

```ts
import { appCatalog } from "@sapphire/app-identity";

appCatalog.resolve({ exeNames: ["Weixin.exe"] });
// → { id: "Tencent.WeChat", rule: "exe", strength: "weak", key: "weixin.exe", record }
appCatalog.resolve({ aumids: ["SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"] });
// → { id: "Spotify.Spotify", rule: "msix", strength: "strong", … }

appCatalog.byPlatformId("android", "com.tencent.mm"); // → [WeChat record]
appCatalog.platformIds("Microsoft.Edge", "android");   // → ["com.microsoft.emmx", …]
appCatalog.lineage("Google.Chrome.Canary");            // → [Canary, Chrome] when Canary is a variant
```

Resolution runs `aumid` (exact) → `msix` (package family of a packaged AUMID)
→ `path` → `exe`, strongest first, and reports `strong` / `medium` / `weak`.
`createAppCatalog(records)` builds the same over your own records.

### Windows evidence

```ts
import { readItemEvidence } from "@sapphire/app-identity/windows";

const evidence = await readItemEvidence(path, (file) => fs.readFile(file), process.env);
const identity = evidence && appCatalog.resolve(evidence);
```

`@sapphire/app-identity/windows` reads `.lnk` files ([MS-SHLLINK] byte parser:
target, arguments, AUMID), `.url` internet shortcuts, and PE version resources
(`readPeVersionInfo` over a random-access source: CompanyName, ProductName,
OriginalFilename, …), and unwraps launchers: Squirrel `Update.exe
--processStart X.exe`, `explorer.exe shell:AppsFolder\<AUMID>`, and
Chromium-family web-app shortcuts (`--app-id=`), which never resolve to their
browser. Readers take bytes; callers own file access, limits, and timeouts.

`@sapphire/app-identity/testing` builds synthetic `.lnk` bytes for tests.

## Maintaining the data

```powershell
pnpm install
pnpm test                      # package tests + tool tests, includes dataset validation
node tools/app-identity.ts check
node tools/app-identity.ts scan --out tmp/scan.json
node tools/app-identity.ts enrich fill --out tmp/fill.json        # needs DEEPSEEK_API_KEY
node tools/app-identity.ts enrich new --scan tmp/scan.json --index <winget index.db> --out tmp/new.json
node tools/app-identity.ts accept tmp/fill.json tmp/new.json
```

Every tool, the review workflow, the provenance values, and the measured
coverage are in `docs/maintenance.md`. Contributions add or correct records
under the same rules: the product's own identifiers only, specific executable
names only, nothing unverified.
