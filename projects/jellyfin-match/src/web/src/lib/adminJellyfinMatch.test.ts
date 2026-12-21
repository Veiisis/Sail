// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { v2 } from "@/api/v2/request";
import {
  applyCandidate,
  compareIds,
  formatIds,
  normalizeJellyfinUrl,
  normalizeProviderIds,
  normalizeTitle,
  pairSeries,
  scanSeries,
  seriesDirFromFile,
  type JellyfinSeries,
  type ScanRow,
  type SiloSeries,
} from "./adminJellyfinMatch";
import {
  createJellyfinFetch,
  createSiloMock,
  type SiloMock,
} from "./adminJellyfinMatch.test-support";

// The same stand-in for every file that loads the lib: a worker reuses the lib module
// across test files, so a fresh mock per file would leave the lib calling an old one.
vi.mock("@/api/v2/request", async () =>
  (await import("./adminJellyfinMatch.test-support")).mockSiloRequest(),
);

describe("title and path helpers", () => {
  it("finds the series folder above season folders", () => {
    expect(seriesDirFromFile("/data/shows/Show (2019)/Season 01/ep.mkv")).toBe("Show (2019)");
    expect(seriesDirFromFile("/data/shows/Show/Specials/ep.mkv")).toBe("Show");
    expect(seriesDirFromFile("/data/shows/Show/S02/ep.mkv")).toBe("Show");
    expect(seriesDirFromFile("D:\\TV\\Show\\Temporada 2\\ep.mkv")).toBe("Show");
    expect(seriesDirFromFile("/data/shows/Show/ep.mkv")).toBe("Show");
  });

  it("ignores ID tags, years, accents and punctuation when comparing names", () => {
    expect(normalizeTitle("Avatar The Last Airbender (2005) [tvdbid-79168]")).toBe(
      "avatar the last airbender",
    );
    expect(normalizeTitle("Amélie")).toBe("amelie");
    expect(normalizeTitle("Marvel's Agents of S.H.I.E.L.D.")).toBe(
      "marvel s agents of s h i e l d",
    );
  });

  it("reads provider IDs under any key spelling and drops other providers", () => {
    expect(
      normalizeProviderIds({
        tmdb_id: "1",
        TvdbId: "2",
        imdb: "tt3",
        Zap2It: "9",
        tvdb_x: "7",
        empty: "",
      }),
    ).toEqual({ tmdb: "1", tvdb: "2", imdb: "tt3" });
    expect(formatIds({ tvdb: "1", imdb: "tt2" })).toBe("tvdb 1 · imdb tt2");
    expect(formatIds({})).toBe("none");
  });

  it("accepts addresses with or without a scheme and rejects other schemes", () => {
    expect(normalizeJellyfinUrl("192.0.2.10:8096/")).toBe("http://192.0.2.10:8096");
    expect(normalizeJellyfinUrl(" https://mkv.example.org/jelly/ ")).toBe(
      "https://mkv.example.org/jelly",
    );
    expect(() => normalizeJellyfinUrl("ftp://x")).toThrow(/http/);
    expect(() => normalizeJellyfinUrl("")).toThrow(/address/);
  });
});

describe("compareIds", () => {
  it("separates agreement, disagreement, partial conflicts and nothing in common", () => {
    expect(compareIds({ tvdb: "1" }, { tvdb: "1", tmdb: "2" })).toBe("ok");
    expect(compareIds({ tvdb: "1" }, { tvdb: "2" })).toBe("mismatch");
    expect(compareIds({ tvdb: "1", tmdb: "5" }, { tvdb: "1", tmdb: "6" })).toBe("conflict");
    expect(compareIds({ tvdb: "1" }, { tmdb: "6" })).toBe("unknown");
    expect(compareIds({}, { tmdb: "6" })).toBe("jellyfin_has_no_ids");
  });
});

