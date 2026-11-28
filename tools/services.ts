/**
 * Minimal clients for the services the enrichment pipeline uses: DeepSeek
 * chat (JSON output) and web search, Apple's public iTunes Search API, and
 * Steam's public store and charts APIs. DeepSeek requests are spaced by
 * their start and run concurrently; Apple and Steam requests are serialized
 * and spaced to stay under each service's rate limit. Only 408, 429, and 5xx
 * responses are retried.
 *
 * The DeepSeek key comes from DEEPSEEK_API_KEY and is never logged.
 */

export class ServiceError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Serializes calls and keeps at least `spacingMs` between their starts:
 *  one request in flight at a time (services with tight per-minute limits). */
export function rateLimiter(spacingMs: number): <T>(task: () => Promise<T>) => Promise<T> {
  let chain: Promise<unknown> = Promise.resolve();
  let last = 0;
  return <T>(task: () => Promise<T>) => {
    const run = chain.then(async () => {
      const wait = last + spacingMs - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      return task();
    });
    chain = run.catch(() => undefined);
    return run;
  };
}

/** Spaces call starts at least `spacingMs` apart without waiting for earlier
 *  calls to finish, so several requests run concurrently. */
export function startSpacer(spacingMs: number): <T>(task: () => Promise<T>) => Promise<T> {
  let next = 0;
  return async <T>(task: () => Promise<T>) => {
    const start = Math.max(Date.now(), next);
    next = start + spacingMs;
    if (start > Date.now()) await sleep(start - Date.now());
    return task();
  };
}

async function fetchJson(url: string, init: RequestInit, label: string, attempts = 4): Promise<unknown> {
  for (let attempt = 1; ; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
    } catch (error) {
      if (attempt >= attempts) throw new ServiceError(`${label}: ${error instanceof Error ? error.message : String(error)}`, 0);
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (response.ok) return response.json();
    const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
    const body = (await response.text()).slice(0, 300);
    if (!retryable || attempt >= attempts) throw new ServiceError(`${label}: HTTP ${response.status} ${body}`, response.status);
    await sleep(1000 * 2 ** attempt);
  }
}

export interface SearchHit {
  url: string;
  title: string;
  snippet: string;
}

export interface DeepSeekClient {
  search(query: string, count?: number): Promise<SearchHit[]>;
  /** One chat completion whose reply is a JSON object. */
  json(system: string, user: string): Promise<unknown>;
}

export function deepSeekClient(apiKey: string | undefined = process.env.DEEPSEEK_API_KEY): DeepSeekClient {
  if (!apiKey) throw new Error("DEEPSEEK_API_KEY is not set.");
  const headers = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
  const searchLimit = startSpacer(250);
  const chatLimit = startSpacer(100);
  return {
    search: (query, count = 10) =>
      searchLimit(async () => {
        const body = (await fetchJson(
          "https://api.deepseek.com/v1/tools/search",
          { method: "POST", headers, body: JSON.stringify({ query: query.slice(0, 128), count }) },
          "DeepSeek search"
        )) as { results?: { url?: string; title?: string; snippet?: string }[] };
        return (body.results ?? []).map((hit) => ({ url: hit.url ?? "", title: hit.title ?? "", snippet: hit.snippet ?? "" }));
      }),
    json: (system, user) =>
      chatLimit(async () => {
        const body = (await fetchJson(
          "https://api.deepseek.com/chat/completions",
          {
            method: "POST",
            headers,
            body: JSON.stringify({
              model: "deepseek-chat",
              temperature: 0,
              response_format: { type: "json_object" },
              messages: [
                { role: "system", content: system },
                { role: "user", content: user }
              ]
            })
          },
          "DeepSeek chat"
        )) as { choices?: { message?: { content?: string } }[] };
        const content = body.choices?.[0]?.message?.content ?? "";
        try {
          return JSON.parse(content) as unknown;
        } catch {
          throw new ServiceError(`DeepSeek chat returned non-JSON content: ${content.slice(0, 200)}`, 200);
        }
      })
  };
}

export interface AppleApp {
  trackId: number;
  trackName: string;
  bundleId: string;
  sellerName: string;
  artistName: string;
}

export type AppleEntity = "software" | "macSoftware";

export interface AppleClient {
  search(term: string, entity: AppleEntity, country?: string): Promise<AppleApp[]>;
}

/** Apple's iTunes Search API: public, keyless, about 20 requests a minute. */
export function appleClient(): AppleClient {
  const limit = rateLimiter(3100);
  return {
    search: (term, entity, country = "us") =>
      limit(async () => {
        const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=${entity}&limit=8&country=${country}`;
        const body = (await fetchJson(url, {}, "iTunes search")) as { results?: Partial<AppleApp>[] };
        return (body.results ?? [])
          .filter((app): app is AppleApp => typeof app.trackId === "number" && typeof app.bundleId === "string")
          .map(({ trackId, trackName, bundleId, sellerName, artistName }) => ({ trackId, trackName, bundleId, sellerName, artistName }));
      })
  };
}

export interface SteamApp {
  appId: string;
  /** Store type: `game`, `application`, `dlc`, `demo`, `music`, … */
  type: string;
  name: string;
  developers: string[];
  publishers: string[];
}

export interface SteamClient {
  /** Store details of an app (English), or null when the store has none. */
  appDetails(appId: string): Promise<SteamApp | null>;
  /** App ids of Steam's most played games chart (about 100). */
  mostPlayed(): Promise<string[]>;
}

/** Steam's public store and charts APIs: keyless, about 200 store requests per 5 minutes. */
export function steamClient(): SteamClient {
  const limit = rateLimiter(1600);
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  return {
    appDetails: (appId) =>
      limit(async () => {
        const url = `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&l=english&filters=basic,developers,publishers`;
        const body = (await fetchJson(url, {}, "Steam appdetails")) as Record<string, { success?: boolean; data?: Record<string, unknown> } | undefined>;
        const data = body[appId]?.success === true ? body[appId]?.data : undefined;
        if (!data || typeof data.name !== "string") return null;
        return {
          appId,
          type: typeof data.type === "string" ? data.type : "",
          name: data.name,
          developers: strings(data.developers),
          publishers: strings(data.publishers)
        };
      }),
    mostPlayed: async () => {
      const body = (await fetchJson("https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/", {}, "Steam charts")) as {
        response?: { ranks?: { appid?: unknown }[] };
      };
      return (body.response?.ranks ?? []).flatMap((rank) => (typeof rank.appid === "number" ? [String(rank.appid)] : []));
    }
  };
}
