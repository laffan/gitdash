import { useEffect, useId, useRef, useState } from "react";
import { matchPaths } from "./icons";

export type ImageFiles = { paths: string[]; partial: boolean };

/** A path field that suggests a repository's images. Any path can be typed. */
export function PathInput({
  files,
  value,
  onChange,
  disabled,
}: {
  /** Undefined while loading and null when they can't be listed. */
  files?: ImageFiles | null;
  value: string;
  onChange: (path: string) => void;
  disabled: boolean;
}) {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const [open, show] = useState(false);
  const [moved, move] = useState<number>();
  const typed = value.trim();
  const matches = files ? matchPaths(files.paths, value) : [];
  // Enter takes the first match, unless what was typed may be a path already.
  const active =
    moved ?? (typed && files && !files.partial && matches[0] !== typed ? 0 : -1);
  const options = open && !(matches.length === 1 && matches[0] === typed);
  const status =
    files === undefined
      ? "Loading images…"
      : files === null
        ? "Couldn’t list this repository’s files. Enter the exact path."
        : !matches.length
          ? files.partial
            ? "No match, but this repository is too large to list in full."
            : files.paths.length
              ? "No matching images."
              : "No images in this repository."
          : "";
  useEffect(() => {
    if (options) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, options]);
  function edit(text: string) {
    onChange(text);
    move(undefined);
  }
  function pick(path: string) {
    edit(path);
    show(false);
  }
  return (
    <div className="pathField">
      <input
        required
        role="combobox"
        aria-label="Repository image path"
        aria-autocomplete="list"
        aria-expanded={options && !status}
        aria-controls={id}
        aria-activedescendant={
          options && matches[active] ? id + "-" + active : undefined
        }
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={1024}
        placeholder="assets/logo.png"
        disabled={disabled}
        value={value}
        onChange={(e) => {
          edit(e.target.value);
          show(true);
        }}
        onClick={() => show(true)}
        onBlur={() => show(false)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (step) {
            e.preventDefault();
            show(true);
            if (!matches.length) return;
            const next = options ? active + step : Math.max(active, 0);
            move((next + matches.length) % matches.length);
          } else if (e.key === "Enter" && options && matches[active]) {
            e.preventDefault();
            pick(matches[active]);
          } else if (e.key === "Escape" && options) {
            // Close the suggestions and leave the dialog open.
            e.preventDefault();
            show(false);
          }
        }}
      />
      {options &&
        (status ? (
          <div className="paths" role="status">
            {status}
          </div>
        ) : (
          <ul
            className="paths"
            role="listbox"
            aria-label="Images in this repository"
            id={id}
            ref={list}
            // Keep the keyboard in the field.
            onMouseDown={(e) => e.preventDefault()}
          >
            {matches.map((path, i) => {
              const slash = path.lastIndexOf("/") + 1;
              return (
                <li
                  key={path}
                  id={id + "-" + i}
                  role="option"
                  aria-selected={i === active}
                  title={path}
                  onClick={() => pick(path)}
                >
                  <strong>{path.slice(slash)}</strong>
                  {slash > 0 && <small>{path.slice(0, slash)}</small>}
                </li>
              );
            })}
          </ul>
        ))}
    </div>
  );
}