describe("pairSeries", () => {
  const jf = (name: string, folder: string, year: number | null = 2000): JellyfinSeries => ({
    name,
    year,
    folder,
    ids: {},
  });
  const silo = (title: string, folders: string[], year: number | null = 2000): SiloSeries => ({
    contentId: title,
    title,
    year,
    libraryIds: ["L1"],
    ids: {},
    folders,
  });

  it("pairs by folder even when Silo has the wrong title", () => {
    const { pairs, siloOnly } = pairSeries(
      [jf("Avatar: The Last Airbender", "Avatar The Last Airbender (2005)")],
      [silo("Avatar", ["Avatar The Last Airbender (2005)"])],
    );
    expect(pairs[0]).toMatchObject({ joinedBy: "folder", problem: null });
    expect(pairs[0]?.silo?.title).toBe("Avatar");
    expect(siloOnly).toEqual([]);
  });

  it("falls back to title and year, then title alone", () => {
    expect(
      pairSeries([jf("Dark", "X", 2017)], [silo("Dark", ["Y"], 2017)]).pairs[0]?.joinedBy,
    ).toBe("title+year");
    expect(
      pairSeries([jf("Dark", "X", 2017)], [silo("Dark", ["Y"], 1999)]).pairs[0]?.joinedBy,
    ).toBe("title");
  });

  it("reports an ambiguous or missing pair instead of guessing", () => {
    const two = pairSeries([jf("Dark", "Dark")], [silo("A", ["Dark"]), silo("B", ["Dark"])]);
    expect(two.pairs[0]).toMatchObject({ silo: null, problem: "ambiguous" });
    expect(two.siloOnly).toHaveLength(2);
    expect(pairSeries([jf("Nope", "Nope")], [silo("Dark", ["Dark"])]).pairs[0]?.problem).toBe(
      "not_found",
    );
  });
});

