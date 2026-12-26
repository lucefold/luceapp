import { createAppCatalog, fileIdOfExtension, fileIdOfName, isAppId } from "luceapp";
import { APP_IDS } from "luceapp/data/ids";
import { createIconPack, iconPackFromFiles, type IconAppearance, type IconPack, type UnmatchedIcon } from "@lucefold/luceicon";
import sample from "../example/icons/Microsoft.Clock.svg?url";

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
const artwork = document.querySelector("#artwork")!;
const unmatched = document.querySelector<HTMLDivElement>("#unmatched")!;
const sizes = document.querySelector("#sizes")!;
const light = document.querySelector<HTMLButtonElement>("#light")!;
const dark = document.querySelector<HTMLButtonElement>("#dark")!;

function label(key: string): string {
  return catalog.get(key)?.name ?? key;
}

function image(url: string, size: number): HTMLImageElement {
  const element = new Image(size, size);
  element.alt = "";
  element.src = url;
  element.className = "icon";
  return element;
}

function icon({ path, tint }: IconAppearance, size: number): HTMLElement {
  const url = currentUrls.get(path)!;
  if (tint === "none") return image(url, size);
  const element = document.createElement("span");
  element.className = "icon";
  element.style.width = element.style.height = `${size}px`;
  element.style.mask = `url("${url}") center / contain no-repeat`;
  element.style.backgroundColor = tint === "accent" ? "var(--accent)" : tint === "foreground" ? "var(--ink)" : tint;
  return element;
}

function showUnmatched(style?: UnmatchedIcon): void {
  unmatched.replaceChildren();
  unmatched.hidden = !style;
  if (!style) return;
  const layers = document.createElement("div");
  layers.className = "layers";
  if (style.back) layers.append(image(currentUrls.get(style.back)!, 64));
  const subject = document.createElement("div");
  if (style.mask) {
    subject.style.mask = `linear-gradient(black, black), url("${currentUrls.get(style.mask)!}") center / contain no-repeat`;
    subject.style.maskComposite = "subtract";
  }
  const clock = image(sample, 64);
  clock.style.scale = String(style.scale ?? 1);
  subject.append(clock);
  layers.append(subject);
  if (style.upon) layers.append(image(currentUrls.get(style.upon)!, 64));
  unmatched.append(layers, "Unmatched icon sample");
}

function select(match: IconAppearance, button: HTMLButtonElement): void {
  grid.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
  button.setAttribute("aria-pressed", "true");
  artwork.replaceChildren(icon(match, 160));
  document.querySelector("#label")!.textContent = label(match.key);
  document.querySelector("#key")!.textContent = match.key;
  document.querySelector("#path")!.textContent = match.tint === "none" ? match.path : `${match.path} · ${match.tint}`;
  sizes.replaceChildren();
  for (const size of [16, 24, 32, 48, 64]) {
    const figure = document.createElement("figure");
    figure.append(icon(match, size), `${size}`);
    sizes.append(figure);
  }
}

function render(pack: IconPack, selected?: string): void {
  const mode = document.body.classList.contains("dark") ? "dark" : "light";
  const query = search.value.trim();
  const needle = query.toLowerCase();
  let matches = Object.keys(pack.manifest.icons).filter((key) => `${label(key)} ${key}`.toLowerCase().includes(needle));
  let exact = isAppId(query) ? pack.resolve(query) : null;
  if (/^\.[^.\s]+$/.test(query)) exact = pack.resolve(fileIdOfExtension(query));
  else if (!exact && !matches.length && /\.[^.\s]+$/.test(query) && !catalog.get(query)) exact = pack.resolve(fileIdOfName(query));
  if (exact) matches = [exact.key];
  grid.replaceChildren();
  status.textContent = exact && exact.key.toLowerCase() !== needle ? `${query} uses ${exact.key}` : "";
  for (const key of matches) {
    const match = pack.resolveAppearance(key, mode)!;
    const button = document.createElement("button");
    button.setAttribute("aria-pressed", "false");
    button.title = key;
    const caption = document.createElement("span");
    caption.textContent = label(key);
    button.append(icon(match, 64), caption);
    button.onclick = () => select(match, button);
    grid.append(button);
    if (key === (selected ?? matches[0])) select(match, button);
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
  search.oninput = () => render(pack);
  for (const choice of [light, dark]) {
    choice.onclick = () => {
      document.body.classList.toggle("dark", choice === dark);
      for (const item of [light, dark]) item.setAttribute("aria-pressed", String(item === choice));
      render(pack, grid.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.title);
    };
  }
  showUnmatched(manifest.unmatched);
  render(pack);
}

async function openFolder(selection: File[]): Promise<void> {
  const first = selection[0];
  if (!first) return;
  const name = first.webkitRelativePath.split("/")[0]!;
  const byPath = new Map(selection.map((file) => [file.webkitRelativePath.slice(name.length + 1), file]));
  const json = byPath.get("manifest.json");
  const pack = json ? createIconPack(JSON.parse(await json.text()), catalog) : iconPackFromFiles(name, byPath.keys(), catalog);
  for (const path of pack.files) if (!byPath.has(path)) throw new Error(`Missing artwork: ${path}`);
  show(pack, new Map(pack.files.map((path) => [path, URL.createObjectURL(byPath.get(path)!)])));
}

document.querySelector("#open")!.addEventListener("click", () => files.click());
files.onchange = () => {
  const selection = Array.from(files.files ?? []);
  files.value = "";
  void openFolder(selection).catch((cause: unknown) => {
    error.textContent = cause instanceof Error ? cause.message : String(cause);
  });
};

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
  for (const file of pack.files) {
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
