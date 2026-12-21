/*
 * Shared fixtures for the Jellyfin match tests: a small Jellyfin library, the
 * same shows as Silo has them (some wrongly matched), and a stand-in for the
 * admin catalog and match endpoints.
 */

import { vi } from "vitest";

/**
 * The one stand-in for Silo's request function that every Jellyfin match test
 * file uses. A worker runs several test files and reuses the modules they
 * share, so a mock made fresh in each file would leave the lib calling the
 * first file's mock. This module is shared too, so its function is the one
 * every file sees. Install it with
 * `vi.mock("@/api/v2/request", async () => (await import("...test-support")).mockSiloRequest())`.
 */
export const siloV2 = vi.fn();

export async function mockSiloRequest() {
  const actual = await vi.importActual<typeof import("@/api/v2/request")>("@/api/v2/request");
  return { ...actual, v2: siloV2 };
}

export const JELLYFIN_ITEMS = [
  {
    Name: "Breaking Bad",
    ProductionYear: 2008,
    Path: "/media/tv/Breaking Bad (2008)",
    ProviderIds: { Tvdb: "81189", Tmdb: "1396", Imdb: "tt0903747" },
  },
  {
    Name: "Avatar: The Last Airbender",
    ProductionYear: 2005,
    Path: "/media/tv/Avatar The Last Airbender (2005) [tvdbid-79168]",
    ProviderIds: { Tvdb: "79168", Tmdb: "246" },
  },
  { Name: "Dark", ProductionYear: 2017, Path: "/media/tv/Dark/", ProviderIds: { Tvdb: "334824" } },
  { Name: "Fate", ProductionYear: 2020, Path: "/media/tv/Fate", ProviderIds: { Tvdb: "111" } },
  {
    Name: "Missing Show",
    ProductionYear: 2001,
    Path: "/media/tv/Missing Show",
    ProviderIds: { Tvdb: "5" },
  },
  {
    Name: "Conflict Show",
    ProductionYear: 2010,
    Path: "/media/tv/Conflict Show",
    ProviderIds: { Tvdb: "77", Tmdb: "88" },
  },
  { Name: "No Ids", ProductionYear: 1999, Path: "/media/tv/No Ids", ProviderIds: {} },
  {
    Name: "Movie Trap",
    ProductionYear: 2015,
    Path: "/media/tv/Movie Trap",
    ProviderIds: { Tmdb: "500" },
  },
];

interface SiloFixture {
  id: string;
  title: string;
  year: number;
  ids: { tvdb_id?: string; tmdb_id?: string; imdb_id?: string };
  libraries: string[];
  folder: string;
}

// Silo mounts the media somewhere else than Jellyfin does (/data/shows), so only
// the folder names agree.
export const SILO_SERIES: SiloFixture[] = [
  {
    id: "s1",
    title: "Breaking Bad",
    year: 2008,
    ids: { tvdb_id: "81189", tmdb_id: "1396", imdb_id: "tt0903747" },
    libraries: ["L1"],
    folder: "Breaking Bad (2008)",
  },
  {
    id: "s2",
    title: "Avatar",
    year: 2009,
    ids: { tmdb_id: "19995", tvdb_id: "999" },
    libraries: ["L1"],
    folder: "Avatar The Last Airbender (2005) [tvdbid-79168]",
  },
  {
    id: "s3",
    title: "Dark",
    year: 2017,
    ids: { tmdb_id: "70523" },
    libraries: ["L1"],
    folder: "Dark",
  },
  { id: "s4", title: "Fate", year: 2020, ids: {}, libraries: ["L1", "L2"], folder: "Fate" },
  {
    id: "s6",
    title: "Conflict Show",
    year: 2010,
    ids: { tvdb_id: "77", tmdb_id: "999" },
    libraries: ["L1"],
    folder: "Conflict Show",
  },
  {
    id: "s7",
    title: "No Ids",
    year: 1999,
    ids: { tvdb_id: "1" },
    libraries: ["L1"],
    folder: "No Ids",
  },
  {
    id: "s8",
    title: "Extra Series",
    year: 2012,
    ids: { tvdb_id: "42" },
    libraries: ["L1"],
    folder: "Extra Series",
  },
  {
    id: "s9",
    title: "Wrong Thing",
    year: 2014,
    ids: { tmdb_id: "501" },
    libraries: ["L1"],
    folder: "Movie Trap",
  },
];

const AVATAR = {
  title: "Avatar: The Last Airbender",
  year: 2005,
  content_type: "series",
  provider_ids: { tvdb: "79168", tmdb: "246", imdb: "tt0417299" },
};

