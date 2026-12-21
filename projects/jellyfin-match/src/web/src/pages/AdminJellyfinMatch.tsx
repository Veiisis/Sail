/* eslint-disable formatjs/no-literal-string-in-jsx --
   English-only admin page kept out of the shared translation catalog. */
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeftRight, Check, Loader2, ScanSearch } from "lucide-react";

import { PageHeader } from "@/components/page/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  applyCandidate,
  errorText,
  formatIds,
  scanSeries,
  type RowStatus,
  type ScanProgress,
  type ScanRow,
} from "@/lib/adminJellyfinMatch";

const URL_STORAGE_KEY = "silo.admin.jellyfinMatch.url";
const KEY_STORAGE_KEY = "silo.admin.jellyfinMatch.key";

// Browser storage can be missing or throw (private windows, blocked site data).
function readStorage(storage: "local" | "session", name: string): string {
  try {
    return (storage === "local" ? window.localStorage : window.sessionStorage).getItem(name) ?? "";
  } catch {
    return "";
  }
}

function writeStorage(storage: "local" | "session", name: string, value: string) {
  try {
    (storage === "local" ? window.localStorage : window.sessionStorage).setItem(name, value);
  } catch {
    // Nothing to do: the page works without remembering.
  }
}

function defaultJellyfinUrl(): string {
  return `${window.location.protocol}//${window.location.hostname}:8096`;
}

const STATUS_LABEL: Record<RowStatus, string> = {
  ok: "Matches",
  fix: "Needs fix",
  fixed: "Fixed",
  conflict: "IDs partly differ",
  no_candidate: "No match found",
  unverified: "Can't verify",
  jellyfin_has_no_ids: "No IDs in Jellyfin",
  not_in_silo: "Not in Silo",
  ambiguous: "Several in Silo",
  not_in_jellyfin: "Only in Silo",
  error: "Error",
};

const STATUS_HELP: Partial<Record<RowStatus, string>> = {
  conflict: "Some IDs agree and some don't. Left alone: check it by hand.",
  no_candidate: "Silo's providers didn't return Jellyfin's show. Check the ID in Jellyfin.",
  unverified: "The two sides share no ID type and the search couldn't tell them apart.",
  jellyfin_has_no_ids: "Jellyfin has no TVDB, TMDB or IMDb ID for this series.",
  not_in_silo: "No Silo series with this folder or title.",
  ambiguous: "More than one Silo series fits. Left alone.",
};

function badgeVariant(status: RowStatus): "default" | "secondary" | "destructive" | "outline" {
  if (status === "fix") return "default";
  if (status === "fixed") return "secondary";
  if (status === "error" || status === "no_candidate") return "destructive";
  return "outline";
}

function phaseText(progress: ScanProgress | null): string {
  if (!progress) return "Starting";
  if (progress.phase === "jellyfin") {
    return progress.total > 0
      ? `Reading Jellyfin: ${progress.done} of ${progress.total} series`
      : "Reading Jellyfin";
  }
  if (progress.phase === "silo") {
    return progress.done > 0 ? `Reading Silo: ${progress.done} series` : "Reading Silo";
  }
  return `Checking matches: ${progress.done} of ${progress.total}`;
}

function progressValue(progress: ScanProgress | null): number {
  if (!progress) return 0;
  if (progress.phase === "jellyfin")
    return progress.total ? (progress.done / progress.total) * 33 : 0;
  if (progress.phase === "silo") return 33 + (progress.done > 0 ? 17 : 0);
  return 50 + (progress.total ? (progress.done / progress.total) * 50 : 50);
}

function SeriesCell({
  title,
  year,
  detail,
  ids,
}: {
  title: string;
  year: number | null;
  detail?: string;
  ids?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="font-medium break-words">
        {title}
        {year ? <span className="text-muted-foreground font-normal"> ({year})</span> : null}
      </div>
      {ids ? <div className="text-muted-foreground text-xs">{ids}</div> : null}
      {detail ? <div className="text-muted-foreground text-xs break-all">{detail}</div> : null}
    </div>
  );
}

