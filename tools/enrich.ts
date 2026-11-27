/**
 * DeepSeek-assisted enrichment of the dataset.
 *
 * The model only ever CHOOSES among identifiers an authoritative source
 * returned — executables a scan observed or Scoop manifests list, the winget
 * source index (winget ids), Google Play URLs found by DeepSeek web search
 * (Android packages), and Apple's iTunes Search API (App Store ids, bundle
 * ids) — and every proposal passes explicit gates before `accept` merges it
 * into the registry and the sources. A proposal whose gates fail, or whose
 * confidence is not high, stays in the review file.
 *
 *   new:   proposes identities for programs no `windows-exe` entry covers —
 *          seen by `scan` or listed by Scoop manifests (Windows evidence
 *          first; App Store candidates only on request).
 *   msix:  adds package family names the winget index lists (no model).
 *   fill:  adds App Store ids and Mac App Store bundle ids to identities.
 */
import {
  appIdKey,
  exeNameKey,
  GENERIC_EXECUTABLES,
  identifierKey,
  isAppId,
  mappedValue,
  PACKAGE_FAMILY_NAME_PATTERN,
  compilePathPattern,
  portablePathPattern,
  type AppCatalog,
  type AppIdentity,
  type AppIdentityDataset,
  type MappingSource,
  type SourceEntries,
  type SourceKind,
  type WindowsExeEntry
} from "../src/index.ts";
import type { AppleApp, AppleClient, DeepSeekClient, SearchHit } from "./services.ts";

export type Confidence = "high" | "medium" | "low";

/** What a proposal adds: an identity (new) and entries in the sources. */
export interface ProposedFields {
  /** Display name of a new identity. */
  name?: string;
  exe?: string[];
  /** PE CompanyName the program showed: the `windows-exe` condition used
   *  when an executable name is generic or already identifies another product. */
  company?: string;
  /** Portable path pattern of the program (`portablePathPattern`): what
   *  recognizes it when its name is generic or another product's. */
  path?: string;
  msix?: string[];
  android?: string[];
  ios?: string[];
  macos?: string[];
  winget?: string[];
}

export interface Proposal {
  kind: "fill" | "new";
  id: string;
  fields: ProposedFields;
  confidence: Confidence;
  reason: string;
  /** Failed gates; empty when every identifier is backed by a source. */
  failed: string[];
  /** Provenance of everything the proposal adds (`scan-deepseek`, …). */
  origin: string;
  /** What the model was shown (for review). */
  evidence: Record<string, unknown>;
}

export interface Progress {
  (done: number, total: number, label: string): void;
}

const CONFIDENCE: ReadonlySet<string> = new Set(["high", "medium", "low"]);

function confidenceOf(value: unknown): Confidence {
  return typeof value === "string" && CONFIDENCE.has(value) ? (value as Confidence) : "low";
}

function stringList(value: unknown): string[] {
  const values: unknown[] = Array.isArray(value) ? value : [value];
  return values.flatMap((item) => (typeof item === "string" ? [item] : typeof item === "number" ? [String(item)] : []));
}

/** Name comparison key: case, accents, punctuation, and spacing removed. */
export function nameKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/** The search term for a name: its first alternative, without parenthesized
 *  notes (`Feishu / Lark` → `Feishu`). */
export function searchTerm(name: string): string {
  return (name.split("/")[0] ?? name).replace(/\([^)]*\)/g, "").trim();
}

function entriesOf<Kind extends SourceKind>(dataset: AppIdentityDataset, kind: Kind, id: string): SourceEntries[Kind][] {
  return ((dataset.sources[kind] ?? []) as SourceEntries[Kind][]).filter((entry) => appIdKey(entry.id) === appIdKey(id));
}

function appleCandidateView(apps: readonly AppleApp[]) {
  return apps.map((app) => ({ trackId: app.trackId, name: app.trackName, seller: app.sellerName || app.artistName, bundleId: app.bundleId }));
}

function nameOverlaps(term: string, apps: readonly AppleApp[]): boolean {
  const key = nameKey(term);
  return key.length > 0 && apps.some((app) => nameKey(app.trackName).includes(key) || key.includes(nameKey(app.trackName)));
}

