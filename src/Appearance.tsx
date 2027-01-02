import { useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Monitor, Sun, Moon } from "lucide-react";

const system = window.matchMedia("(prefers-color-scheme: dark)");
const choices = [
  ["system", "Match system", Monitor],
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
] as const;
const fonts = new Map([
  ["Menlo", "Menlo, ui-monospace, monospace"],
  ["System", "system-ui, sans-serif"],
  ["Georgia", "Georgia, serif"],
]);
const columns = ["2", "3", "4"];
const sizes = Array.from({ length: 21 }, (_, index) => String(index + 12));

function savedColumns() {
  const saved = localStorage.getItem("pinned-columns");
  return saved && columns.includes(saved) ? saved : "3";
}
function apply() {
  const style = document.documentElement.style;
  style.setProperty("--notes-font", fonts.get(localStorage.getItem("notes-font") ?? "") ?? fonts.get("Menlo")!);
  const size = localStorage.getItem("notes-size");
  if (size && sizes.includes(size)) style.setProperty("--notes-size", size + "px");
  else style.removeProperty("--notes-size");
  document.documentElement.dataset.pinnedColumns = savedColumns();
  const selected = localStorage.getItem("appearance");
  // On iOS the system draws the status bar, menus and keyboard to match.
  if (isTauri())
    void invoke("set_appearance", {
      theme: selected === "dark" || selected === "light" ? selected : null,
    }).catch(() => {});
  document.documentElement.dataset.theme =
    selected === "dark" || (selected !== "light" && system.matches)
      ? "dark"
      : "light";
}
apply();
system.addEventListener("change", apply);

export function Appearance() {
  const [theme, setTheme] = useState(
    localStorage.getItem("appearance") ?? "system",
  );
  return (
    <div className="appearance">
      <h2>Appearance</h2>
      <p>Choose a theme or follow your device’s appearance.</p>
      <div role="group" aria-label="Appearance">
        {choices.map(([key, title, Icon]) => (
          <button
            key={key}
            type="button"
            aria-pressed={theme === key}
            onClick={() => {
              localStorage.setItem("appearance", key);
              setTheme(key);
              apply();
            }}
          >
            <Icon size={16} />
            {title}
          </button>
        ))}
      </div>
      <div className="notePreferences">
        <label>
          Notes font
          <select defaultValue={localStorage.getItem("notes-font") ?? "Menlo"}
            onChange={event => { localStorage.setItem("notes-font", event.target.value); apply(); }}>
            {[...fonts.keys()].map(font => <option key={font}>{font}</option>)}
          </select>
        </label>
        <label>
          Notes font size
          <select defaultValue={localStorage.getItem("notes-size") ?? ""}
            onChange={event => { localStorage.setItem("notes-size", event.target.value); apply(); }}>
            <option value="">Automatic</option>
            {sizes.map(size => <option key={size} value={size}>{size} px</option>)}
          </select>
        </label>
        <label className="pinnedColumns">
          Max pinned columns
          <select defaultValue={savedColumns()}
            onChange={event => { localStorage.setItem("pinned-columns", event.target.value); apply(); }}>
            {columns.map(count => <option key={count}>{count}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}
