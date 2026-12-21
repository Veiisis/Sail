import { useQuery, useQueryClient } from "@tanstack/react-query";
import { captureProfileRequestContext, isCapturedProfileAuthorityActive } from "@/api/client";
import { v2 } from "@/api/v2/request";

import { settingsKeys } from "@/hooks/queries/keys";
import { useOptionalAuth } from "@/hooks/useAuth";
import { skins } from "@/skins";

export const fields = [
  "skin",
  "look",
  "height",
  "fade",
  "light",
  "position",
  "seconds",
  "logo",
  "details",
  "overview",
  "rotate",
] as const;
export type Field = (typeof fields)[number];
export type Values = Partial<Record<Field, string | number | boolean>>;
export type Changes = Partial<Record<Field, string | number | boolean | null>>;
const keyOf = (f: Field) => (f === "skin" ? "ui.web_skin" : "ui.bar_" + f);
const keys = fields.map(keyOf);
const scope = "account" as const;
const prefix = [...settingsKeys.all, "values", "web-appearance"] as const;

export function unpack(rows: readonly { key: string; value?: unknown; is_set?: boolean }[]) {
  const values: Values = {};
  for (const row of rows) {
    const f = fields.find((k) => keyOf(k) === row.key);
    if (!f || row.is_set === false) continue;
    const val = row.value;
    if (f === "skin" && !skins.some(([id]) => (id || "default") === val)) continue;
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean")
      values[f] = val;
  }
  return values;
}
export function useAppearance(target?: number) {
  const auth = useOptionalAuth();
  const viewer = auth?.user?.id;
  const qc = useQueryClient();
  const ctx = captureProfileRequestContext();
  const enabled = !!(ctx && viewer && auth?.profile);
  const queryKey = [
    ...prefix,
    viewer,
    ctx?.authContextVersion,
    ctx?.profileId,
    target ?? "self",
  ] as const;
  const query = useQuery({
    queryKey,
    enabled,
    retry: 1,
    staleTime: 10000,
    refetchInterval: target === undefined ? 30000 : false,
    queryFn: async ({ signal }) => {
      if (!ctx || !isCapturedProfileAuthorityActive(ctx)) throw Error("Session changed");
      const page =
        target === undefined
          ? await v2("GET /api/v2/settings/values", {
              query: { keys, scope },
              signal,
              profileContext: ctx,
            })
          : await v2("GET /api/v2/admin/users/{id}/settings/values", {
              path: { id: String(target) },
              query: { keys, scope, limit: 50 },
              signal,
              profileContext: ctx,
            });
      if (!isCapturedProfileAuthorityActive(ctx)) throw Error("Session changed");
      return unpack(page.items);
    },
  });
  async function save(changes: Changes) {
    if (!ctx || !enabled || !query.data) throw Error("Settings unavailable");
    const valid = () => {
      if (!isCapturedProfileAuthorityActive(ctx)) throw Error("Session changed");
    };
    valid();
    const latest = await query.refetch({ throwOnError: true });
    valid();
    const edits = fields.filter((f) => changes[f] !== undefined);
    if (
      edits.some(
        (f) =>
          latest.data?.[f] !== query.data?.[f] && latest.data?.[f] !== (changes[f] ?? undefined),
      )
    )
      throw Error("These settings changed elsewhere. Review your changes and save again.");
    try {
      if (target !== undefined) {
        const entries = edits
          .filter((f) => latest.data?.[f] !== (changes[f] ?? undefined))
          .map((f) => ({
            scope,
            key: keyOf(f),
            ...(changes[f] === null ? { delete: true } : { value: changes[f] }),
          }));
        if (entries.length)
          await v2("PUT /api/v2/admin/users/{id}/settings/values/batch", {
            path: { id: String(target) },
            body: { entries },
            profileContext: ctx,
            retryAuthentication: false,
          });
      } else
        for (const f of edits) {
          valid();
          const value = changes[f];
          if (latest.data?.[f] === (value ?? undefined)) continue;
          const key = keyOf(f);
          const request = {
            path: { key },
            query: { scope },
            profileContext: ctx,
            retryAuthentication: false,
          };
          if (value === null) await v2("DELETE /api/v2/settings/values/{key}", request);
          else await v2("PUT /api/v2/settings/values/{key}", { ...request, body: { value } });
        }
      valid();
    } finally {
      if (isCapturedProfileAuthorityActive(ctx))
        await qc.invalidateQueries({
          queryKey: prefix,
          predicate: (q) =>
            q.queryKey.at(-1) === (target ?? viewer) ||
            ((target === undefined || target === viewer) && q.queryKey.at(-1) === "self"),
        });
    }
  }
  return {
    id: target ?? viewer,
    values: enabled ? query.data : undefined,
    failed: query.isError,
    refresh: query.refetch,
    save,
  };
}
export type AccountAppearance = ReturnType<typeof useAppearance>;