/** Searches the US store, then the Chinese store when no candidate shares the name. */
async function appleCandidates(apple: AppleClient, term: string, entity: "software" | "macSoftware"): Promise<AppleApp[]> {
  const us = await apple.search(term, entity, "us");
  if (nameOverlaps(term, us)) return us;
  const cn = await apple.search(term, entity, "cn");
  return nameOverlaps(term, cn) ? cn : [...us, ...cn];
}

/** Runs `task` over `items` with at most `concurrency` in flight, keeping order. */
async function mapConcurrent<T, R>(items: readonly T[], concurrency: number, task: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index]!, index);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, worker));
  return results;
}

// ---------------------------------------------------------------------------
// fill: App Store ids for existing identities (secondary)
// ---------------------------------------------------------------------------

export const APPLE_SYSTEM_PROMPT = `You map software products to their official Apple App Store listings.
You get one product — its app id (Publisher.Product), display name, Android package names, Windows executables, and winget ids — and candidate apps from the iPhone/iPad App Store and the Mac App Store.
Pick the candidate that is the SAME product published by the SAME vendor:
- "ios": the official iPhone/iPad app of this product, or null.
- "macos": the official Mac App Store app of this product, or null.
Never pick a third-party client, a lookalike, a wallpaper/theme/guide app, a companion or remote-control app, a different product of the same vendor, or a regional fork, unless it is clearly the product's own official app. When unsure, use null.
Answer only with JSON: {"ios": <trackId number or null>, "macos": <trackId number or null>, "confidence": "high" | "medium" | "low", "reason": "<one short sentence>"}.`;

export function applePrompt(identity: AppIdentity, dataset: AppIdentityDataset, ios: readonly AppleApp[], mac: readonly AppleApp[]): string {
  return JSON.stringify({
    product: {
      id: identity.id,
      name: identity.name,
      android: entriesOf(dataset, "android", identity.id).filter((entry) => entry.relation !== "counterpart").map((entry) => entry.package),
      windowsExecutables: entriesOf(dataset, "windows-exe", identity.id).flatMap((entry) => entry.exe ?? entry.path ?? []),
      winget: entriesOf(dataset, "winget", identity.id).map((entry) => entry.packageId)
    },
    iosCandidates: appleCandidateView(ios),
    macCandidates: appleCandidateView(mac)
  });
}

/** Turns the model's answer into a gated proposal (null when it picked nothing). */
export function appleProposal(
  identity: AppIdentity,
  wanted: { ios: boolean; macos: boolean },
  answer: unknown,
  ios: readonly AppleApp[],
  mac: readonly AppleApp[]
): Proposal | null {
  const reply = (answer ?? {}) as Record<string, unknown>;
  const failed: string[] = [];
  const fields: ProposedFields = {};
  const pick = (value: unknown, candidates: readonly AppleApp[], label: string): AppleApp | null => {
    const trackId = stringList(value)[0];
    if (trackId === undefined || trackId === "") {
      if (value !== null && value !== undefined && value !== "") failed.push(`${label} answer ${JSON.stringify(value)} is not a trackId`);
      return null;
    }
    const chosen = candidates.find((app) => String(app.trackId) === trackId);
    if (!chosen) failed.push(`${label} ${trackId} is not one of the candidates`);
    return chosen ?? null;
  };
  const iosApp = wanted.ios ? pick(reply.ios, ios, "ios") : null;
  const macApp = wanted.macos ? pick(reply.macos, mac, "macos") : null;
  if (iosApp) fields.ios = [String(iosApp.trackId)];
  if (macApp) fields.macos = [macApp.bundleId];
  if (!iosApp && !macApp && failed.length === 0) return null;
  return {
    kind: "fill",
    id: identity.id,
    fields,
    confidence: confidenceOf(reply.confidence),
    reason: typeof reply.reason === "string" ? reply.reason : "",
    failed,
    origin: "itunes-deepseek",
    evidence: {
      ios: iosApp ? { name: iosApp.trackName, seller: iosApp.sellerName, bundleId: iosApp.bundleId } : null,
      macos: macApp ? { name: macApp.trackName, seller: macApp.sellerName, bundleId: macApp.bundleId } : null
    }
  };
}

