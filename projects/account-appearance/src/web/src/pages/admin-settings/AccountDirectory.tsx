import { useState, useContext } from "react";
import { BrandingContext } from "@/contexts/BrandingProvider";
import { useAdminUsers } from "@/hooks/queries/admin/users";
import { useAuth } from "@/hooks/useAuth";
import { useAppearance } from "@/hooks/useAppearance";
import { AppearanceControls, useEditor, skinName } from "@/components/MediaBarSettings";
import type { AdminUser } from "@/api/types";

function AccountRow({ user, owner }: { user: AdminUser; owner: boolean }) {
  const account = useAppearance(user.id);
  const { mediaBar, serverSkin } = useContext(BrandingContext);
  const e = useEditor(account, mediaBar, serverSkin);
  const [open, setOpen] = useState(false);
  const readOnly = !owner && (user.is_owner || user.role === "admin");
  const count = Object.keys(account.values ?? {}).length;
  return (
    <div className="border-border border-t py-3">
      <button
        type="button"
        className="hover:bg-muted flex w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-lg px-2 py-2 text-start"
        aria-expanded={open}
        onClick={() => {
          if (!open) void account.refresh();
          setOpen(!open);
        }}
      >
        <span className="min-w-28 flex-1 truncate font-semibold">{user.username}</span>
        {account.values ? (
          <>
            <span className="text-sm">
              {skinName(e.skin ?? serverSkin)} · {e.options.look}
            </span>
            <span className="text-muted-foreground text-xs">
              {e.dirty ? "Unsaved" : count ? count + " custom" : "Server defaults"}
            </span>
          </>
        ) : (
          <span>{account.failed ? "Unavailable" : "Loading…"}</span>
        )}
        <span className="text-primary text-xs">
          {open ? "Close" : readOnly ? "View" : "Manage"}
        </span>
      </button>
      {open && (
        <div className="bg-muted/30 mt-2 rounded-xl p-4">
          <h4 className="mb-3 font-semibold">{user.username} · Account appearance</h4>
          {readOnly && <p>Only the owner can edit this account here.</p>}
          <AppearanceControls editor={e} readOnly={readOnly} />
        </div>
      )}
    </div>
  );
}
function Directory() {
  const { user } = useAuth();
  const users = useAdminUsers();
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(0);
  if (users.isError)
    return <p role="alert">Account list unavailable. Check your user management permissions.</p>;
  if (!users.data) return <p>Loading accounts…</p>;
  const filtered = users.data.filter((u) =>
    u.username.toLowerCase().includes(term.toLowerCase().trim()),
  );
  const owner = users.data.some((u) => u.id === user?.id && u.is_owner);
  const start = page * 8;
  return (
    <div className="py-3">
      <p className="text-muted-foreground mb-3 text-sm">
        Each row shows the effective skin and media bar. Save each account separately. Users can
        change these choices later. Unset fields follow the saved server defaults.
      </p>
      <input
        className="bg-background border-border mb-3 w-full rounded-lg border px-3 py-2"
        placeholder="Search accounts"
        aria-label="Search accounts"
        value={term}
        onChange={(ev) => {
          setTerm(ev.target.value);
          setPage(0);
        }}
      />
      {filtered.slice(start, start + 8).map((u) => (
        <AccountRow key={u.id} user={u} owner={owner} />
      ))}
      {!filtered.length && <p>No matching accounts.</p>}
      {filtered.length > 8 && (
        <div className="flex justify-between text-sm">
          <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <span>
            {start + 1}–{Math.min(start + 8, filtered.length)} of {filtered.length}
          </span>
          <button
            type="button"
            disabled={start + 8 >= filtered.length}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
export function AccountDirectory() {
  const [show, setShow] = useState(false);
  return (
    <div className="py-3">
      <button
        type="button"
        className="bg-secondary rounded-lg px-4 py-2 text-sm font-semibold"
        aria-expanded={show}
        onClick={() => setShow(!show)}
      >
        {show ? "Hide accounts" : "Manage account appearance"}
      </button>
      {show && <Directory />}
    </div>
  );
}