describe("scanSeries", () => {
  let silo: SiloMock;
  let jellyfin: ReturnType<typeof createJellyfinFetch>;

  beforeEach(() => {
    silo = createSiloMock();
    jellyfin = createJellyfinFetch();
    vi.mocked(v2).mockImplementation(((op: string, options: never) =>
      silo.handler(op, options)) as never);
    vi.stubGlobal("fetch", vi.fn(jellyfin.impl));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(v2).mockReset();
  });

  const scan = () => scanSeries({ jellyfinUrl: "http://jelly.test:8096", jellyfinKey: "jfkey" });
  const byName = (rows: ScanRow[]) =>
    new Map(rows.map((row) => [row.jellyfin?.name ?? row.silo?.title ?? "", row]));

  it("classifies every series and changes nothing", async () => {
    const rows = byName(await scan());
    const status = (name: string) => rows.get(name)?.status;

    expect(status("Breaking Bad")).toBe("ok");
    expect(status("Avatar: The Last Airbender")).toBe("fix");
    expect(rows.get("Avatar: The Last Airbender")).toMatchObject({
      joinedBy: "folder",
      silo: { title: "Avatar" },
      candidate: { title: "Avatar: The Last Airbender", year: 2005 },
    });
    expect(status("Dark")).toBe("ok"); // no ID type in common: the search proves it
    expect(status("Fate")).toBe("fix"); // Silo had no IDs at all
    expect(status("Conflict Show")).toBe("conflict");
    expect(status("No Ids")).toBe("jellyfin_has_no_ids");
    expect(status("Missing Show")).toBe("not_in_silo");
    expect(status("Extra Series")).toBe("not_in_jellyfin");
    expect(rows.get("Movie Trap")).toMatchObject({
      status: "fix",
      candidate: { title: "Movie Trap", year: 2015 },
    });

    expect(silo.applies()).toEqual([]);
  });

  it("only ever reads Jellyfin, pages through it, and sends the key as a header", async () => {
    await scan();
    expect(jellyfin.requests.length).toBeGreaterThan(1); // 8 series, 3 per page
    for (const request of jellyfin.requests) {
      expect(request.method).toBe("GET");
      expect(request.url).toMatch(/^http:\/\/jelly\.test:8096\/Items\?/);
      expect(request.url).not.toContain("jfkey");
      expect(request.headers["X-Emby-Token"]).toBe("jfkey");
    }
  });

  it("searches in the series' library only when it sits in several", async () => {
    await scan();
    const searches = silo.calls.filter(
      (c) => c.op === "POST /api/v2/admin/items/{id}/match/search",
    );
    const fate = searches.find((c) => c.options.path?.id === "s4");
    const avatar = searches.find((c) => c.options.path?.id === "s2");
    expect(fate?.options.body).toMatchObject({ tvdb_id: "111", library_id: "L1" });
    expect(avatar?.options.body?.library_id).toBeUndefined();
  });

  it("falls back to episode paths when series rows carry none", async () => {
    await scan();
    const episodeReads = silo.calls.filter((c) => c.options.query?.type === "episode");
    expect(episodeReads.length).toBeGreaterThan(1);
    expect(episodeReads[0]?.options.query).toMatchObject({ include_file_paths: true });
  });

  it("reports a per-series search failure without stopping the scan", async () => {
    const original = silo.handler;
    silo.handler = async (op, options) => {
      if (op.endsWith("/match/search") && options.path?.id === "s3")
        throw new Error("provider down");
      return original(op, options);
    };
    const rows = byName(await scan());
    expect(rows.get("Dark")).toMatchObject({ status: "error", note: "provider down" });
    expect(rows.get("Fate")?.status).toBe("fix");
  });

  it("stops when Silo refuses the admin request", async () => {
    const original = silo.handler;
    silo.handler = async (op, options) => {
      if (op.endsWith("/match/search"))
        throw Object.assign(new Error("forbidden"), { status: 403 });
      return original(op, options);
    };
    await expect(scan()).rejects.toThrow("forbidden");
  });

  it("explains a refused Jellyfin key and an unreachable Jellyfin", async () => {
    await expect(
      scanSeries({ jellyfinUrl: "http://jelly.test:8096", jellyfinKey: "wrong" }),
    ).rejects.toThrow(/refused the API key/);

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(scan()).rejects.toThrow(/Could not reach Jellyfin/);
  });
});

describe("applyCandidate", () => {
  afterEach(() => vi.mocked(v2).mockReset());

  const series = (libraries: string[]): SiloSeries => ({
    contentId: "s2",
    title: "Avatar",
    year: 2009,
    libraryIds: libraries,
    ids: {},
    folders: [],
  });
  const candidate = {
    title: "Avatar: The Last Airbender",
    year: 2005,
    providerIds: { tvdb: "79168", tmdb_id: "246" },
    ids: { tvdb: "79168", tmdb: "246" },
  };

  it("sends the provider IDs exactly as Silo returned them and returns the new content ID", async () => {
    vi.mocked(v2).mockResolvedValue({ content_id: "s2-new", updated: true } as never);
    const result = await applyCandidate(series(["L1", "L2"]), candidate);
    expect(result).toEqual({ contentId: "s2-new", updated: true });
    expect(v2).toHaveBeenCalledWith(
      "POST /api/v2/admin/items/{id}/match/apply",
      expect.objectContaining({
        path: { id: "s2" },
        body: { provider_ids: { tvdb: "79168", tmdb_id: "246" }, library_id: "L1" },
        retryAuthentication: false,
      }),
    );
  });

  it("never attaches an abort signal to the write", async () => {
    vi.mocked(v2).mockResolvedValue({ content_id: "s2", updated: true } as never);
    await applyCandidate(series(["L1"]), candidate);
    const options = vi.mocked(v2).mock.calls[0]?.[1] as {
      signal?: unknown;
      body?: { library_id?: string };
    };
    expect(options.signal).toBeUndefined();
    expect(options.body?.library_id).toBeUndefined();
  });
});