export async function proposeAppleFill(
  dataset: AppIdentityDataset,
  clients: { deepseek: DeepSeekClient; apple: AppleClient },
  progress: Progress = () => undefined
): Promise<Proposal[]> {
  const todo = dataset.ids
    .map((identity) => ({ identity, wanted: { ios: entriesOf(dataset, "ios", identity.id).length === 0, macos: entriesOf(dataset, "macos", identity.id).length === 0 } }))
    .filter(({ wanted }) => wanted.ios || wanted.macos);
  const proposals: Proposal[] = [];
  for (const [index, { identity, wanted }] of todo.entries()) {
    progress(index, todo.length, identity.id);
    const term = searchTerm(identity.name);
    const ios = wanted.ios ? await appleCandidates(clients.apple, term, "software") : [];
    const mac = wanted.macos ? await appleCandidates(clients.apple, term, "macSoftware") : [];
    if (ios.length === 0 && mac.length === 0) continue;
    const answer = await clients.deepseek.json(APPLE_SYSTEM_PROMPT, applePrompt(identity, dataset, ios, mac));
    const proposal = appleProposal(identity, wanted, answer, ios, mac);
    if (proposal) proposals.push(proposal);
  }
  progress(todo.length, todo.length, "done");
  return proposals;
}

// ---------------------------------------------------------------------------
// new: identities for programs no windows-exe entry covers
// ---------------------------------------------------------------------------

/** Where a program sighting came from; its proposals carry it as origin. */
export type SightingSource = "scan" | "scoop";

/** One program no `windows-exe` entry covers: seen by `scan` on a machine,
 *  or listed by a Scoop manifest's shortcuts. */
export interface ProgramSighting {
  source: SightingSource;
  /** Lowercase executable names; the model picks the product's own. */
  exes: string[];
  /** Shortcut titles (display names) that point at it. */
  titles: string[];
  paths: string[];
  companyName?: string;
  productName?: string;
  /** Package description and homepage (Scoop manifests). */
  description?: string;
  homepage?: string;
}

const HELPER_NAME =
  /(?:^|[\s_.-])(?:unins\d*|uninst(?:all(?:er)?)?|update[rs]?|setup|install(?:er)?|crash\w*|report\w*|helper|elevat\w*|repair|feedback|diagnos\w*|readme|license)(?:$|[\s_.-])|卸载|修复|更新/i;

/** True for an executable or title that names an uninstaller, updater, or other helper. */
export function isHelperName(value: string): boolean {
  return HELPER_NAME.test(value.replace(/\.exe$/i, ""));
}

/** The portable path pattern of the first of `paths` whose program is `exe`. */
function pathPatternFor(exe: string, paths: readonly string[]): string | undefined {
  for (const path of paths) {
    const pattern = portablePathPattern(path);
    if (pattern !== null && compilePathPattern(pattern).exe === exe) return pattern;
  }
  return undefined;
}

/** True when the executable may identify a product and no entry claims it
 *  for this program (a generic name needs the program's company or a
 *  portable install path). */
function isUnclaimed(exe: string, companyName: string | undefined, paths: readonly string[], catalog: AppCatalog): boolean {
  if (!exe.endsWith(".exe") || isHelperName(exe)) return false;
  if (GENERIC_EXECUTABLES.has(exe) && companyName === undefined && pathPatternFor(exe, paths) === undefined) return false;
  return catalog.resolve({ exeNames: [exe], paths, ...(companyName !== undefined ? { version: { companyName } } : {}) }) === null;
}

interface ScanItemLike {
  readonly file: string;
  readonly identity: unknown;
  readonly evidence: {
    readonly exeNames?: readonly string[];
    readonly paths?: readonly string[];
    readonly url?: string;
    readonly version?: { readonly companyName?: string; readonly productName?: string };
  };
}