export default function AdminJellyfinMatch() {
  const [url, setUrl] = useState(
    () => readStorage("local", URL_STORAGE_KEY) || defaultJellyfinUrl(),
  );
  const [apiKey, setApiKey] = useState(() => readStorage("session", KEY_STORAGE_KEY));
  const [phase, setPhase] = useState<"idle" | "scanning" | "ready">("idle");
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [rows, setRows] = useState<ScanRow[]>([]);
  const [error, setError] = useState("");
  const [showMatching, setShowMatching] = useState(false);
  const [applying, setApplying] = useState<ReadonlySet<string>>(new Set());
  const [bulk, setBulk] = useState<{ done: number; total: number; failed: number } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const bulkRunningRef = useRef(false);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const updateRow = (key: string, patch: Partial<ScanRow>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  async function scan() {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setPhase("scanning");
    setError("");
    setBulk(null);
    setRows([]);
    setProgress(null);
    try {
      const result = await scanSeries({
        jellyfinUrl: url,
        jellyfinKey: apiKey,
        signal: controller.signal,
        onProgress: (next) => {
          if (!controller.signal.aborted) setProgress(next);
        },
      });
      if (controller.signal.aborted) return;
      writeStorage("local", URL_STORAGE_KEY, url.trim());
      writeStorage("session", KEY_STORAGE_KEY, apiKey.trim());
      setRows(result);
      setPhase("ready");
    } catch (scanError) {
      if (controller.signal.aborted) return;
      setError(errorText(scanError));
      setPhase("idle");
    }
  }

  function cancelScan() {
    controllerRef.current?.abort();
    setPhase("idle");
  }

  async function fixOne(row: ScanRow): Promise<boolean> {
    if (!row.silo || !row.candidate) return false;
    setApplying((current) => new Set(current).add(row.key));
    try {
      const result = await applyCandidate(row.silo, row.candidate);
      updateRow(row.key, {
        status: "fixed",
        silo: { ...row.silo, contentId: result.contentId },
        note: result.updated ? "" : "Silo reported nothing to change.",
      });
      return true;
    } catch (applyError) {
      updateRow(row.key, { status: "error", note: errorText(applyError) });
      return false;
    } finally {
      setApplying((current) => {
        const next = new Set(current);
        next.delete(row.key);
        return next;
      });
    }
  }

  async function fixAll() {
    if (bulkRunningRef.current) return;
    bulkRunningRef.current = true;
    setConfirmOpen(false);
    const queue = rows.filter((row) => row.status === "fix" && row.candidate);
    setBulk({ done: 0, total: queue.length, failed: 0 });
    let failed = 0;
    for (const [index, row] of queue.entries()) {
      if (!(await fixOne(row))) failed += 1;
      setBulk({ done: index + 1, total: queue.length, failed });
    }
    bulkRunningRef.current = false;
  }

  const counts = useMemo(() => {
    const result = new Map<RowStatus, number>();
    for (const row of rows) result.set(row.status, (result.get(row.status) ?? 0) + 1);
    return result;
  }, [rows]);
  const fixable = counts.get("fix") ?? 0;
  const visibleRows = showMatching ? rows : rows.filter((row) => row.status !== "ok");
  const bulkRunning = bulk !== null && bulk.done < bulk.total;
  const scanning = phase === "scanning";

  return (
    <div className="space-y-6 pb-4 sm:pb-6">
      <PageHeader
        title="Jellyfin match"
        subtitle="Make Silo's series matches agree with Jellyfin's. A scan only compares and changes nothing."
      />

      <section className="space-y-4" aria-labelledby="jf-connection">
        <h2 id="jf-connection" className="text-base font-semibold">
          Connect to Jellyfin
        </h2>
        <form
          className="grid max-w-3xl gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!scanning) void scan();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="jf-url">Jellyfin address</Label>
            <Input
              id="jf-url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="http://192.0.2.10:8096"
              autoComplete="off"
              spellCheck={false}
              disabled={scanning}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="jf-key">Jellyfin API key</Label>
            <Input
              id="jf-key"
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder="Dashboard › API Keys"
              autoComplete="off"
              spellCheck={false}
              disabled={scanning}
            />
          </div>
          <p className="text-muted-foreground text-sm sm:col-span-2">
            Jellyfin is only read. The key stays in this browser tab and is never sent to Silo. The
            address must be reachable from this browser.
          </p>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <Button
              type="submit"
              disabled={scanning || bulkRunning || !url.trim() || !apiKey.trim()}
            >
              {scanning ? (
                <Loader2 data-icon="inline-start" className="animate-spin" />
              ) : (
                <ScanSearch data-icon="inline-start" />
              )}
              {phase === "ready" ? "Scan again" : "Scan"}
            </Button>
            {scanning ? (
              <Button type="button" variant="outline" onClick={cancelScan}>
                Cancel
              </Button>
            ) : null}
          </div>
        </form>
        {scanning ? (
          <div className="max-w-3xl space-y-2" role="status">
            <Progress value={progressValue(progress)} />
            <p className="text-muted-foreground text-sm">{phaseText(progress)}</p>
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="text-destructive flex max-w-3xl items-start gap-2 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            {error}
          </p>
        ) : null}
      </section>

      {phase === "ready" ? (
        <section className="space-y-4" aria-labelledby="jf-results">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="jf-results" className="text-base font-semibold">
              Results
            </h2>
            <Button
              disabled={fixable === 0 || bulkRunning || applying.size > 0}
              onClick={() => setConfirmOpen(true)}
            >
              <ArrowLeftRight data-icon="inline-start" />
              {fixable > 0 ? `Fix all (${fixable})` : "Nothing to fix"}
            </Button>
          </div>

          <div className="flex flex-wrap gap-2" aria-label="Summary">
            {[...counts.entries()].map(([status, count]) => (
              <Badge key={status} variant={badgeVariant(status)}>
                {STATUS_LABEL[status]}: {count}
              </Badge>
            ))}
          </div>

          {bulk ? (
            <p role="status" className="text-sm">
              {bulkRunning
                ? `Fixing ${bulk.done + 1} of ${bulk.total}…`
                : `Done: ${bulk.total - bulk.failed} fixed, ${bulk.failed} failed.`}
            </p>
          ) : null}

          <div className="flex items-center gap-2">
            <Checkbox
              id="jf-show-matching"
              checked={showMatching}
              onCheckedChange={(checked) => setShowMatching(checked === true)}
            />
            <Label htmlFor="jf-show-matching">Also show series that already match</Label>
          </div>

          {visibleRows.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {rows.length === 0
                ? "Jellyfin has no series."
                : "Every series already matches. Nothing to do."}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Status</TableHead>
                    <TableHead>Jellyfin</TableHead>
                    <TableHead>Silo now</TableHead>
                    <TableHead>Will become</TableHead>
                    <TableHead className="text-end">
                      <span className="sr-only">Action</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleRows.map((row) => {
                    const busy = applying.has(row.key);
                    const canFix =
                      row.candidate !== null && (row.status === "fix" || row.status === "error");
                    return (
                      <TableRow key={row.key}>
                        <TableCell className="align-top">
                          <div className="space-y-1">
                            <Badge variant={badgeVariant(row.status)}>
                              {STATUS_LABEL[row.status]}
                            </Badge>
                            {row.note ? (
                              <div className="text-destructive max-w-56 text-xs break-words whitespace-normal">
                                {row.note}
                              </div>
                            ) : STATUS_HELP[row.status] ? (
                              <div className="text-muted-foreground max-w-56 text-xs whitespace-normal">
                                {STATUS_HELP[row.status]}
                              </div>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="align-top">
                          {row.jellyfin ? (
                            <SeriesCell
                              title={row.jellyfin.name}
                              year={row.jellyfin.year}
                              ids={formatIds(row.jellyfin.ids)}
                              detail={row.jellyfin.folder}
                            />
                          ) : (
                            <span className="text-muted-foreground">Not in Jellyfin</span>
                          )}
                        </TableCell>
                        <TableCell className="align-top">
                          {row.silo ? (
                            <SeriesCell
                              title={row.silo.title}
                              year={row.silo.year}
                              ids={formatIds(row.silo.ids)}
                            />
                          ) : (
                            <span className="text-muted-foreground">Not found</span>
                          )}
                        </TableCell>
                        <TableCell className="align-top">
                          {row.candidate ? (
                            <SeriesCell
                              title={row.candidate.title}
                              year={row.candidate.year}
                              ids={formatIds(row.candidate.ids)}
                            />
                          ) : row.status === "fixed" ? (
                            <span className="text-muted-foreground inline-flex items-center gap-1">
                              <Check className="size-4" aria-hidden /> Applied
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-end align-top">
                          {canFix ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy || bulkRunning}
                              onClick={() => void fixOne(row)}
                            >
                              {busy ? (
                                <Loader2 data-icon="inline-start" className="animate-spin" />
                              ) : null}
                              {row.status === "error" ? "Retry" : "Fix"}
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      ) : null}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Fix {fixable} series?</DialogTitle>
            <DialogDescription>
              Each series is matched again to the show Jellyfin has. Manual edits to those series'
              seasons and episodes in Silo are cleared; fields locked on the series itself are kept.
              Jellyfin is not changed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void fixAll()}>Fix {fixable} series</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
