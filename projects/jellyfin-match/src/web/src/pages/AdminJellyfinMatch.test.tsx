// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { v2 } from "@/api/v2/request";
import {
  createJellyfinFetch,
  createSiloMock,
  type SiloMock,
} from "@/lib/adminJellyfinMatch.test-support";
import AdminJellyfinMatch from "./AdminJellyfinMatch";

// The same stand-in for every file that loads the lib: a worker reuses the lib module
// across test files, so a fresh mock per file would leave the lib calling an old one.
vi.mock("@/api/v2/request", async () =>
  (await import("@/lib/adminJellyfinMatch.test-support")).mockSiloRequest(),
);

const AVATAR_FOLDER = "Avatar The Last Airbender (2005) [tvdbid-79168]";

let silo: SiloMock;
let jellyfin: ReturnType<typeof createJellyfinFetch>;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  silo = createSiloMock();
  jellyfin = createJellyfinFetch();
  vi.mocked(v2).mockImplementation(((op: string, options: never) =>
    silo.handler(op, options)) as never);
  vi.stubGlobal("fetch", vi.fn(jellyfin.impl));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.mocked(v2).mockReset();
});

async function scan(key = "jfkey") {
  const user = userEvent.setup();
  render(<AdminJellyfinMatch />);
  const address = screen.getByLabelText("Jellyfin address");
  await user.clear(address);
  await user.type(address, "http://jelly.test:8096");
  await user.type(screen.getByLabelText("Jellyfin API key"), key);
  await user.click(screen.getByRole("button", { name: "Scan" }));
  return user;
}

// A series' name shows in several cells of its own row (Jellyfin, folder, Silo,
// proposed match), so every hit has to sit in the same row.
function rowOf(text: string): HTMLElement {
  const rows = new Set(screen.getAllByText(text).map((element) => element.closest("tr")));
  const [row] = rows;
  if (rows.size !== 1 || !row) throw new Error(`"${text}" is in ${rows.size} rows`);
  return row;
}

describe("Jellyfin match page", () => {
  it("starts from this host's Jellyfin port and only enables Scan once a key is entered", async () => {
    const user = userEvent.setup();
    render(<AdminJellyfinMatch />);
    expect(screen.getByLabelText("Jellyfin address")).toHaveValue("http://localhost:8096");
    expect(screen.getByRole("button", { name: "Scan" })).toBeDisabled();
    await user.type(screen.getByLabelText("Jellyfin API key"), "k");
    expect(screen.getByRole("button", { name: "Scan" })).toBeEnabled();
  });

  it("scans, lists what is wrong, and writes nothing to Silo or Jellyfin", async () => {
    await scan();

    expect(await screen.findByRole("button", { name: "Fix all (3)" })).toBeEnabled();
    expect(within(rowOf(AVATAR_FOLDER)).getByText("Needs fix")).toBeInTheDocument();
    expect(within(rowOf("Conflict Show")).getByText("IDs partly differ")).toBeInTheDocument();
    expect(
      within(rowOf("/media/tv/Missing Show".split("/").pop()!)).getByText("Not in Silo"),
    ).toBeInTheDocument();
    expect(screen.getByText("Extra Series")).toBeInTheDocument(); // only in Silo

    // Series that already match stay out of the way until asked for.
    expect(screen.queryByText("Breaking Bad (2008)")).not.toBeInTheDocument();

    expect(silo.applies()).toEqual([]);
    expect(jellyfin.requests.every((request) => request.method === "GET")).toBe(true);
  });

  it("shows the series that already match when asked", async () => {
    const user = await scan();
    await screen.findByRole("button", { name: "Fix all (3)" });
    await user.click(screen.getByLabelText("Also show series that already match"));
    expect(screen.getByText("Breaking Bad (2008)")).toBeInTheDocument();
  });

  it("fixes one series with the match Silo's own search returned", async () => {
    const user = await scan();
    await screen.findByRole("button", { name: "Fix all (3)" });

    await user.click(within(rowOf(AVATAR_FOLDER)).getByRole("button", { name: "Fix" }));

    expect(await within(rowOf(AVATAR_FOLDER)).findByText("Fixed")).toBeInTheDocument();
    expect(silo.applies()).toHaveLength(1);
    expect(silo.applies()[0]?.options).toMatchObject({
      path: { id: "s2" },
      body: { provider_ids: { tvdb: "79168", tmdb: "246", imdb: "tt0417299" } },
    });
    expect(screen.getByRole("button", { name: "Fix all (2)" })).toBeInTheDocument();
  });

  it("asks before fixing everything, then fixes each series once", async () => {
    const user = await scan();
    await user.click(await screen.findByRole("button", { name: "Fix all (3)" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Manual edits .* are cleared/)).toBeInTheDocument();
    expect(silo.applies()).toEqual([]); // nothing yet

    await user.click(within(dialog).getByRole("button", { name: "Fix 3 series" }));

    expect(await screen.findByText("Done: 3 fixed, 0 failed.")).toBeInTheDocument();
    expect(
      silo
        .applies()
        .map((call) => call.options.path?.id)
        .sort(),
    ).toEqual(["s2", "s4", "s9"]);
    expect(screen.getByRole("button", { name: "Nothing to fix" })).toBeDisabled();
  });

  it("keeps a failed fix visible and lets it be retried", async () => {
    const user = await scan();
    await screen.findByRole("button", { name: "Fix all (3)" });
    silo.failApplyWith = "Silo is busy";

    await user.click(within(rowOf("Fate")).getByRole("button", { name: "Fix" }));
    expect(await within(rowOf("Fate")).findByText("Silo is busy")).toBeInTheDocument();
    expect(within(rowOf("Fate")).getByText("Error")).toBeInTheDocument();

    silo.failApplyWith = null;
    await user.click(within(rowOf("Fate")).getByRole("button", { name: "Retry" }));
    expect(await within(rowOf("Fate")).findByText("Fixed")).toBeInTheDocument();
  });

  it("counts failures in a fix-all run", async () => {
    const user = await scan();
    await user.click(await screen.findByRole("button", { name: "Fix all (3)" }));
    silo.failApplyWith = "Silo is busy";
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Fix 3 series" }),
    );
    expect(await screen.findByText("Done: 0 fixed, 3 failed.")).toBeInTheDocument();
  });

  it("explains a refused Jellyfin key and does not touch Silo", async () => {
    await scan("wrong-key");
    expect(await screen.findByRole("alert")).toHaveTextContent("Jellyfin refused the API key.");
    expect(silo.calls).toEqual([]);
    expect(screen.queryByRole("button", { name: /Fix all/ })).not.toBeInTheDocument();
  });

  it("remembers the address for next time but keeps the key out of Silo and out of local storage", async () => {
    await scan();
    await screen.findByRole("button", { name: "Fix all (3)" });

    expect(window.localStorage.getItem("silo.admin.jellyfinMatch.url")).toBe(
      "http://jelly.test:8096",
    );
    expect(window.localStorage.getItem("silo.admin.jellyfinMatch.key")).toBeNull();
    expect(JSON.stringify(silo.calls)).not.toContain("jfkey");
    expect(JSON.stringify(window.localStorage)).not.toContain("jfkey");
  });
});
