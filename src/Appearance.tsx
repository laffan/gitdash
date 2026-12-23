import { useState } from "react";
import { Monitor, Sun, Moon } from "lucide-react";

const system = window.matchMedia("(prefers-color-scheme: dark)");
const choices = [
  ["system", "Match system", Monitor],
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
] as const;
function apply() {
  const selected = localStorage.getItem("appearance");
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
    </div>
  );
}