/** The distinct unresolved programs of a scan report worth proposing identities for. */
export function programSightings(items: readonly ScanItemLike[], catalog: AppCatalog): ProgramSighting[] {
  const byExe = new Map<string, ProgramSighting>();
  for (const item of items) {
    if (item.identity !== null || item.evidence.url !== undefined) continue;
    const exe = item.evidence.exeNames?.[0];
    const version = item.evidence.version;
    const paths = item.evidence.paths ?? [];
    if (exe === undefined || !isUnclaimed(exe, version?.companyName, paths, catalog)) continue;
    const title = (item.file.split(/[\\/]/).pop() ?? "").replace(/\.(lnk|url|exe)$/i, "");
    if (isHelperName(title)) continue;
    // A generic name is one program per install location (or company), not one per name.
    const key = GENERIC_EXECUTABLES.has(exe) ? `${exe}|${pathPatternFor(exe, paths)?.toLowerCase() ?? version?.companyName ?? ""}` : exe;
    const sighting = byExe.get(key) ?? { source: "scan", exes: [exe], titles: [], paths: [] };
    if (title.length > 0 && !sighting.titles.includes(title)) sighting.titles.push(title);
    for (const path of item.evidence.paths ?? []) if (!sighting.paths.includes(path)) sighting.paths.push(path);
    if (version?.companyName) sighting.companyName ??= version.companyName;
    if (version?.productName) sighting.productName ??= version.productName;
    byExe.set(key, sighting);
  }
  return [...byExe.values()].sort((left, right) => (left.exes[0] ?? "").localeCompare(right.exes[0] ?? ""));
}

/** A Scoop manifest's shortcuts: executable (path inside the app) and title. */
export interface ScoopApp {
  app: string;
  shortcuts: { exe: string; name: string }[];
  description?: string;
  homepage?: string;
}

/** One sighting per Scoop app whose shortcuts name executables no entry claims. */
export function scoopSightings(apps: readonly ScoopApp[], catalog: AppCatalog): ProgramSighting[] {
  const sightings: ProgramSighting[] = [];
  const seen = new Set<string>();
  for (const app of apps) {
    const shortcuts = app.shortcuts.filter((shortcut) => !isHelperName(shortcut.name));
    const exes = [...new Set(shortcuts.map((shortcut) => exeNameKey(shortcut.exe)))].filter((exe) => isUnclaimed(exe, undefined, [], catalog) && !seen.has(exe));
    if (exes.length === 0) continue;
    for (const exe of exes) seen.add(exe);
    sightings.push({
      source: "scoop",
      exes,
      titles: [...new Set(shortcuts.map((shortcut) => shortcut.name))],
      paths: [],
      productName: shortcuts[0]?.name ?? app.app,
      ...(app.description ? { description: app.description.slice(0, 300) } : {}),
      ...(app.homepage ? { homepage: app.homepage } : {})
    });
  }
  return sightings;
}

