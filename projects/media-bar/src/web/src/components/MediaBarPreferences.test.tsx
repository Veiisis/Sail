import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, it, expect } from "vitest";
import { MediaBarSettings, useMediaBarOptions, readOptions } from "./MediaBarSettings";
function Harness() {
  const bar = useMediaBarOptions(true);
  return (
    <>
      <output data-testid="settings">{JSON.stringify(bar.options)}</output>
      <MediaBarSettings bar={bar} onRotationChange={() => {}} />
    </>
  );
}
afterEach(() => {
  cleanup();
  localStorage.clear();
});
it("persists live appearance controls, then restores Classic", () => {
  const baseline = readOptions();
  expect(baseline.look).toBe("Classic");
  const open = () => fireEvent.click(screen.getByLabelText("Customize media bar"));
  render(<Harness />);
  open();
  fireEvent.click(screen.getByText("Cinematic"));
  expect(readOptions()).toMatchObject({ look: "Cinematic", height: 36, fade: 48 });
  fireEvent.change(screen.getByLabelText("Height"), { target: { value: "39" } });
  fireEvent.click(screen.getByLabelText("Synopsis"));
  fireEvent.click(screen.getByLabelText("Auto-rotate"));
  cleanup();
  render(<Harness />);
  expect(JSON.parse(screen.getByTestId("settings").textContent!)).toMatchObject({
    height: 39,
    overview: false,
    rotate: false,
  });
  open();
  fireEvent.click(screen.getByText("Use server defaults"));
  expect(readOptions()).toEqual(baseline);
});
it("rejects corrupt values", () => {
  localStorage.setItem("silo.home.mediaBar.v1", "{");
  expect(readOptions().look).toBe("Classic");
  localStorage.setItem(
    "silo.home.mediaBar.v1",
    JSON.stringify({ look: "unknown", height: 900, seconds: -5, logo: "no" }),
  );
  expect(readOptions()).toMatchObject({ look: "Classic", height: 46, seconds: 4, logo: true });
});
import { useContext, useState } from "react";
import { BrandingContext } from "@/contexts/BrandingProvider";
import { MediaBarDefaults } from "./MediaBarSettings";
function Server({ height }: { height: number }) {
  const original = useContext(BrandingContext);
  return (
    <BrandingContext.Provider
      value={{
        ...original,
        mediaBar: JSON.stringify({ ...readOptions(), look: "Cinematic", height }),
      }}
    >
      <Harness />
    </BrandingContext.Provider>
  );
}
it("follows the server, keeps personal changes, and resets to the latest defaults", () => {
  const view = render(<Server height={38} />);
  const height = () => JSON.parse(screen.getByTestId("settings").textContent!).height;
  expect(height()).toBe(38);
  fireEvent.click(screen.getByLabelText("Customize media bar"));
  fireEvent.change(screen.getByLabelText("Height"), { target: { value: "31" } });
  view.rerender(<Server height={41} />);
  expect(height()).toBe(31);
  fireEvent.click(screen.getByText("Use server defaults"));
  expect(height()).toBe(41);
  expect(localStorage.getItem("silo.home.mediaBar.v1")).toBeNull();
  view.rerender(<Server height={35} />);
  expect(height()).toBe(35);
});
it("stages admin defaults separately from this browser", () => {
  function Admin() {
    const [value, setValue] = useState("");
    return (
      <>
        <output data-testid="draft">{value}</output>
        <MediaBarDefaults value={value} onChange={setValue} />
      </>
    );
  }
  render(<Admin />);
  fireEvent.click(screen.getByText("Cinematic"));
  fireEvent.click(screen.getByLabelText("Auto-rotate"));
  expect(JSON.parse(screen.getByTestId("draft").textContent!)).toMatchObject({
    look: "Cinematic",
    rotate: false,
    height: 36,
  });
  expect(readOptions().look).toBe("Classic");
  fireEvent.click(screen.getByText("Restore built-in Classic"));
  expect(screen.getByTestId("draft").textContent).toBe("");
});
