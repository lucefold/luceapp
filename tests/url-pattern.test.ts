import { describe, expect, it } from "vitest";
import { compileUrlPattern, createAppCatalog, normalizeUrl, urlPatternProblems, validateDataset } from "../src/index.ts";

const provenance = { origin: "curated", reviewed: "2026-11-28" };

describe("url patterns", () => {
  it("normalize scheme, host, and path", () => {
    expect(normalizeUrl("HTTP://user@WWW.Example.com:8080/A%20B/c?q=1#x")).toEqual({ scheme: "https", host: "example.com", segments: ["a b", "c"] });
    expect(normalizeUrl("battlenet://Pro")).toEqual({ scheme: "battlenet", host: "pro", segments: [] });
    expect(normalizeUrl("not a url")).toBeNull();
    expect(normalizeUrl("mailto:someone@example.com")).toBeNull();
  });

  it("match path prefixes, wildcards within a segment, ** across segments, and subdomains", () => {
    const epic = compileUrlPattern("com.epicgames.launcher://apps/*:*:91e82f342ebf42309703e9ba363daedf");
    expect(
      epic.test(
        "com.epicgames.launcher://apps/88c17fed155e43068c338d33d1bcd481%3Aa4a58a236fc544c6b47bf72706946ef1%3A91e82f342ebf42309703e9ba363daedf?action=launch&silent=true"
      )
    ).toBe(true);
    expect(epic.test("com.epicgames.launcher://apps/a%3Ab%3Aother")).toBe(false);
    const music = compileUrlPattern("https://music.youtube.com");
    expect(music.test("http://music.youtube.com/watch?v=1")).toBe(true);
    expect(music.test("https://youtube.com/watch")).toBe(false);
    const sub = compileUrlPattern("https://*.feishu.cn/docx");
    expect(sub).toMatchObject({ anySubdomain: true, host: "feishu.cn" });
    expect(sub.test("https://acme.feishu.cn/docx/abc")).toBe(true);
    expect(sub.test("https://feishu.cn/docx")).toBe(true);
    expect(sub.test("https://notfeishu.cn/docx")).toBe(false);
    expect(sub.test("https://acme.feishu.cn/wiki")).toBe(false);
    const deep = compileUrlPattern("uplay://launch/**/0");
    expect(deep.test("uplay://launch/635/0")).toBe(true);
    expect(deep.test("uplay://launch/0")).toBe(true);
    expect(compileUrlPattern("https://a.com/x").specificity).toBeGreaterThan(compileUrlPattern("https://a.com").specificity);
  });

  it("report unusable patterns", () => {
    expect(urlPatternProblems("uplay://launch/635")).toEqual([]);
    expect(urlPatternProblems("example.com")).toEqual(["url pattern must be scheme://host[/path]"]);
    expect(urlPatternProblems("file:///C:/app.exe")).toEqual(["file: URLs open programs; recognize those in windows-exe", "url pattern needs a host"]);
    expect(urlPatternProblems("steam://rungameid/570")).toEqual(["Steam launch URLs belong in the steam source"]);
    expect(urlPatternProblems("https://*.com")).toEqual(["a *. host needs a domain of at least two labels"]);
    expect(urlPatternProblems("https://a*b.com")).toEqual(["the host may only start with *. as a wildcard"]);
    expect(urlPatternProblems("https://a.com/x?y=1")).toEqual(["url pattern cannot have a query or fragment"]);
    expect(urlPatternProblems("https://a.com/x**")).toEqual(["** must be a whole segment"]);
    expect(urlPatternProblems("https://a.com/x/**")).toEqual(["a trailing ** is implied; drop it"]);
    expect(urlPatternProblems("https://a.com/x y")).toEqual(["url pattern cannot contain spaces"]);
  });

  it("recognize products through the url source, the most specific pattern first", () => {
    const dataset = {
      ids: [
        { id: "Google.YouTube", name: "YouTube", ...provenance },
        { id: "Google.YouTubeMusic", name: "YouTube Music", ...provenance },
        { id: "Ubisoft.Connect", name: "Ubisoft Connect", ...provenance }
      ],
      sources: {
        url: [
          { id: "Google.YouTube", url: "https://youtube.com", ...provenance },
          { id: "Google.YouTubeMusic", url: "https://*.youtube.com/music", ...provenance },
          { id: "Google.YouTubeMusic", url: "https://music.youtube.com", ...provenance },
          { id: "Ubisoft.Connect", url: "uplay://launch", ...provenance }
        ]
      }
    };
    expect(validateDataset(dataset, { today: "2026-11-28" })).toEqual([]);
    const catalog = createAppCatalog(dataset);
    expect(catalog.resolve({ urls: ["https://www.youtube.com/watch?v=1"] })).toMatchObject({ id: "Google.YouTube", source: "url", rule: "url", strength: "medium" });
    expect(catalog.resolve({ urls: ["https://music.youtube.com/"] })?.id).toBe("Google.YouTubeMusic");
    expect(catalog.resolve({ urls: ["https://youtube.com/music/x"] })?.id).toBe("Google.YouTubeMusic");
    expect(catalog.resolve({ urls: ["uplay://launch/635/0"] })).toMatchObject({ id: "Ubisoft.Connect", strength: "strong", key: "uplay://launch" });
    expect(catalog.resolve({ urls: ["https://vimeo.com"] })).toBeNull();
    expect(
      validateDataset(
        { ids: dataset.ids, sources: { url: [{ id: "Google.YouTube", url: "https://youtube.com", ...provenance }, { id: "Ubisoft.Connect", url: "http://www.YouTube.com/", ...provenance }] } },
        { today: "2026-11-28" }
      )
    ).toEqual([`url "http://www.YouTube.com/" → "Ubisoft.Connect": already identifies "Google.YouTube"`]);
  });
});
