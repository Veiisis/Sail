/*
 * Jellyfin match: make Silo's series matches agree with a Jellyfin server.
 *
 * Everything here runs in the admin's browser. Jellyfin is only ever read
 * (GET /Items); Silo is read through the admin catalog and changed only by
 * the same "apply match" call the Match Item dialog makes.
 */
import { v2, type V2Result } from "@/api/v2/request";

export const ID_TYPES = ["tvdb", "tmdb", "imdb"] as const;
export type IdType = (typeof ID_TYPES)[number];
export type ProviderIds = Partial<Record<IdType, string>>;

export interface JellyfinSeries {
  name: string;
  year: number | null;
  /** The series folder's name: how a series is recognised in Silo. */
  folder: string;
  ids: ProviderIds;
}

export interface SiloSeries {
  contentId: string;
  title: string;
  year: number | null;
  libraryIds: string[];
  ids: ProviderIds;
  /** Folder names the series' files sit in, season folders removed. */
  folders: string[];
}

export interface MatchCandidate {
  title: string;
  year: number;
  /** The provider IDs to send back to apply this match, exactly as Silo returned them. */
  providerIds: Record<string, string>;
  ids: ProviderIds;
}

export type RowStatus =
  | "ok"
  | "fix"
  | "fixed"
  | "conflict"
  | "no_candidate"
  | "unverified"
  | "jellyfin_has_no_ids"
  | "not_in_silo"
  | "ambiguous"
  | "not_in_jellyfin"
  | "error";

export interface ScanRow {
  key: string;
  status: RowStatus;
  jellyfin: JellyfinSeries | null;
  silo: SiloSeries | null;
  candidate: MatchCandidate | null;
  note: string;
  /** How the two sides were paired: folder, title+year or title. */
  joinedBy: string;
}

export interface ScanProgress {
  phase: "jellyfin" | "silo" | "matching";
  done: number;
  total: number;
}

const SILO_PAGE = 200;
const JELLYFIN_PAGE = 500;
const SEARCH_CONCURRENCY = 3;

// ----------------------------------------------------------------- text helpers

