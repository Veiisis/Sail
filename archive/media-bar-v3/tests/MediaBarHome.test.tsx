/**
 * The Featured hero holds its slideshow while the pointer is over it or
 * keyboard focus is inside it, and resumes only once both have left. It also
 * stops while scrolled out of view, and its progress rail follows the timer.
 * It names a slide with its title logo when the profile shows title art.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SectionItem } from "@/api/types";
import HeroBanner from "./HeroBanner";

// The profile's ui.title_art read; undefined while it is in flight.
const titleArt = vi.hoisted(() => ({ value: true as boolean | undefined }));
vi.mock("@/hooks/queries/settingValues", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/queries/settingValues")>();
  return {
    ...actual,
    useSettingValue: ((key: string, options?: object) =>
      key === "ui.title_art"
        ? { isPending: titleArt.value === undefined, value: titleArt.value ?? true }
        : actual.useSettingValue(key as never, options)) as typeof actual.useSettingValue,
  };
});

function slide(n: number, logoUrl = "", type: SectionItem["type"] = "movie"): SectionItem {
  return {
    content_id: `${type}:slide-${n}`,
    type,
    title: `Slide ${n}`,
    year: 2020,
    genres: [],
    status: "matched",
    rating_imdb: null,
    overview: "",
    poster_url: "",
    poster_thumbhash: "",
    backdrop_url: "",
    backdrop_thumbhash: "",
    logo_url: logoUrl,
  };
}

vi.mock("@/hooks/queries/catalogRead",async (original)=>({...await original<typeof import("@/hooks/queries/catalogRead")>(),useCatalogItemDetail:()=>({data:undefined})}));
it("applies the preset to the mounted hero and leaves library heroes alone",()=>{
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 function mount(mediaBar:boolean){
  return render(<QueryClientProvider client={client}><MemoryRouter><HeroBanner mediaBar={mediaBar} items={[slide(1),slide(2)]}/></MemoryRouter></QueryClientProvider>);
 }
 const home=mount(true);
 const hero=screen.getByRole("region");
 expect(hero.getAttribute("data-media-bar")).toBe("Classic");
 fireEvent.click(screen.getByLabelText("Customize media bar"));
 fireEvent.click(screen.getByText("Cinematic"));
 expect(hero.getAttribute("data-media-bar")).toBe("Cinematic");
 expect(hero.style.getPropertyValue("--bar-height")).toBe("36vw");
 expect(hero.style.getPropertyValue("--bar-fade")).toBe("48%");
 fireEvent.click(screen.getByLabelText("Metadata"));
 expect(hero.querySelector(".mb-spec")).toBeNull();
 home.unmount();
 const lib=mount(false);
 expect(screen.getByRole("region").hasAttribute("data-media-bar")).toBe(false);
 expect(screen.queryByLabelText("Customize media bar")).toBeNull();
 lib.unmount();
 mount(true);
 expect(screen.getByRole("region").getAttribute("data-media-bar")).toBe("Cinematic");
 localStorage.clear();
});