const SEARCH_ANSWERS: Record<string, unknown[]> = {
  "tvdb:79168": [AVATAR],
  "tvdb:334824": [
    {
      title: "Dark",
      year: 2017,
      content_type: "series",
      provider_ids: { tvdb: "334824", tmdb: "70523" },
    },
  ],
  // Providers may name the keys tvdb_id / tmdb_id; both spellings are handled.
  "tvdb:111": [
    {
      title: "Fate",
      year: 2020,
      content_type: "series",
      provider_ids: { tvdb_id: "111", tmdb_id: "2222" },
    },
  ],
  "tmdb:500": [
    { title: "Movie Decoy", year: 1990, content_type: "movie", provider_ids: { tmdb: "500" } },
    {
      title: "Movie Trap",
      year: 2015,
      content_type: "series",
      provider_ids: { tmdb: "500", tvdb: "6000" },
    },
  ],
};

export interface Recorded {
  op: string;
  options: {
    path?: { id: string };
    query?: Record<string, unknown>;
    body?: Record<string, unknown>;
  };
}

export interface SiloMock {
  calls: Recorded[];
  applies: () => Recorded[];
  /** Make the next apply calls fail with this message. */
  failApplyWith: string | null;
  handler: (op: string, options: Recorded["options"]) => Promise<unknown>;
}

function page(rows: unknown[], cursor: string | undefined, size: number) {
  const start = Number(cursor ?? 0);
  const more = start + size < rows.length;
  return {
    items: rows.slice(start, start + size),
    page: { has_more: more, next_cursor: more ? String(start + size) : "" },
  };
}

export function createSiloMock(): SiloMock {
  const mock: SiloMock = {
    calls: [],
    applies: () => mock.calls.filter((c) => c.op === "POST /api/v2/admin/items/{id}/match/apply"),
    failApplyWith: null,
    handler: async (op, options) => {
      mock.calls.push({ op, options });
      if (op === "GET /api/v2/admin/catalog/items") {
        const cursor = options.query?.cursor as string | undefined;
        if (options.query?.type === "series") {
          // Series rows carry no file paths, so the episodes have to be read.
          const rows = SILO_SERIES.map((s) => ({
            content_id: s.id,
            type: "series",
            title: s.title,
            year: s.year,
            library_ids: s.libraries,
            added_at: "2026-01-01T00:00:00Z",
            versions: [],
            ...s.ids,
          }));
          return page(rows, cursor, 3); // small pages exercise the cursor
        }
        const episodes = SILO_SERIES.flatMap((s) => {
          const files = [`/data/shows/${s.folder}/Season 01/ep1.mkv`];
          if (s.title === "Dark") files.push("/data/shows/Dark/Specials/sp1.mkv");
          return files.map((file_path, index) => ({
            content_id: `${s.id}-e${index}`,
            type: "episode",
            title: "ep",
            series_id: s.id,
            library_ids: s.libraries,
            added_at: "2026-01-01T00:00:00Z",
            versions: [{ file_path, file_id: `${s.id}-f${index}` }],
          }));
        });
        return page(episodes, cursor, 4);
      }
      if (op === "POST /api/v2/admin/items/{id}/match/search") {
        const body = options.body ?? {};
        for (const type of ["tvdb", "tmdb", "imdb"]) {
          const id = body[`${type}_id`];
          if (id) return { candidates: SEARCH_ANSWERS[`${type}:${id}`] ?? [], truncated: false };
        }
        throw new Error("search without an id");
      }
      if (op === "POST /api/v2/admin/items/{id}/match/apply") {
        if (mock.failApplyWith) throw new Error(mock.failApplyWith);
        return { content_id: options.path?.id, updated: true };
      }
      throw new Error(`unexpected operation ${op}`);
    },
  };
  return mock;
}

/** A stand-in for fetch that answers Jellyfin's /Items and records every request. */
export function createJellyfinFetch(
  options: { key?: string; items?: unknown[]; status?: number } = {},
) {
  const requests: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
  const items = options.items ?? JELLYFIN_ITEMS;
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    requests.push({ url, method: init?.method ?? "GET", headers });
    if (options.status && options.status !== 200)
      return new Response("{}", { status: options.status });
    if (headers["X-Emby-Token"] !== (options.key ?? "jfkey"))
      return new Response("{}", { status: 401 });
    const query = new URL(url).searchParams;
    const start = Number(query.get("StartIndex") ?? 0);
    const limit = Number(query.get("Limit") ?? 500);
    // A page of 3 makes the StartIndex paging do real work.
    const size = Math.min(limit, 3);
    return new Response(
      JSON.stringify({ Items: items.slice(start, start + size), TotalRecordCount: items.length }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  return { requests, impl };
}