/** Lowercase, no accents, no [tvdbid-123] tags, no (2019), only letters and digits. */
export function normalizeTitle(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[[{(][^\]})]*(?:tmdb|tvdb|imdb)[^\]})]*[\]})]/g, " ")
    .replace(/\(\d{4}\)/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function lastPathPart(path: string | null | undefined): string {
  const parts = (path ?? "").replace(/\\/g, "/").split("/").filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

const SEASON_DIR =
  /^(?:(?:season|series|temporada|saison|staffel|specials?|extras?)\b.*|s\d{1,2})$/i;

/** /tv/Show (2019)/Season 01/ep.mkv gives "Show (2019)". */
export function seriesDirFromFile(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean).slice(0, -1);
  while (parts.length > 1 && SEASON_DIR.test(parts[parts.length - 1] ?? "")) parts.pop();
  return parts[parts.length - 1] ?? "";
}

/** "tmdb_id", "TmdbId" and "tmdb" all become "tmdb"; other providers are dropped. */
export function normalizeProviderIds(raw: Record<string, unknown> | null | undefined): ProviderIds {
  const out: ProviderIds = {};
  for (const [key, value] of Object.entries(raw ?? {})) {
    if (value == null || value === "") continue;
    const type = key.toLowerCase().replace(/_?id$/, "");
    if ((ID_TYPES as readonly string[]).includes(type)) out[type as IdType] = String(value);
  }
  return out;
}

export function formatIds(ids: ProviderIds): string {
  const parts = ID_TYPES.filter((type) => ids[type]).map((type) => `${type} ${ids[type]}`);
  return parts.length > 0 ? parts.join(" · ") : "none";
}

export type IdVerdict = "ok" | "mismatch" | "conflict" | "unknown" | "jellyfin_has_no_ids";

/**
 * "mismatch": every ID type both sides have disagrees. "conflict": some agree
 * and some don't, which is reported and never changed. "unknown": the sides
 * share no ID type, so a provider search is needed to compare them.
 */
export function compareIds(jellyfin: ProviderIds, silo: ProviderIds): IdVerdict {
  const common = ID_TYPES.filter((type) => jellyfin[type] && silo[type]);
  const same = common.filter((type) => jellyfin[type] === silo[type]);
  const different = common.filter((type) => jellyfin[type] !== silo[type]);
  if (different.length > 0 && same.length === 0) return "mismatch";
  if (different.length > 0) return "conflict";
  if (same.length > 0) return "ok";
  if (ID_TYPES.every((type) => !jellyfin[type])) return "jellyfin_has_no_ids";
  return "unknown";
}

// --------------------------------------------------------------------- pairing

export interface SeriesPair {
  jellyfin: JellyfinSeries;
  silo: SiloSeries | null;
  joinedBy: string;
  problem: "not_found" | "ambiguous" | null;
}

/**
 * Pairs each Jellyfin series with its Silo series. The folder name comes
 * first on purpose: a wrongly matched series has the wrong title in Silo, but
 * it still sits in the right folder.
 */
export function pairSeries(
  jellyfin: readonly JellyfinSeries[],
  silo: readonly SiloSeries[],
): { pairs: SeriesPair[]; siloOnly: SiloSeries[] } {
  const byFolder = new Map<string, Set<SiloSeries>>();
  const byTitleYear = new Map<string, Set<SiloSeries>>();
  const byTitle = new Map<string, Set<SiloSeries>>();
  const add = (map: Map<string, Set<SiloSeries>>, key: string, item: SiloSeries) => {
    const set = map.get(key) ?? new Set<SiloSeries>();
    set.add(item);
    map.set(key, set);
  };
  for (const item of silo) {
    for (const folder of item.folders) {
      const key = normalizeTitle(folder);
      if (key) add(byFolder, key, item);
    }
    const title = normalizeTitle(item.title);
    add(byTitleYear, `${title}|${item.year ?? ""}`, item);
    add(byTitle, title, item);
  }

  const used = new Set<SiloSeries>();
  const pairs: SeriesPair[] = [];
  for (const j of jellyfin) {
    const folderKey = normalizeTitle(j.folder);
    const titleKey = normalizeTitle(j.name);
    const tiers: Array<[string, Set<SiloSeries> | undefined]> = [
      ["folder", folderKey ? byFolder.get(folderKey) : undefined],
      ["title+year", byTitleYear.get(`${titleKey}|${j.year ?? ""}`)],
      ["title", byTitle.get(titleKey)],
    ];
    const hit = tiers.find(([, set]) => set && set.size > 0);
    if (!hit) {
      pairs.push({ jellyfin: j, silo: null, joinedBy: "none", problem: "not_found" });
      continue;
    }
    const [how, set] = hit;
    if (set && set.size === 1) {
      const only = [...set][0]!;
      used.add(only);
      pairs.push({ jellyfin: j, silo: only, joinedBy: how, problem: null });
    } else {
      pairs.push({ jellyfin: j, silo: null, joinedBy: how, problem: "ambiguous" });
    }
  }
  return { pairs, siloOnly: silo.filter((item) => !used.has(item)) };
}

// -------------------------------------------------------------------- Jellyfin

export class JellyfinConnectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JellyfinConnectionError";
  }
}

