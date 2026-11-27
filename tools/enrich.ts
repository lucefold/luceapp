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
 *   fill: adds App Store ids and Mac App Store bundle ids to existing records.
 *   new:  proposes records for programs `scan` saw but could not resolve.
 */
import { appCatalog, exeNameKey, GENERIC_EXECUTABLES, isAppId, type AppCatalog, type AppRecord } from "../src/index.ts";
import type { AppleApp, AppleClient, DeepSeekClient, SearchHit } from "./services.ts";

export type Confidence = "high" | "medium" | "low";

/** The fields a proposal adds: to an existing record (fill) or as a new one. */
export interface ProposedFields {
  name?: string;
  exe?: string[];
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
// new: records for programs a scan could not resolve
// ---------------------------------------------------------------------------

/** One unresolved program, as `scan` reported it. */
export interface ProgramSighting {
  exe: string;
  /** Shortcut file names (display names) that point at it. */
  titles: string[];
  paths: string[];
  companyName?: string;
  productName?: string;
  fileDescription?: string;
}

const HELPER_NAME =
  /(?:^|[\s_.-])(?:unins\d*|uninst(?:all(?:er)?)?|update[rs]?|setup|install(?:er)?|crash\w*|report\w*|helper|elevat\w*|repair|feedback|diagnos\w*|readme|license)(?:$|[\s_.-])|卸载|修复|更新/i;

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
    if (exe === undefined || !exe.endsWith(".exe") || GENERIC_EXECUTABLES.has(exe)) continue;
    if (catalog.resolve({ exeNames: [exe] })) continue;
    const title = (item.file.split(/[\\/]/).pop() ?? "").replace(/\.(lnk|url|exe)$/i, "");
    if (HELPER_NAME.test(exe.replace(/\.exe$/, "")) || HELPER_NAME.test(title)) continue;
    const sighting = byExe.get(exe) ?? { exe, titles: [], paths: [] };
    if (title.length > 0 && !sighting.titles.includes(title)) sighting.titles.push(title);
    for (const path of item.evidence.paths ?? []) if (!sighting.paths.includes(path)) sighting.paths.push(path);
    const version = item.version;
    if (version?.companyName) sighting.companyName ??= version.companyName;
    if (version?.productName) sighting.productName ??= version.productName;
    if (version?.fileDescription) sighting.fileDescription ??= version.fileDescription;
    byExe.set(exe, sighting);
  }
  return [...byExe.values()].sort((left, right) => left.exe.localeCompare(right.exe));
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
  candidates(exe: string, names: readonly string[]): { id: string; name: string; publisher: string }[];
}

export const NEW_RECORD_SYSTEM_PROMPT = `You maintain an open dataset that gives every software product one stable id and maps how each platform shows it.
You get one Windows program seen on a real machine — its executable, shortcut titles, install paths, and version strings — plus candidates: winget packages, Google Play apps (from web search), iPhone/iPad App Store apps, and Mac App Store apps.
Decide whether it is a software product a user launches (not an uninstaller, updater, helper, driver panel, crash reporter, or a game's internal launcher). If it is not, answer {"skip": true, "reason": "..."}.
Otherwise describe the product:
- "id": "Publisher.Product" — ASCII letters, digits, and "-" per segment, 2-4 segments. Reuse a winget candidate's id verbatim when that winget package is this product itself; never use an installer, architecture, language, region, or platform-edition id (drop suffixes like ".x64", ".CN", ".Mainland", "Desktop"). Publisher is the brand owner. Never put a version in the id.
- "name": the product's English display name.
- "android", "ios", "macos": ONLY candidate values for the same product by the same vendor (Android package names, iOS trackIds, Mac trackIds); empty lists otherwise. Never a third-party client, lookalike, or companion app.
- "winget": candidate winget ids that install this product (same product), else empty.
- "confidence": "high" only when you are sure about the product and every id you list.
Answer only with JSON: {"skip": false, "id": "...", "name": "...", "android": [], "ios": [], "macos": [], "winget": [], "confidence": "high" | "medium" | "low", "reason": "<one short sentence>"}.`;

export interface NewRecordCandidates {
  winget: { id: string; name: string; publisher: string }[];
  play: { packageName: string; title: string }[];
  ios: AppleApp[];
  mac: AppleApp[];
}