/** Android packages named by Google Play detail URLs among search hits. */
export function playPackages(hits: readonly SearchHit[]): { packageName: string; title: string }[] {
  const found = new Map<string, string>();
  for (const hit of hits) {
    const match = /play\.google\.com\/store\/apps\/details\?(?:[^#]*&)?id=([A-Za-z][\w]*(?:\.[\w]+)+)/.exec(hit.url);
    if (match?.[1] && !found.has(match[1])) found.set(match[1], hit.title);
  }
  return [...found.entries()].map(([packageName, title]) => ({ packageName, title }));
}

export interface WingetLookup {
  /** winget packages that may be this program: id, name, publisher. */
  candidates(exes: readonly string[], names: readonly string[]): { id: string; name: string; publisher: string }[];
  /** Package family names the winget index lists for a package id. */
  families(id: string): readonly string[];
}

export const NEW_RECORD_SYSTEM_PROMPT = `You maintain an open dataset that gives every software product one stable id and maps how each platform shows it; Windows desktop recognition comes first.
You get one Windows program — its executables, shortcut titles, install paths, version strings, and for package-manager listings a description and homepage — plus candidates: winget packages, Google Play apps (from web search), and possibly App Store apps.
Decide whether it is a software product a user launches (not an uninstaller, updater, helper, driver panel, crash reporter, or a game's internal launcher). If it is not, answer {"skip": true, "reason": "..."}.
Otherwise describe the product:
- "id": "Publisher.Product" — ASCII letters, digits, and "-" per segment, 2-4 segments. Reuse a winget candidate's id verbatim when that winget package is this product itself; never use an installer, architecture, language, region, or platform-edition id (drop suffixes like ".x64", ".CN", ".Mainland", "Desktop", "Portable"). Publisher is the brand owner (the company or the project). Never put a version in the id.
- "name": the product's English display name.
- "exe": the executables from the given list that launch THIS product (leave out bundled tools that are separate products, consoles, and helpers).
- "android", "ios", "macos": ONLY candidate values for the same product by the same vendor (Android package names, iOS trackIds, Mac trackIds); empty lists otherwise. Never a third-party client, lookalike, or companion app.
- "winget": candidate winget ids that install this product (same product), else empty.
- "confidence": "high" only when you are sure what the product is, who publishes it, and about every id you list.
Answer only with JSON: {"skip": false, "id": "...", "name": "...", "exe": [], "android": [], "ios": [], "macos": [], "winget": [], "confidence": "high" | "medium" | "low", "reason": "<one short sentence>"}.`;

export interface NewRecordCandidates {
  winget: { id: string; name: string; publisher: string }[];
  play: { packageName: string; title: string }[];
  ios: AppleApp[];
  mac: AppleApp[];
}

export function newRecordPrompt(sighting: ProgramSighting, candidates: NewRecordCandidates): string {
  const { source: _source, ...program } = sighting;
  return JSON.stringify({
    program,
    wingetCandidates: candidates.winget,
    googlePlayCandidates: candidates.play,
    ...(candidates.ios.length > 0 ? { iosCandidates: appleCandidateView(candidates.ios) } : {}),
    ...(candidates.mac.length > 0 ? { macCandidates: appleCandidateView(candidates.mac) } : {})
  });
}

/** Turns the model's answer into a gated proposal (null when it skipped). */
export function newRecordProposal(sighting: ProgramSighting, answer: unknown, candidates: NewRecordCandidates, catalog: AppCatalog): Proposal | null {
  const reply = (answer ?? {}) as Record<string, unknown>;
  if (reply.skip === true) return null;
  const failed: string[] = [];
  const id = typeof reply.id === "string" ? reply.id.trim() : "";
  if (!isAppId(id)) failed.push(`"${id}" is not an app id`);
  const name = typeof reply.name === "string" ? reply.name.trim() : "";
  if (name.length === 0) failed.push("no name");
  const within = (label: string, values: string[], allowed: ReadonlySet<string>) => {
    for (const value of values) if (!allowed.has(value)) failed.push(`${label} "${value}" is not a candidate`);
    return values.filter((value) => allowed.has(value));
  };
  const chosenExes = stringList(reply.exe).map(exeNameKey);
  const exe = within("exe", chosenExes.length > 0 ? chosenExes : sighting.exes.length === 1 ? sighting.exes : [], new Set(sighting.exes));
  if (exe.length === 0) failed.push("no executable chosen");
  for (const value of exe) {
    const owner = catalog.resolve({ exeNames: [value], paths: sighting.paths, ...(sighting.companyName !== undefined ? { version: { companyName: sighting.companyName } } : {}) });
    if (owner) failed.push(`exe "${value}" already belongs to "${owner.id}"`);
  }
  const android = within("android", stringList(reply.android), new Set(candidates.play.map((app) => app.packageName)));
  const iosIds = within("ios", stringList(reply.ios), new Set(candidates.ios.map((app) => String(app.trackId))));
  const macIds = within("macos", stringList(reply.macos), new Set(candidates.mac.map((app) => String(app.trackId))));
  const winget = within("winget", stringList(reply.winget), new Set(candidates.winget.map((entry) => entry.id)));
  const existing = isAppId(id) ? catalog.get(id) : undefined;
  const path = exe.length === 1 && exe[0] !== undefined ? pathPatternFor(exe[0], sighting.paths) : undefined;
  const fields: ProposedFields = {
    ...(existing ? {} : { name }),
    exe,
    ...(sighting.companyName !== undefined ? { company: sighting.companyName } : {}),
    ...(path !== undefined ? { path } : {}),
    ...(android.length > 0 ? { android } : {}),
    ...(iosIds.length > 0 ? { ios: iosIds } : {}),
    ...(macIds.length > 0 ? { macos: macIds.map((trackId) => candidates.mac.find((app) => String(app.trackId) === trackId)?.bundleId ?? trackId) } : {}),
    ...(winget.length > 0 ? { winget } : {})
  };
  return {
    kind: existing ? "fill" : "new",
    id: existing?.id ?? id,
    fields,
    confidence: confidenceOf(reply.confidence),
    reason: typeof reply.reason === "string" ? reply.reason : "",
    failed,
    origin: `${sighting.source}-deepseek`,
    evidence: { sighting, candidates: { ...candidates, ios: appleCandidateView(candidates.ios), mac: appleCandidateView(candidates.mac) } }
  };
}

export interface NewRecordOptions {
  /** Also look up App Store candidates (rate-limited; off by default). */
  apple?: AppleClient;
  concurrency?: number;
}

export async function proposeNewRecords(
  sightings: readonly ProgramSighting[],
  clients: { deepseek: DeepSeekClient; winget: WingetLookup; catalog: AppCatalog },
  options: NewRecordOptions = {},
  progress: Progress = () => undefined
): Promise<Proposal[]> {
  let done = 0;
  const results = await mapConcurrent(sightings, options.concurrency ?? 6, async (sighting) => {
    const product = sighting.productName ?? sighting.titles[0] ?? (sighting.exes[0] ?? "").replace(/\.exe$/, "");
    const names = [...new Set([product, ...sighting.titles])];
    const term = searchTerm(product);
    let proposal: Proposal | null;
    try {
      const candidates: NewRecordCandidates = {
        winget: clients.winget.candidates(sighting.exes, names),
        play: playPackages(await clients.deepseek.search([term, sighting.companyName, "app site:play.google.com"].filter(Boolean).join(" "), 10)),
        ios: options.apple ? await appleCandidates(options.apple, term, "software") : [],
        mac: options.apple ? await appleCandidates(options.apple, term, "macSoftware") : []
      };
      const answer = await clients.deepseek.json(NEW_RECORD_SYSTEM_PROMPT, newRecordPrompt(sighting, candidates));
      proposal = newRecordProposal(sighting, answer, candidates, clients.catalog);
    } catch (error) {
      proposal = {
        kind: "new",
        id: "",
        fields: { exe: sighting.exes },
        confidence: "low",
        reason: "",
        failed: [`lookup or model call failed: ${error instanceof Error ? error.message : String(error)}`],
        origin: `${sighting.source}-deepseek`,
        evidence: { sighting }
      };
    }
    done += 1;
    progress(done, sightings.length, sighting.exes[0] ?? "");
    return proposal;
  });
  return results.filter((proposal): proposal is Proposal => proposal !== null);
}

// ---------------------------------------------------------------------------
// msix: package family names from the winget index (no model)
// ---------------------------------------------------------------------------

/** Package family names an identity's own winget packages install, as fill proposals. */
export function proposeMsixFill(dataset: AppIdentityDataset, winget: Pick<WingetLookup, "families">): Proposal[] {
  const claimed = new Set((dataset.sources["windows-app"] ?? []).flatMap((entry) => (entry.msix !== undefined ? [identifierKey(entry.msix)] : [])));
  const proposals: Proposal[] = [];
  for (const identity of dataset.ids) {
    const packages = entriesOf(dataset, "winget", identity.id).map((entry) => entry.packageId);
    const families = [...new Set(packages.flatMap((id) => winget.families(id)))].filter(
      (family) => PACKAGE_FAMILY_NAME_PATTERN.test(family) && !claimed.has(identifierKey(family))
    );
    if (families.length === 0) continue;
    proposals.push({
      kind: "fill",
      id: identity.id,
      fields: { msix: families },
      confidence: "high",
      reason: `package families of ${packages.join(", ")} in the winget index`,
      failed: [],
      origin: "winget-index",
      evidence: {}
    });
  }
  return proposals;
}

// ---------------------------------------------------------------------------
// accept
// ---------------------------------------------------------------------------

export interface AcceptResult {
  dataset: AppIdentityDataset;
  accepted: Proposal[];
  rejected: Proposal[];
}

type MutableSources = { [Kind in SourceKind]: SourceEntries[Kind][] };

const hasCondition = (entry: WindowsExeEntry) => entry.company !== undefined || entry.product !== undefined || entry.path !== undefined;

/**
 * Merges every proposal that passed its gates with high confidence, in
 * order, into the registry and the sources; every added entry carries the
 * proposal's origin and `today`. A proposal landing on an identity added
 * earlier in the batch fills it. A generic executable is added as the
 * proposal's path pattern (the company, when known, as a further condition),
 * else with the company as its condition; one that an unconditional entry
 * already gives another product, with the company, else as the path pattern.
 * One with neither is dropped, and a proposal is rejected when none of its
 * executables is left. Package families another identity owns are dropped.
 */
export function acceptProposals(dataset: AppIdentityDataset, proposals: readonly Proposal[], today: string): AcceptResult {
  const ids = [...dataset.ids];
  const sources: MutableSources = {
    "windows-exe": [...(dataset.sources["windows-exe"] ?? [])],
    "windows-app": [...(dataset.sources["windows-app"] ?? [])],
    android: [...(dataset.sources.android ?? [])],
    ios: [...(dataset.sources.ios ?? [])],
    macos: [...(dataset.sources.macos ?? [])],
    winget: [...(dataset.sources.winget ?? [])]
  };
  const accepted: Proposal[] = [];
  const rejected: Proposal[] = [];

  for (const proposal of proposals) {
    if (proposal.failed.length > 0 || proposal.confidence !== "high") {
      rejected.push(proposal);
      continue;
    }
    const existing = ids.find((identity) => appIdKey(identity.id) === appIdKey(proposal.id));
    if (!existing && !(proposal.kind === "new" && proposal.fields.name)) {
      rejected.push({ ...proposal, failed: [...proposal.failed, "fill for an unregistered id"] });
      continue;
    }
    const id = existing?.id ?? proposal.id;
    const provenance = { origin: proposal.origin, reviewed: today };

    const exeEntries: WindowsExeEntry[] = [];
    for (const exe of proposal.fields.exe ?? []) {
      const current = sources["windows-exe"].filter((entry) => entry.exe === exe);
      if (current.some((entry) => entry.id === id && !hasCondition(entry))) continue;
      const taken = current.some((entry) => entry.id !== id && !hasCondition(entry));
      if (GENERIC_EXECUTABLES.has(exe) || taken) {
        const generic = GENERIC_EXECUTABLES.has(exe);
        const company = proposal.fields.company?.trim() || undefined;
        const path = proposal.fields.path !== undefined && compilePathPattern(proposal.fields.path).exe === exe ? proposal.fields.path : undefined;
        const companyTaken = company !== undefined && current.some((entry) => entry.company?.toLowerCase() === company.toLowerCase() && entry.product === undefined);
        const pathTaken =
          path !== undefined && sources["windows-exe"].some((entry) => entry.path !== undefined && compilePathPattern(entry.path).key === compilePathPattern(path).key);
        if (path !== undefined && !pathTaken && (generic || company === undefined || companyTaken)) {
          exeEntries.push({ id, path, ...(generic && company !== undefined ? { company } : {}), ...provenance });
        } else if (company !== undefined && !companyTaken) {
          exeEntries.push({ id, exe, company, ...provenance });
        }
      } else {
        exeEntries.push({ id, exe, ...provenance });
      }
    }
    const wantedExes = proposal.fields.exe ?? [];
    const alreadyOwn = wantedExes.some((exe) => sources["windows-exe"].some((entry) => entry.exe === exe && entry.id === id));
    if (wantedExes.length > 0 && exeEntries.length === 0 && !alreadyOwn) {
      rejected.push({ ...proposal, failed: [...proposal.failed, "every executable already identifies another product"] });
      continue;
    }

    if (!existing) ids.push({ id, name: proposal.fields.name ?? id, ...provenance });
    sources["windows-exe"].push(...exeEntries);
    for (const msix of proposal.fields.msix ?? []) {
      if (sources["windows-app"].some((entry) => entry.msix !== undefined && identifierKey(entry.msix) === identifierKey(msix))) continue;
      sources["windows-app"].push({ id, msix, ...provenance });
    }
    const addMapping = <Kind extends MappingSource>(kind: Kind, values: readonly string[] | undefined, make: (value: string) => SourceEntries[Kind]) => {
      const list = sources[kind] as SourceEntries[Kind][];
      for (const value of values ?? []) {
        if (list.some((entry) => appIdKey(entry.id) === appIdKey(id) && identifierKey(mappedValue(kind, entry)) === identifierKey(value))) continue;
        list.push(make(value));
      }
    };
    addMapping("android", proposal.fields.android, (value) => ({ id, package: value, ...provenance }));
    addMapping("ios", proposal.fields.ios, (value) => ({ id, appStoreId: value, ...provenance }));
    addMapping("macos", proposal.fields.macos, (value) => ({ id, bundleId: value, ...provenance }));
    addMapping("winget", proposal.fields.winget, (value) => ({ id, packageId: value, ...provenance }));
    accepted.push(proposal);
  }
  return { dataset: { ids, sources }, accepted, rejected };
}
