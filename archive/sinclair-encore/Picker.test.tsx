
import {it,expect} from 'vitest'
import {render, fireEvent} from '@testing-library/react'
import {useState} from 'react'
import {skinId,skins} from '@/skins'
import {cn} from '@/lib/utils'
import sinclairArt from '@/styles/sinclair.svg'
const SKIN_KEY="branding.web_skin"
function Picker(){
 const [value,setValue]=useState("unknown")
 const form={getValue:()=>value,setValue:(k,v)=>setValue(v)}
 return <><fieldset className="space-y-3 py-4">
            <legend className="text-muted-foreground text-sm">
              Applies to everyone using Silo in a browser. Save to apply here. Refresh other tabs to
              see the change.
            </legend>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {skins.map(([key, name, description]) => {
                const abyss = key !== "";
                const selected = skinId(form.getValue(SKIN_KEY)) === key;
                return (
                  <label
                    key={key}
                    className={cn(
                      "relative flex cursor-pointer flex-col gap-2 rounded-2xl border p-3",
                      selected
                        ? "border-primary bg-accent"
                        : "border-border bg-card hover:bg-accent/50",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn("flex h-20 overflow-hidden rounded-xl bg-black", key === "sinclair" && "[&>*]:hidden")}
                      style={key === "sinclair" ? { background: `url(${sinclairArt}) center / contain no-repeat, linear-gradient(120deg,#24132b,#123535)` } : undefined}
                    >
                      <span
                        className={cn(
                          "flex flex-col gap-2 bg-white/15 p-2",
                          abyss ? "m-2 w-5 rounded-full" : "w-1/4",
                        )}
                      >
                        <span className="h-1 rounded-full bg-white/80" />
                        <span className="h-1 rounded-full bg-white/40" />
                        <span className="h-1 rounded-full bg-white/40" />
                      </span>
                      <span
                        className={cn(
                          "flex flex-1 flex-col justify-end bg-linear-to-tr from-black via-slate-800 to-orange-200/70",
                          abyss ? "gap-3 px-5 py-2" : "gap-1 p-2",
                        )}
                      >
                        <span
                          className={cn(
                            "h-2 w-1/4 rounded-full",
                            abyss ? "bg-white" : "bg-primary",
                          )}
                        />
                        <span className={cn("flex", abyss ? "gap-3" : "gap-1")}>
                          {[1, 2, 3, 4].map((n) => (
                            <span key={n} className="h-5 flex-1 rounded bg-white/30" />
                          ))}
                        </span>
                      </span>
                    </span>
                    <span className="flex items-center gap-2 font-semibold">
                      <input
                        type="radio"
                        name="web-skin"
                        value={key}
                        checked={selected}
                        onChange={() => form.setValue(SKIN_KEY, key)}
                      />
                      {name}
                    </span>
                    <span className="text-muted-foreground text-sm">{description}</span>
                  </label>
                );
              })}
            </div>
            <p className="text-muted-foreground text-xs">
              High contrast takes priority. Choosing Default restores the saved accent.
            </p>
          </fieldset><output>{value}</output></>
}
it("selects one, preserves edits on render and clears Default",()=>{
 const view=render(<Picker/>)
 const chosen=()=>Array.from(view.container.querySelectorAll("input:checked"),i=>i.value)
 expect(chosen()).toEqual([""])
 for(const value of ["sinclair","abyss",""]){
  fireEvent.click(view.container.querySelector('input[value="'+value+'"]'))
  view.rerender(<Picker/>)
  expect(chosen()).toEqual([value])
  expect(view.container.querySelector("output").textContent).toBe(value)
 }
})
