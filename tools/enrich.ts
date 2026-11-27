/**
 * DeepSeek-assisted enrichment of the dataset.
 *
 * The model only ever CHOOSES among identifiers an authoritative source
 * returned — Apple's iTunes Search API (App Store ids, bundle ids), Google
 * Play URLs found by DeepSeek web search (Android packages), the winget
 * source index (winget ids), and executables observed by `scan` — and every
 * proposal passes explicit gates before `accept` merges it. A proposal whose
 * gates fail, or whose confidence is not high, stays in the review file.
 *
 *   new:   proposes records for programs no record covers — seen by `scan`
 *          or listed by Scoop manifests (Windows evidence first; App Store
 *          candidates only on request).
 *   msix:  adds package family names the winget index lists (no model).
 *   fill:  adds App Store ids and Mac App Store bundle ids to existing records.
 */
import { appCatalog, exeNameKey, GENERIC_EXECUTABLES, isAppId, PACKAGE_FAMILY_NAME_PATTERN, type AppCatalog, type AppRecord } from "../src/index.ts";
import type { AppleApp, AppleClient, DeepSeekClient, SearchHit } from "./services.ts";

export type Confidence = "high" | "medium" | "low";

/** The fields a proposal adds: to an existing record (fill) or as a new one. */
export interface ProposedFields {
  name?: string;
  exe?: string[];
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
  /** Provenance slug for a new record (`scan-deepseek`, `scoop-deepseek`). */
  source?: string;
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

/** The search term for a record name: its first alternative, without
 *  parenthesized notes (`Feishu / Lark` → `Feishu`). */
export function searchTerm(name: string): string {
  return (name.split("/")[0] ?? name).replace(/\([^)]*\)/g, "").trim();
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

// ---------------------------------------------------------------------------
// fill: App Store ids for existing records
// ---------------------------------------------------------------------------

export const APPLE_SYSTEM_PROMPT = `You map software products to their official Apple App Store listings.
You get one product — its app id (Publisher.Product), display name, Android package names, Windows executables, and winget ids — and candidate apps from the iPhone/iPad App Store and the Mac App Store.
Pick the candidate that is the SAME product published by the SAME vendor:
- "ios": the official iPhone/iPad app of this product, or null.
- "macos": the official Mac App Store app of this product, or null.
Never pick a third-party client, a lookalike, a wallpaper/theme/guide app, a companion or remote-control app, a different product of the same vendor, or a regional fork, unless it is clearly the product's own official app. When unsure, use null.
Answer only with JSON: {"ios": <trackId number or null>, "macos": <trackId number or null>, "confidence": "high" | "medium" | "low", "reason": "<one short sentence>"}.`;

export function applePrompt(record: AppRecord, ios: readonly AppleApp[], mac: readonly AppleApp[]): string {
  return JSON.stringify({
    product: {
      id: record.id,
      name: record.name,
      android: record.android ?? [],
      windowsExecutables: record.windows?.exe ?? [],
      winget: record.xref?.winget ?? []
    },
    iosCandidates: appleCandidateView(ios),
    macCandidates: appleCandidateView(mac)
  });
}

/** Turns the model's answer into a gated proposal (null when it picked nothing). */
export function appleProposal(record: AppRecord, answer: unknown, ios: readonly AppleApp[], mac: readonly AppleApp[]): Proposal | null {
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
  const iosApp = record.ios?.length ? null : pick(reply.ios, ios, "ios");
  const macApp = record.macos?.length ? null : pick(reply.macos, mac, "macos");
  if (iosApp) fields.ios = [String(iosApp.trackId)];
  if (macApp) fields.macos = [macApp.bundleId];
  if (!iosApp && !macApp && failed.length === 0) return null;
  const confidence = confidenceOf(reply.confidence);
  return {
    kind: "fill",
    id: record.id,
    fields,
    confidence,
    reason: typeof reply.reason === "string" ? reply.reason : "",
    failed,
    evidence: {
      ios: iosApp ? { name: iosApp.trackName, seller: iosApp.sellerName, bundleId: iosApp.bundleId } : null,
      macos: macApp ? { name: macApp.trackName, seller: macApp.sellerName, bundleId: macApp.bundleId } : null
    }
  };
}

export async function proposeAppleFill(
  records: readonly AppRecord[],
  clients: { deepseek: DeepSeekClient; apple: AppleClient },
  progress: Progress = () => undefined
): Promise<Proposal[]> {
  const todo = records.filter((record) => !record.ios?.length || !record.macos?.length);
  const proposals: Proposal[] = [];
  for (const [index, record] of todo.entries()) {
    progress(index, todo.length, record.id);
    const term = searchTerm(record.name);
    const ios = record.ios?.length ? [] : await appleCandidates(clients.apple, term, "software");
    const mac = record.macos?.length ? [] : await appleCandidates(clients.apple, term, "macSoftware");
    if (ios.length === 0 && mac.length === 0) continue;
    const answer = await clients.deepseek.json(APPLE_SYSTEM_PROMPT, applePrompt(record, ios, mac));
    const proposal = appleProposal(record, answer, ios, mac);
    if (proposal) proposals.push(proposal);
  }
  progress(todo.length, todo.length, "done");
  return proposals;
}

// ---------------------------------------------------------------------------
// new: records for programs no record covers yet
// ---------------------------------------------------------------------------

/** Where a program sighting came from; new records carry it as their source. */
export type SightingSource = "scan" | "scoop";

/** One program no record covers: seen by `scan` on a machine, or listed by
 *  a Scoop manifest's shortcuts. */
export interface ProgramSighting {
  source: SightingSource;
  /** Lowercase executable names; the model picks the product's own. */
  exes: string[];
  /** Shortcut titles (display names) that point at it. */
  titles: string[];
  paths: string[];
  companyName?: string;
  productName?: string;
  fileDescription?: string;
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

/** True when no record claims the executable and it may identify a product. */
function isUnclaimedExecutable(exe: string, catalog: AppCatalog): boolean {
  return exe.endsWith(".exe") && !GENERIC_EXECUTABLES.has(exe) && !isHelperName(exe) && !catalog.resolve({ exeNames: [exe] });
}

interface ScanItemLike {
  readonly file: string;
  readonly identity: unknown;
  readonly evidence: { readonly exeNames?: readonly string[]; readonly paths?: readonly string[]; readonly url?: string };
  readonly version?: { readonly companyName?: string; readonly productName?: string; readonly fileDescription?: string };
}

/** The distinct unresolved programs of a scan report worth proposing records for. */
export function programSightings(items: readonly ScanItemLike[], catalog: AppCatalog = appCatalog): ProgramSighting[] {
  const byExe = new Map<string, ProgramSighting>();
  for (const item of items) {
    if (item.identity !== null || item.evidence.url !== undefined) continue;
    const exe = item.evidence.exeNames?.[0];
    if (exe === undefined || !isUnclaimedExecutable(exe, catalog)) continue;
    const title = (item.file.split(/[\\/]/).pop() ?? "").replace(/\.(lnk|url|exe)$/i, "");
    if (isHelperName(title)) continue;
    const sighting = byExe.get(exe) ?? { source: "scan", exes: [exe], titles: [], paths: [] };
    if (title.length > 0 && !sighting.titles.includes(title)) sighting.titles.push(title);
    for (const path of item.evidence.paths ?? []) if (!sighting.paths.includes(path)) sighting.paths.push(path);
    const version = item.version;
    if (version?.companyName) sighting.companyName ??= version.companyName;
    if (version?.productName) sighting.productName ??= version.productName;
    if (version?.fileDescription) sighting.fileDescription ??= version.fileDescription;
    byExe.set(exe, sighting);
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

/** One sighting per Scoop app whose shortcuts name executables no record claims. */
export function scoopSightings(apps: readonly ScoopApp[], catalog: AppCatalog = appCatalog): ProgramSighting[] {
  const sightings: ProgramSighting[] = [];
  const seen = new Set<string>();
  for (const app of apps) {
    const shortcuts = app.shortcuts.filter((shortcut) => !isHelperName(shortcut.name));
    const exes = [...new Set(shortcuts.map((shortcut) => exeNameKey(shortcut.exe)))].filter(
      (exe) => isUnclaimedExecutable(exe, catalog) && !seen.has(exe)
    );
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
export function newRecordProposal(
  sighting: ProgramSighting,
  answer: unknown,
  candidates: NewRecordCandidates,
  catalog: AppCatalog = appCatalog
): Proposal | null {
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
    const owner = catalog.resolve({ exeNames: [value] });
    if (owner) failed.push(`exe "${value}" already belongs to "${owner.id}"`);
  }
  const android = within("android", stringList(reply.android), new Set(candidates.play.map((app) => app.packageName)));
  const iosIds = within("ios", stringList(reply.ios), new Set(candidates.ios.map((app) => String(app.trackId))));
  const macIds = within("macos", stringList(reply.macos), new Set(candidates.mac.map((app) => String(app.trackId))));
  const winget = within("winget", stringList(reply.winget), new Set(candidates.winget.map((entry) => entry.id)));
  const existing = isAppId(id) ? catalog.get(id) : undefined;
  const fields: ProposedFields = {
    ...(existing ? {} : { name }),
    exe,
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
    source: `${sighting.source}-deepseek`,
    evidence: { sighting, candidates: { ...candidates, ios: appleCandidateView(candidates.ios), mac: appleCandidateView(candidates.mac) } }
  };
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

export interface NewRecordOptions {
  /** Also look up App Store candidates (rate-limited; off by default). */
  apple?: AppleClient;
  concurrency?: number;
}

export async function proposeNewRecords(
  sightings: readonly ProgramSighting[],
  clients: { deepseek: DeepSeekClient; winget: WingetLookup },
  options: NewRecordOptions = {},
  progress: Progress = () => undefined
): Promise<Proposal[]> {
  let done = 0;
  const results = await mapConcurrent(sightings, options.concurrency ?? 6, async (sighting) => {
    const product = sighting.productName ?? sighting.fileDescription ?? sighting.titles[0] ?? (sighting.exes[0] ?? "").replace(/\.exe$/, "");
    const names = [...new Set([product, ...sighting.titles])];
    const term = searchTerm(product);
    const candidates: NewRecordCandidates = {
      winget: clients.winget.candidates(sighting.exes, names),
      play: playPackages(await clients.deepseek.search([term, sighting.companyName, "app site:play.google.com"].filter(Boolean).join(" "), 10)),
      ios: options.apple ? await appleCandidates(options.apple, term, "software") : [],
      mac: options.apple ? await appleCandidates(options.apple, term, "macSoftware") : []
    };
    let proposal: Proposal | null;
    try {
      const answer = await clients.deepseek.json(NEW_RECORD_SYSTEM_PROMPT, newRecordPrompt(sighting, candidates));
      proposal = newRecordProposal(sighting, answer, candidates);
    } catch (error) {
      proposal = {
        kind: "new",
        id: "",
        fields: { exe: sighting.exes },
        confidence: "low",
        reason: "",
        failed: [`model call failed: ${error instanceof Error ? error.message : String(error)}`],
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

/** Package family names the winget packages of a record install, as fill proposals. */
export function proposeMsixFill(records: readonly AppRecord[], winget: Pick<WingetLookup, "families">): Proposal[] {
  const proposals: Proposal[] = [];
  for (const record of records) {
    const known = new Set((record.windows?.msix ?? []).map((family) => family.toLowerCase()));
    const families = [...new Set((record.xref?.winget ?? []).flatMap((id) => winget.families(id)))].filter(
      (family) => PACKAGE_FAMILY_NAME_PATTERN.test(family) && !known.has(family.toLowerCase())
    );
    if (families.length === 0) continue;
    proposals.push({
      kind: "fill",
      id: record.id,
      fields: { msix: families },
      confidence: "high",
      reason: `package families of ${(record.xref?.winget ?? []).join(", ")} in the winget index`,
      failed: [],
      evidence: {}
    });
  }
  return proposals;
}

// ---------------------------------------------------------------------------
// accept
// ---------------------------------------------------------------------------

function union(existing: readonly string[] | undefined, added: readonly string[] | undefined): string[] | undefined {
  const values = [...(existing ?? [])];
  for (const value of added ?? []) if (!values.some((current) => current.toLowerCase() === value.toLowerCase())) values.push(value);
  return values.length > 0 ? values : undefined;
}

function withFields(record: AppRecord, fields: ProposedFields): AppRecord {
  const exe = union(record.windows?.exe, fields.exe);
  const msix = union(record.windows?.msix, fields.msix);
  const android = union(record.android, fields.android);
  const ios = union(record.ios, fields.ios);
  const macos = union(record.macos, fields.macos);
  const winget = union(record.xref?.winget, fields.winget);
  const { windows, xref, android: _android, ios: _ios, macos: _macos, source, reviewed, ...rest } = record;
  const nextWindows = { ...windows, ...(exe ? { exe } : {}), ...(msix ? { msix } : {}) };
  return {
    ...rest,
    ...(Object.keys(nextWindows).length > 0 ? { windows: nextWindows } : {}),
    ...(android ? { android } : {}),
    ...(ios ? { ios } : {}),
    ...(macos ? { macos } : {}),
    ...(xref || winget ? { xref: { ...xref, ...(winget ? { winget } : {}) } } : {}),
    source,
    reviewed
  };
}

export interface AcceptResult {
  records: AppRecord[];
  accepted: Proposal[];
  rejected: Proposal[];
}

/**
 * Merges every proposal that passed its gates with high confidence, in order:
 * new records take the proposal's `source` (default "deepseek"), filled
 * records keep theirs, and both get `today` as their review date. A proposal
 * landing on a record added earlier in the batch fills it. Executables or
 * package families another record already claims are dropped from the
 * proposal (it is rejected when nothing of its executables is left), so one
 * conflict never blocks the rest of the batch.
 */
export function acceptProposals(records: readonly AppRecord[], proposals: readonly Proposal[], today: string): AcceptResult {
  const next = [...records];
  const accepted: Proposal[] = [];
  const rejected: Proposal[] = [];
  const exeOwner = new Map<string, string>();
  const msixOwner = new Map<string, string>();
  const claimAll = (record: AppRecord) => {
    for (const exe of record.windows?.exe ?? []) exeOwner.set(exe.toLowerCase(), record.id.toLowerCase());
    for (const family of record.windows?.msix ?? []) msixOwner.set(family.toLowerCase(), record.id.toLowerCase());
  };
  for (const record of next) claimAll(record);

  for (const proposal of proposals) {
    if (proposal.failed.length > 0 || proposal.confidence !== "high") {
      rejected.push(proposal);
      continue;
    }
    const target = proposal.id.toLowerCase();
    const free = (owners: Map<string, string>, values: readonly string[] | undefined) =>
      (values ?? []).filter((value) => (owners.get(value.toLowerCase()) ?? target) === target);
    const exe = free(exeOwner, proposal.fields.exe);
    const msix = free(msixOwner, proposal.fields.msix);
    if ((proposal.fields.exe?.length ?? 0) > 0 && exe.length === 0) {
      rejected.push({ ...proposal, failed: [...proposal.failed, "every executable is claimed by another record"] });
      continue;
    }
    const fields: ProposedFields = { ...proposal.fields, ...(proposal.fields.exe ? { exe } : {}), ...(proposal.fields.msix ? { msix } : {}) };
    const index = next.findIndex((record) => record.id.toLowerCase() === target);
    let merged: AppRecord;
    if (index >= 0) {
      merged = { ...withFields(next[index]!, fields), reviewed: today };
      next[index] = merged;
    } else if (proposal.kind === "new" && fields.name) {
      merged = withFields({ id: proposal.id, name: fields.name, source: proposal.source ?? "deepseek", reviewed: today }, fields);
      next.push(merged);
    } else {
      rejected.push(proposal);
      continue;
    }
    claimAll(merged);
    accepted.push(proposal);
  }
  return { records: next, accepted, rejected };
}