export function normalizeJellyfinUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new JellyfinConnectionError("Enter the Jellyfin address.");
  // A scheme other than http(s) must not be mistaken for a host name.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    throw new JellyfinConnectionError("The Jellyfin address must start with http:// or https://.");
  }
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
  } catch {
    throw new JellyfinConnectionError("That Jellyfin address is not a valid URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new JellyfinConnectionError("The Jellyfin address must start with http:// or https://.");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

interface JellyfinItemsPage {
  Items?: Array<{
    Name?: string;
    ProductionYear?: number;
    Path?: string;
    ProviderIds?: Record<string, string>;
  }>;
  TotalRecordCount?: number;
}

/** Reads every series from Jellyfin. This is the only code that talks to Jellyfin, and it only reads. */
export async function fetchJellyfinSeries(
  baseUrl: string,
  apiKey: string,
  signal?: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<JellyfinSeries[]> {
  const base = normalizeJellyfinUrl(baseUrl);
  if (!apiKey.trim()) throw new JellyfinConnectionError("Enter a Jellyfin API key.");
  const out: JellyfinSeries[] = [];
  let start = 0;
  for (;;) {
    const query = new URLSearchParams({
      IncludeItemTypes: "Series",
      Recursive: "true",
      Fields: "ProviderIds,Path,ProductionYear",
      StartIndex: String(start),
      Limit: String(JELLYFIN_PAGE),
    });
    let response: Response;
    try {
      response = await fetch(`${base}/Items?${query}`, {
        headers: { "X-Emby-Token": apiKey.trim(), Accept: "application/json" },
        credentials: "omit",
        signal,
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      const mixed = window.location.protocol === "https:" && base.startsWith("http:");
      throw new JellyfinConnectionError(
        mixed
          ? "The browser blocked the request: this page is on https but the Jellyfin address is http. Use Jellyfin's https address."
          : "Could not reach Jellyfin from the browser. Check the address, that Jellyfin is running, and that its CORS setting allows this page.",
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new JellyfinConnectionError("Jellyfin refused the API key.");
    }
    if (!response.ok)
      throw new JellyfinConnectionError(`Jellyfin answered HTTP ${response.status}.`);
    const page = (await response.json()) as JellyfinItemsPage;
    const items = page.Items ?? [];
    for (const item of items) {
      out.push({
        name: item.Name ?? "",
        year: item.ProductionYear ?? null,
        folder: lastPathPart(item.Path),
        ids: normalizeProviderIds(item.ProviderIds),
      });
    }
    start += items.length;
    const total = page.TotalRecordCount ?? start;
    onProgress?.(Math.min(start, total), total);
    if (items.length === 0 || start >= total) return out;
  }
}

// ------------------------------------------------------------------------ Silo

type CatalogItem = V2Result<"GET /api/v2/admin/catalog/items">["items"][number];

async function* catalogPages(
  type: "series" | "episode",
  signal?: AbortSignal,
): AsyncGenerator<CatalogItem[]> {
  let cursor: string | undefined;
  for (;;) {
    const page = await v2("GET /api/v2/admin/catalog/items", {
      query: { type, limit: SILO_PAGE, include_file_paths: true, cursor },
      signal,
    });
    yield page.items;
    const next = page.page?.next_cursor;
    if (!page.page?.has_more || !next) return;
    cursor = next;
  }
}

function siloIds(item: CatalogItem): ProviderIds {
  return normalizeProviderIds({
    tvdb: item.tvdb_id,
    tmdb: item.tmdb_id,
    imdb: item.imdb_id,
  });
}

function foldersOf(item: CatalogItem): string[] {
  const folders = new Set<string>();
  for (const version of item.versions) {
    const path = version.file_path ?? "";
    if (/\.\w{2,5}$/.test(path)) folders.add(seriesDirFromFile(path));
  }
  return [...folders].filter(Boolean);
}

/** Every series in Silo with its provider IDs and the folders its files sit in. */
export async function fetchSiloSeries(
  signal?: AbortSignal,
  onProgress?: (done: number) => void,
): Promise<SiloSeries[]> {
  const series = new Map<string, SiloSeries>();
  for await (const items of catalogPages("series", signal)) {
    for (const item of items) {
      series.set(item.content_id, {
        contentId: item.content_id,
        title: item.title,
        year: item.year ?? null,
        libraryIds: item.library_ids,
        ids: siloIds(item),
        folders: foldersOf(item),
      });
    }
    onProgress?.(series.size);
  }

  // Series rows may carry no file paths; the episodes always do.
  const missing = new Set(
    [...series.values()].filter((s) => s.folders.length === 0).map((s) => s.contentId),
  );
  if (missing.size > 0) {
    const found = new Map<string, Set<string>>();
    for await (const items of catalogPages("episode", signal)) {
      for (const episode of items) {
        if (!episode.series_id || !missing.has(episode.series_id)) continue;
        const set = found.get(episode.series_id) ?? new Set<string>();
        for (const folder of foldersOf(episode)) set.add(folder);
        found.set(episode.series_id, set);
      }
    }
    for (const [id, folders] of found) {
      const entry = series.get(id);
      if (entry) entry.folders = [...folders];
    }
  }
  return [...series.values()];
}

/** The library to search and match in: only needed when a series sits in more than one. */
function libraryFor(series: SiloSeries): string | undefined {
  return series.libraryIds.length > 1 ? series.libraryIds[0] : undefined;
}

/** Asks Silo's providers for the show Jellyfin has. A movie with the same TMDB ID is never picked. */
export async function findCandidate(
  series: SiloSeries,
  jellyfin: ProviderIds,
  signal?: AbortSignal,
): Promise<MatchCandidate | null> {
  for (const type of ID_TYPES) {
    const id = jellyfin[type];
    if (!id) continue;
    const idBody =
      type === "tvdb" ? { tvdb_id: id } : type === "tmdb" ? { tmdb_id: id } : { imdb_id: id };
    const result = await v2("POST /api/v2/admin/items/{id}/match/search", {
      path: { id: series.contentId },
      body: { ...idBody, limit: 10, library_id: libraryFor(series) },
      retryAuthentication: false,
      signal,
    });
    for (const candidate of result.candidates) {
      if (/movie/i.test(candidate.content_type)) continue;
      const ids = normalizeProviderIds(candidate.provider_ids);
      if (ids[type] === id) {
        return {
          title: candidate.title,
          year: candidate.year,
          providerIds: candidate.provider_ids,
          ids,
        };
      }
    }
  }
  return null;
}

/** Applies a match: the same call as Match Item > Apply Match. Returns the item's content ID afterwards. */
export async function applyCandidate(
  series: SiloSeries,
  candidate: MatchCandidate,
): Promise<{ contentId: string; updated: boolean }> {
  // No abort signal: a cancelled write is one whose outcome nobody knows.
  const result = await v2("POST /api/v2/admin/items/{id}/match/apply", {
    path: { id: series.contentId },
    body: { provider_ids: candidate.providerIds, library_id: libraryFor(series) },
    retryAuthentication: false,
  });
  return { contentId: result.content_id, updated: result.updated };
}

// ------------------------------------------------------------------------ scan

async function mapPool<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>) {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]!;
      await work(item);
    }
  });
  await Promise.all(runners);
}

function isAuthRefusal(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 401 || status === 403;
}

export function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "The request failed.";
}

