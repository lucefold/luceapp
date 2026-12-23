import { createAppCatalog, fileIdOfExtension, fileIdOfName, isAppId } from "luceapp";
import { APP_IDS } from "luceapp/data/ids";
import { createIconPack, iconPackFromFiles, type IconMatch, type IconPack } from "@lucefold/luceicon";

const catalog = createAppCatalog({ ids: APP_IDS, sources: {} });
const manifests = import.meta.glob("../{example,windows-11,windows-11-providers}/manifest.json", { eager: true, import: "default" });
const assets = import.meta.glob<string>("../{example,windows-11,windows-11-providers}/**/*.{svg,png}", { eager: true, query: "?url", import: "default" });
const examples = document.querySelector<HTMLSelectElement>("#examples")!;
const grid = document.querySelector("#grid")!;
const search = document.querySelector<HTMLInputElement>("#search")!;
const files = document.querySelector<HTMLInputElement>("#files")!;
const download = document.querySelector<HTMLAnchorElement>("#export")!;
const error = document.querySelector("#error")!;
const status = document.querySelector("#status")!;
const artwork = document.querySelector<HTMLImageElement>("#artwork")!;
const sizes = document.querySelector("#sizes")!;
const light = document.querySelector("#light")!;
const dark = document.querySelector("#dark")!;

function label(key: string): string {
  return catalog.get(key)?.name ?? key;
}

function select(match: IconMatch, url: string, button: HTMLButtonElement): void {
  grid.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
  button.setAttribute("aria-pressed", "true");
  artwork.src = url;
  document.querySelector("#label")!.textContent = label(match.key);
  document.querySelector("#key")!.textContent = match.key;
  document.querySelector("#path")!.textContent = match.path;
  sizes.replaceChildren();
  for (const size of [16, 24, 32, 48, 64]) {
    const figure = document.createElement("figure");
    const image = new Image(size, size);
    image.alt = "";
    image.src = url;
    figure.append(image, `${size}`);
    sizes.append(figure);
  }
}

function render(pack: IconPack, urls: Map<string, string>): void {
  const query = search.value.trim();
  const needle = query.toLowerCase();
  let matches = Object.entries(pack.manifest.icons).filter(([key]) => `${label(key)} ${key}`.toLowerCase().includes(needle));
  let exact = isAppId(query) ? pack.resolve(query) : null;
  if (/^\.[^.\s]+$/.test(query)) exact = pack.resolve(fileIdOfExtension(query));
  else if (!exact && !matches.length && /\.[^.\s]+$/.test(query) && !catalog.get(query)) exact = pack.resolve(fileIdOfName(query));
  if (exact) matches = [[exact.key, exact.path]];
  grid.replaceChildren();
  status.textContent = exact && exact.key.toLowerCase() !== needle ? `${query} uses ${exact.key}` : "";
  for (const [key, path] of matches) {
    const name = label(key);
    const url = urls.get(path)!;
    const button = document.createElement("button");
    button.setAttribute("aria-pressed", "false");
    button.title = key;
    const image = new Image(64, 64);
    image.alt = "";
    image.src = url;
    const caption = document.createElement("span");
    caption.textContent = name;
    button.append(image, caption);
    button.onclick = () => select({ key, path }, url, button);
    grid.append(button);
    if (grid.childElementCount === 1) select({ key, path }, url, button);
  }
  document.querySelector("aside")!.hidden = grid.childElementCount === 0;
  if (!grid.childElementCount) status.textContent = "No matching icons. Try a name, ID, extension or filename.";
}

let currentUrls = new Map<string, string>();
function show(pack: IconPack, urls: Map<string, string>, example = ""): void {
  for (const url of currentUrls.values()) if (url.startsWith("blob:")) URL.revokeObjectURL(url);
  URL.revokeObjectURL(download.href);
  currentUrls = urls;
  const { manifest } = pack;
  const count = Object.keys(manifest.icons).length;
  document.querySelector("#name")!.textContent = manifest.name;
  document.querySelector("#count")!.textContent = `${count} icon${count === 1 ? "" : "s"}`;
  download.href = URL.createObjectURL(new Blob([JSON.stringify(manifest, null, 2) + "\n"], { type: "application/json" }));
  examples.value = example;
  error.textContent = "";
  search.value = "";
  search.oninput = () => render(pack, urls);
  render(pack, urls);
}

async function openFolder(selection: File[]): Promise<void> {
  const first = selection[0];
  if (!first) return;
  const name = first.webkitRelativePath.split("/")[0]!;
  const byPath = new Map(selection.map((file) => [file.webkitRelativePath.slice(name.length + 1), file]));
  const json = byPath.get("manifest.json");
  const pack = json ? createIconPack(JSON.parse(await json.text()), catalog) : iconPackFromFiles(name, byPath.keys(), catalog);
  const paths = new Set(Object.values(pack.manifest.icons));
  for (const path of paths) if (!byPath.has(path)) throw new Error(`Missing artwork: ${path}`);
  show(pack, new Map([...paths].map((path) => [path, URL.createObjectURL(byPath.get(path)!)])));
}

document.querySelector("#open")!.addEventListener("click", () => files.click());
files.onchange = () => {
  const selection = Array.from(files.files ?? []);
  files.value = "";
  void openFolder(selection).catch((cause: unknown) => {
    error.textContent = cause instanceof Error ? cause.message : String(cause);
  });
};
for (const choice of [light, dark]) {
  choice.addEventListener("click", () => {
    document.body.classList.toggle("dark", choice === dark);
    for (const item of [light, dark]) item.setAttribute("aria-pressed", String(item === choice));
  });
}

const packs = new Map<string, IconPack>();
const failures: string[] = [];
for (const [path, manifest] of Object.entries(manifests)) {
  try {
    const pack = createIconPack(manifest, catalog);
    packs.set(path, pack);
    examples.add(new Option(pack.manifest.name, path));
  } catch (cause) {
    failures.push(`${path}: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

function loadExample(): void {
  const path = examples.value;
  const pack = packs.get(path)!;
  const base = path.slice(0, path.lastIndexOf("/") + 1);
  const urls = new Map<string, string>();
  for (const file of Object.values(pack.manifest.icons)) {
    const url = assets[base + file];
    if (!url) throw new Error(`Missing artwork: ${base}${file}`);
    urls.set(file, url);
  }
  show(pack, urls, path);
}

examples.onchange = loadExample;
const preferred = ["../windows-11/manifest.json", "../windows-11-providers/manifest.json", "../example/manifest.json"].find((path) => packs.has(path));
if (preferred) {
  examples.value = preferred;
  loadExample();
}
if (failures.length) error.textContent = failures.join(" ");
