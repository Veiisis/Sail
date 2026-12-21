import { BrandingContext } from "@/contexts/BrandingProvider";
import { useContext, useState } from "react";
import { SlidersHorizontal, X, RotateCcw } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

const storageKey = "silo.home.mediaBar.v1";
const looks = {
  Classic: { height: 26.55, fade: 7, light: 96, position: 32 },
  Cinematic: { height: 36, fade: 48, light: 100, position: 35 },
};
type Look = keyof typeof looks;
const defaults = {
  look: "Classic" as Look,
  ...looks.Classic,
  seconds: 8,
  logo: true,
  details: true,
  overview: true,
  rotate: true,
};
type Options = typeof defaults;
const controls = [
  ["height", "Height", 24, 46, "vw"],
  ["fade", "Bottom fade", 0, 85, "%"],
  ["light", "Brightness", 50, 115, "%"],
  ["position", "Vertical focus", 0, 100, "%"],
  ["seconds", "Slide duration", 4, 30, "s"],
] as const;
const switches = [
  ["logo", "Title artwork"],
  ["details", "Metadata"],
  ["overview", "Synopsis"],
  ["rotate", "Auto-rotate"],
] as const;
function parseOptions(raw?: string | null): Options | null {
  const next = { ...defaults };
  try {
    const saved = JSON.parse(raw || "null");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return null;
    if (saved?.look === "Cinematic") Object.assign(next, { look: "Cinematic" }, looks.Cinematic);
    for (const [key, , min, max] of controls)
      if (Number.isFinite(saved?.[key])) next[key] = Math.min(max, Math.max(min, saved[key]));
    for (const [key] of switches) if (typeof saved?.[key] === "boolean") next[key] = saved[key];
  } catch {
    return null;
  }
  return next;
}
function personalOptions() {
  try {
    return parseOptions(localStorage.getItem(storageKey));
  } catch {
    return null;
  }
}
export function readOptions() {
  return personalOptions() ?? defaults;
}
export function useMediaBarOptions(enabled: boolean) {
  const { mediaBar } = useContext(BrandingContext);
  const [personal, setPersonal] = useState(() => (enabled ? personalOptions() : null));
  const options = enabled ? (personal ?? parseOptions(mediaBar) ?? defaults) : defaults;
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(true);
  function persist(next: Options | null) {
    setPersonal(next);
    try {
      if (next) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }
  return {
    options,
    open,
    setOpen,
    saved,
    custom: !!personal,
    reset: () => persist(null),
    update: (values: Partial<Options>) => persist({ ...options, ...values }),
  };
}
function MediaBarControls({
  options,
  update,
  onRotationChange,
}: {
  options: Options;
  update: (change: Partial<Options>) => void;
  onRotationChange: () => void;
}) {
  return (
    <>
      <div className="my-3 grid grid-cols-2 gap-2">
        {(Object.keys(looks) as Look[]).map((look) => (
          <button
            type="button"
            key={look}
            aria-pressed={options.look === look}
            className="mb-look"
            onClick={() => update({ look, ...looks[look] })}
          >
            <span aria-hidden="true" data-look={look} />
            {look}
          </button>
        ))}
      </div>
      <div className="space-y-3">
        {controls.map(([key, label, min, max, unit]) => (
          <label key={key} className="block">
            <span className="flex justify-between">
              {label}
              <span className="text-muted-foreground tabular-nums">
                {options[key]}
                {unit}
              </span>
            </span>
            <input
              type="range"
              aria-label={label}
              aria-valuetext={options[key] + unit}
              min={min}
              max={max}
              step={key === "height" ? 0.05 : 1}
              value={options[key]}
              onChange={(e) => update({ [key]: e.target.valueAsNumber })}
              className="accent-primary block h-4 w-full cursor-pointer"
            />
          </label>
        ))}
      </div>
      <div className="border-border my-3 grid grid-cols-2 gap-2 border-y py-3">
        {switches.map(([key, label]) => (
          <label key={key} className="flex cursor-pointer items-center gap-2 text-xs">
            <input
              type="checkbox"
              className="accent-primary size-4"
              checked={options[key]}
              onChange={(e) => {
                if (key === "rotate") onRotationChange();
                update({ [key]: e.target.checked });
              }}
            />
            {label}
          </label>
        ))}
      </div>
    </>
  );
}
export function MediaBarDefaults({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const options = parseOptions(value) ?? defaults;
  return (
    <div className="max-w-lg">
      <p className="text-muted-foreground text-sm">
        Applies across web skins. Anyone who customizes the bar on Home keeps their own settings in
        that browser until they choose “Use server defaults”.
      </p>
      <MediaBarControls
        options={options}
        update={(change) => onChange(JSON.stringify({ ...options, ...change }))}
        onRotationChange={() => {}}
      />
      <button
        type="button"
        className="hover:bg-muted flex cursor-pointer items-center gap-2 rounded-md p-2 text-sm"
        onClick={() => onChange("")}
      >
        <RotateCcw size={14} />
        Restore built-in Classic
      </button>
    </div>
  );
}
export function MediaBarSettings({
  bar,
  onRotationChange,
}: {
  bar: ReturnType<typeof useMediaBarOptions>;
  onRotationChange: () => void;
}) {
  const { options, open, setOpen, saved, update } = bar;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="mb-config"
          aria-label="Customize media bar"
          title="Customize media bar"
        >
          <SlidersHorizontal size={17} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={12}
        aria-label="Media bar settings"
        className="w-[min(340px,calc(100vw-24px))] p-4 text-sm"
      >
        <div className="flex items-center justify-between">
          <strong className="text-base">Media bar</strong>
          <button
            type="button"
            className="hover:bg-muted cursor-pointer rounded-full p-2"
            aria-label="Close settings"
            onClick={() => setOpen(false)}
          >
            <X size={16} />
          </button>
        </div>
        <MediaBarControls options={options} update={update} onRotationChange={onRotationChange} />
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground" role="status">
            {saved
              ? bar.custom
                ? "Personal settings"
                : "Following server"
              : "Storage unavailable"}
          </span>
          <button
            type="button"
            className="hover:bg-muted flex cursor-pointer items-center gap-1 rounded-md p-2"
            onClick={() => {
              onRotationChange();
              bar.reset();
            }}
          >
            <RotateCcw size={14} />
            Use server defaults
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
