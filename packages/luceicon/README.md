# LuceIcon

LuceIcon looks up SVG and PNG artwork by a single [LuceApp](https://github.com/lucefold/luceapp) `Provider.Name` ID. The host supplies the ID, loads the image and decides what to display on a miss.

## Make a pack

Run `pnpm --filter @lucefold/luceicon dev --open` from the repository root after installing dependencies. Pick [Aurora](example/manifest.json) to try its 12 SVGs. Search for `Microsoft.Clock`, `.pdf` or `report.pdf`. Try `Drive.System` to see the fallback to `Drive.Default`. Select an icon to check it at 16, 24, 32, 48 and 64 pixels against a light or dark background.

1. Create a folder named after your pack. Save each image directly under `icons/` as `<Provider.Name>.svg` or `<Provider.Name>.png`. Use a [product ID](https://github.com/lucefold/luceapp/blob/main/src/data/ids.json) or a built-in LuceApp ID. Keep artwork square with a transparent margin around the subject.

   ```text
   My Icons/
     icons/Microsoft.Clock.svg
     icons/Folder.Default.svg
     icons/Folder.Downloads.svg
     icons/File.PDF.png
   ```

2. Choose **Open folder** and select the whole pack folder. The preview reads files locally and builds a manifest from the folder name and filenames.
3. Choose **Export manifest** and save `manifest.json` at the root of the pack. Add any optional appearance settings, then open the folder again. The light and dark buttons switch artwork and tint across the grid, selected icon and size previews. When the pack defines `unmatched`, the preview applies its layers to a sample clock.

When the folder contains `manifest.json`, the preview follows its mappings. To rebuild the list from filenames, move the old manifest out of the folder before opening it again.

## Distribute a pack

A `.luceicon` file is a ZIP with `manifest.json` at its root. Keep artwork at the exact relative SVG or PNG paths in the manifest. Include any credits as `LICENSE.txt`, `NOTICE.txt` or `AUTHORS.txt` at the root. Zip the contents of the folder without a wrapping directory. To preview a received archive, extract it and choose **Open folder**.

With `luceapp` and `@lucefold/luceicon` installed, use the `luceicon-pack` command in a package script or run it through your package manager. From this repository use the second command instead. Both take an existing folder containing the manifest and a new output path.

```sh
pnpm exec luceicon-pack "My Icons" "My Icons.luceicon"
pnpm --filter @lucefold/luceicon pack:icons example Aurora.luceicon
```

The Aurora example includes Lucefold's [MIT license](example/LICENSE.txt) at the archive root. Keep that notice with copies of the artwork.

The command checks IDs against the LuceApp registry and validates paths. It collects each referenced image once, includes the three optional text files when present and leaves out unrelated files. Use regular files with exact casing and a fresh destination. The command creates a ZIP32 archive in memory using Node.js 22.18 or later. It checks file references and extensions. Check the actual images in the preview before distribution.

## Static format v2

```json
{
  "format": "luceicon/2",
  "name": "My Icons",
  "icons": {
    "Microsoft.Clock": "icons/Microsoft.Clock.svg",
    "Folder.Default": "icons/Folder.Default.svg",
    "Folder.Downloads": "icons/Folder.Downloads.svg",
    "File.PDF": "icons/File.PDF.png"
  }
}
```

The [JSON Schema](manifest.schema.json) requires a non-empty name and at least one mapping. Each key must pass `isAppId`. IDs compare case-insensitively. Duplicate IDs, including aliases recognized by the supplied catalog, cause an error.

An explicit manifest can map several IDs to the same file and use custom paths such as `art/Documents/PDF.png`. Paths are relative to the manifest, use `/` and preserve case. Each segment starts with a letter, number, `_` or `-` and may also contain spaces, combining marks and dots. The image must end in `.svg` or `.png`.

### Optional appearance settings

Existing v2 packs need no migration. Keep every `icons` value a string so older hosts can still show the base artwork. Top-level metadata such as `author` is preserved. Add these settings to a manifest as needed.

```json
{
  "format": "luceicon/2",
  "name": "Ink",
  "tint": "foreground",
  "icons": {
    "Microsoft.Clock": "icons/clock.svg",
    "File.Default": "icons/file.png"
  },
  "variants": {
    "Microsoft.Clock": { "light": "day.svg", "dark": "night.png", "tint": "none" },
    "File.Default": { "tint": "accent" }
  },
  "unmatched": { "back": "base.png", "mask": "shape.png", "upon": "gloss.png", "scale": 0.8 }
}
```

- `variants` IDs must match an `icons` ID directly. `createIconPack` checks this across case differences and catalog aliases, rejects duplicate variants and writes the original `icons` spelling to `pack.manifest`. A fallback to a parent or provider default does not establish membership. Either mode can be omitted. A missing mode uses the base path.
- `tint` selects the color applied through the image's alpha channel. `accent` and `foreground` use the host's colors. A six-digit `#rrggbb` sets a fixed color. `none` keeps the original colors. Per-ID tint takes precedence over pack tint, including on the base image. The default is `none`. Use transparent cutouts for details that should survive tinting. An opaque background becomes a solid silhouette.
- `unmatched` describes how to present the host's own icon after a miss. Center the host image scaled by `scale` (greater than 0 and at most 1, default 1). Apply the full-size `mask` to this image using Android icon pack conventions (`destination-out`). Mask alpha 0 keeps the original pixel, 255 erases it, and intermediate values multiply its opacity by `(255 - alpha) / 255`. Composite the result over `back`, then draw `upon` on top. Both layers stay outside the mask. All layers are optional PNGs. Leave the original colors intact. A match through a provider default still counts as a match.

## Use a pack

Install both packages with `npm install luceapp @lucefold/luceicon`.

```ts
import { createAppCatalog, fileIdOfExtension, fileIdOfName } from "luceapp";
import { APP_IDS } from "luceapp/data/ids";
import { WINDOWS_EXE } from "luceapp/data/windows-exe";
import { createIconPack } from "@lucefold/luceicon";
import example from "@lucefold/luceicon/example/manifest.json" with { type: "json" };

const catalog = createAppCatalog({ ids: APP_IDS, sources: { "windows-exe": WINDOWS_EXE } });
const pack = createIconPack(example, catalog);
const app = catalog.resolve({ exeNames: ["Weixin.exe"] });
pack.resolve(app?.id);
// → { key: "Tencent.WeChat", path: "icons/Tencent.WeChat.svg" }
pack.resolve("Drive.System");
// → { key: "Drive.Default", path: "icons/Drive.Default.svg" }
pack.resolve(fileIdOfExtension(".pdf"));
// → { key: "File.PDF", path: "icons/File.PDF.svg" }
pack.resolve(fileIdOfName("setup.exe"));
// → { key: "Shell.Program", path: "icons/Shell.Program.svg" }
```

`pack.resolveAppearance(id, mode)` uses the same lookup as `pack.resolve(id)`. Pass `"light"` or `"dark"` for `mode`. It returns `{ key, path, tint }` for the matched ID or `null` on a miss. For example, the Ink pack above returns `{ key: "Microsoft.Clock", path: "night.png", tint: "none" }` in dark mode. `pack.resolve("Microsoft.Clock")` still returns `{ key: "Microsoft.Clock", path: "icons/clock.svg" }`. Read `pack.manifest.unmatched` on a miss. `pack.files` lists every distinct referenced artwork path, including both modes and unmatched layers.

`createIconPack(manifest, catalog?)` builds the index once. `iconPackFromFiles(name, relativePaths, catalog?)` builds the same pack using the filename convention above. It accepts `/` and `\` in input paths and ignores unrelated files. Serialize `pack.manifest` to save the index.

`pack.resolve(id)` checks the indexed ID first. On a miss it consults `catalog.lineage(id)` in order. A product variant can use its product's icon. Built-in IDs such as `File.PDF`, `Folder.Downloads`, `Drive.System` and `Shell.RecycleBin` can use `File.Default`, `Folder.Default`, `Drive.Default` and `Shell.Default`, respectively. Unknown IDs match only their own key. Omit the catalog to use the built-in IDs without loading product data. Supply a catalog for product aliases and variants.

Convert an extension with `fileIdOfExtension` or a filename with `fileIdOfName` before calling `resolve`. LuceApp maps unknown extensions to `File.Default` and `.exe` to `Shell.Program`. The preview gives existing IDs precedence over filenames, so `File.PDF` selects that ID directly.

A match contains the original manifest key and relative path. A miss, `null` or `undefined` returns `null`. In a browser, use `new URL(match.path, manifestURL).href` as the image source.

## Migrate from luceicon/1

1. Set `format` to `luceicon/2`. Keep product IDs and replace each type or extension key with the corresponding LuceApp ID. For file categories, map each file format you support to the shared image or use `File.Default` for a general fallback.

   | Old key | New ID |
   | --- | --- |
   | `folder`, `folder/downloads` | `Folder.Default`, `Folder.Downloads` |
   | `file`, `.pdf` | `File.Default`, `File.PDF` |
   | `drive`, `drive/system` | `Drive.Default`, `Drive.System` |
   | `place`, `place/recycle-bin` | `Shell.Default`, `Shell.RecycleBin` |
   | `program`, `web` | `Shell.Program`, `Shell.Web` |

2. For automatic naming, move `types/folder/downloads.svg` to `icons/Folder.Downloads.svg` and `extensions/pdf.png` to `icons/File.PDF.png`. Explicit manifests can keep existing relative paths. Resolve duplicate mappings to the same ID before loading the pack.
3. Replace `pack.resolve({ id })` with `pack.resolve(id)`. For extension lookups, replace `pack.resolve({ extension })` with `pack.resolve(fileIdOfExtension(extension))`. For a known folder, pass its ID directly, for example `pack.resolve("Folder.Downloads")`.

## Windows 11 examples

On Windows 11 with PowerShell 7.2 or later, the preview prepares the local examples when it starts. The default **Windows 11** pack in `packages/luceicon/windows-11/` covers common desktop items and installed apps. The generator includes Notepad, Paint, Snipping Tool and Sticky Notes when the installed package supplies a 256 px logo. Choose **Windows 11 · Providers** in `packages/luceicon/windows-11-providers/` for every built-in ID. Each format has its own key even when several keys share an image. For example, `.jpg` and `.jpeg` resolve to `File.JPEG`, which can have different artwork from `File.PNG`.

Run `pnpm --filter @lucefold/luceicon icons:win11` to refresh both packs after system updates. Keep custom artwork in a separate folder. The [resource list](tools/windows-11-icons.json) records system files, resource IDs and shared images. The PDF example uses the local Microsoft Edge PDF icon when available, otherwise the Windows document image.

Native artwork belongs to Microsoft and is subject to its own terms. Generated images and manifests stay out of Git and both npm packages. Local preview builds include the examples present at build time.