export interface ScanOptions {
  jellyfinUrl: string;
  jellyfinKey: string;
  signal?: AbortSignal;
  onProgress?: (progress: ScanProgress) => void;
}

/** Reads both servers and works out what would change. Nothing is written anywhere. */
export async function scanSeries(options: ScanOptions): Promise<ScanRow[]> {
  const { signal, onProgress } = options;
  onProgress?.({ phase: "jellyfin", done: 0, total: 0 });
  const jellyfin = await fetchJellyfinSeries(
    options.jellyfinUrl,
    options.jellyfinKey,
    signal,
    (done, total) => onProgress?.({ phase: "jellyfin", done, total }),
  );
  onProgress?.({ phase: "silo", done: 0, total: 0 });
  const silo = await fetchSiloSeries(signal, (done) =>
    onProgress?.({ phase: "silo", done, total: done }),
  );

  const { pairs, siloOnly } = pairSeries(jellyfin, silo);
  const rows: ScanRow[] = [];
  const searches: Array<{ row: ScanRow; verdict: IdVerdict }> = [];

  pairs.forEach((pair, index) => {
    const base = {
      key: `jf-${index}`,
      jellyfin: pair.jellyfin,
      silo: pair.silo,
      candidate: null,
      note: "",
      joinedBy: pair.joinedBy,
    };
    if (!pair.silo) {
      rows.push({ ...base, status: pair.problem === "ambiguous" ? "ambiguous" : "not_in_silo" });
      return;
    }
    let verdict = compareIds(pair.jellyfin.ids, pair.silo.ids);
    // A Silo series with no provider ID at all is unmatched: it takes whatever
    // Jellyfin has, the same as a wrong match does.
    const siloHasNoIds = ID_TYPES.every((type) => !pair.silo?.ids[type]);
    if (verdict === "unknown" && siloHasNoIds) verdict = "mismatch";
    if (verdict === "mismatch" || verdict === "unknown") {
      const row: ScanRow = { ...base, status: "unverified" };
      rows.push(row);
      searches.push({ row, verdict });
      return;
    }
    rows.push({ ...base, status: verdict === "ok" ? "ok" : verdict });
  });

  let done = 0;
  onProgress?.({ phase: "matching", done, total: searches.length });
  await mapPool(searches, SEARCH_CONCURRENCY, async ({ row, verdict }) => {
    signal?.throwIfAborted();
    const { jellyfin: jf, silo: sl } = row;
    try {
      const candidate = jf && sl ? await findCandidate(sl, jf.ids, signal) : null;
      if (!candidate || !sl) {
        row.status = verdict === "mismatch" ? "no_candidate" : "unverified";
      } else if (verdict === "mismatch") {
        row.status = "fix";
        row.candidate = candidate;
      } else {
        // The IDs had nothing in common, so the search is what tells the sides apart.
        const after = compareIds(candidate.ids, sl.ids);
        row.status =
          after === "ok"
            ? "ok"
            : after === "mismatch"
              ? "fix"
              : after === "conflict"
                ? "conflict"
                : "unverified";
        if (row.status === "fix") row.candidate = candidate;
      }
    } catch (error) {
      if (isAuthRefusal(error)) throw error;
      if (signal?.aborted) throw error;
      row.status = "error";
      row.note = errorText(error);
    }
    done += 1;
    onProgress?.({ phase: "matching", done, total: searches.length });
  });

  for (const item of siloOnly) {
    rows.push({
      key: `silo-${item.contentId}`,
      status: "not_in_jellyfin",
      jellyfin: null,
      silo: item,
      candidate: null,
      note: "",
      joinedBy: "",
    });
  }
  return rows;
}