export function newRecordPrompt(sighting: ProgramSighting, candidates: NewRecordCandidates): string {
  return JSON.stringify({
    program: sighting,
    wingetCandidates: candidates.winget,
    googlePlayCandidates: candidates.play,
    iosCandidates: appleCandidateView(candidates.ios),
    macCandidates: appleCandidateView(candidates.mac)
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
  const android = within("android", stringList(reply.android), new Set(candidates.play.map((app) => app.packageName)));
  const iosIds = within("ios", stringList(reply.ios), new Set(candidates.ios.map((app) => String(app.trackId))));
  const macIds = within("macos", stringList(reply.macos), new Set(candidates.mac.map((app) => String(app.trackId))));
  const winget = within("winget", stringList(reply.winget), new Set(candidates.winget.map((entry) => entry.id)));
  const exe = exeNameKey(sighting.exe);
  const owner = catalog.resolve({ exeNames: [exe] });
  if (owner) failed.push(`exe "${exe}" already belongs to "${owner.id}"`);
  const existing = isAppId(id) ? catalog.get(id) : undefined;
  const fields: ProposedFields = {
    ...(existing ? {} : { name }),
    exe: [exe],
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
    evidence: { sighting, candidates: { ...candidates, ios: appleCandidateView(candidates.ios), mac: appleCandidateView(candidates.mac) } }
  };
}

export async function proposeNewRecords(
  sightings: readonly ProgramSighting[],
  clients: { deepseek: DeepSeekClient; apple: AppleClient; winget: WingetLookup },
  progress: Progress = () => undefined
): Promise<Proposal[]> {
  const proposals: Proposal[] = [];
  for (const [index, sighting] of sightings.entries()) {
    progress(index, sightings.length, sighting.exe);
    const product = sighting.productName ?? sighting.fileDescription ?? sighting.titles[0] ?? sighting.exe.replace(/\.exe$/, "");
    const names = [...new Set([product, ...sighting.titles])];
    const term = searchTerm(product);
    const candidates: NewRecordCandidates = {
      winget: clients.winget.candidates(sighting.exe, names),
      play: playPackages(await clients.deepseek.search([term, sighting.companyName, "app site:play.google.com"].filter(Boolean).join(" "), 10)),
      ios: await appleCandidates(clients.apple, term, "software"),
      mac: await appleCandidates(clients.apple, term, "macSoftware")
    };
    const answer = await clients.deepseek.json(NEW_RECORD_SYSTEM_PROMPT, newRecordPrompt(sighting, candidates));
    const proposal = newRecordProposal(sighting, answer, candidates);
    if (proposal) proposals.push(proposal);
  }
  progress(sightings.length, sightings.length, "done");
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
  const android = union(record.android, fields.android);
  const ios = union(record.ios, fields.ios);
  const macos = union(record.macos, fields.macos);
  const winget = union(record.xref?.winget, fields.winget);
  const { windows, xref, android: _android, ios: _ios, macos: _macos, source, reviewed, ...rest } = record;
  return {
    ...rest,
    ...(windows || exe ? { windows: { ...windows, ...(exe ? { exe } : {}) } } : {}),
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
 * Merges every proposal that passed its gates with high confidence: new
 * records get `source` "deepseek"; filled records keep their source. Both
 * take `today` as their review date.
 */
export function acceptProposals(records: readonly AppRecord[], proposals: readonly Proposal[], today: string): AcceptResult {
  const next = [...records];
  const accepted: Proposal[] = [];
  const rejected: Proposal[] = [];
  for (const proposal of proposals) {
    if (proposal.failed.length > 0 || proposal.confidence !== "high") {
      rejected.push(proposal);
      continue;
    }
    const index = next.findIndex((record) => record.id.toLowerCase() === proposal.id.toLowerCase());
    if (index >= 0) {
      next[index] = { ...withFields(next[index]!, proposal.fields), reviewed: today };
    } else if (proposal.kind === "new" && proposal.fields.name) {
      next.push(withFields({ id: proposal.id, name: proposal.fields.name, source: "deepseek", reviewed: today }, proposal.fields));
    } else {
      rejected.push(proposal);
      continue;
    }
    accepted.push(proposal);
  }
  return { records: next, accepted, rejected };
}
