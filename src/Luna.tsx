import { useState, useEffect, useRef, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Check, Copy, Sparkles, X, RotateCcw } from "lucide-react";
import { request, type Repo } from "./github";
import {
  iconPath,
  imagePaths,
  candidates,
  validSha,
  validMime,
  type Asset,
} from "./icons";
import { useKeyTest } from "./KeyTest";
import { modelChoices, savedModel, type Model } from "./models";
import { PathInput, type ImageFiles } from "./PathInput";
import { savedIcon, saveIcon, type SavedIcon } from "./cache";

export function CopyKey({ value, label }: { value?: string; label: string }) {
  const [status, set] = useState("");
  useEffect(() => {
    if (status) {
      const timer = setTimeout(() => set(""), 2000);
      return () => clearTimeout(timer);
    }
  }, [status]);
  return (
    <button
      className="copy"
      type="button"
      title={"Copy " + label}
      aria-label={"Copy " + label}
      onClick={async () => {
        try {
          await invoke("copy_key", { value: value ?? null });
          set("Copied");
        } catch {
          set("Copy failed");
        }
      }}
    >
      <span role="status">{status}</span>
      {status === "Copied" ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );
}

export function LunaSettings({
  enabled,
  change,
  visible,
}: {
  enabled: boolean;
  change: (enabled: boolean) => void;
  visible: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [message, set] = useState("");
  const [busy, wait] = useState(false);
  const [model, choose] = useState(savedModel);
  // Undefined until they are listed and null when they can't be.
  const [models, setModels] = useState<Model[] | null>();
  const [saves, count] = useState(0);
  useEffect(() => {
    if (!enabled || !visible) return;
    let current = true;
    invoke<Model[]>("list_models")
      .catch(() => null)
      .then((found) => {
        if (current) setModels(found);
      });
    return () => {
      current = false;
    };
  }, [enabled, visible, saves]);
  const test = useKeyTest(input, enabled, "key", async (key) => {
    set("");
    await invoke("test_openai_key", { key, model });
    return "with " + model;
  });
  async function save(key: string | null) {
    wait(true);
    test.clear();
    try {
      await invoke("save_openai_key", { key });
      change(!!key);
      count((n) => n + 1);
      input.current!.value = "";
      set(key ? "Key saved. AI is enabled." : "Key removed.");
    } catch {
      set("Could not update the system credential store.");
    } finally {
      wait(false);
    }
  }
  return (
    <form
      className="sync-settings"
      onSubmit={(e) => {
        e.preventDefault();
        const value = input.current!.value.trim();
        if (value) void save(value);
      }}
      onReset={test.clear}
    >
      <h2>
        <Sparkles size={17} /> AI
      </h2>
      <p>
        Find app icons for pinned and active repositories. OpenAI receives generic
        image hints and sizes, including for private repositories. API charges may
        apply.
      </p>
      <div className="keyheading">
        <label htmlFor="openai">OpenAI API key</label>
        {enabled && <CopyKey label="saved OpenAI key" />}
      </div>
      <input
        id="openai"
        type="password"
        autoComplete="off"
        required
        ref={input}
        disabled={!isTauri() || busy}
        onChange={test.clear}
        placeholder={enabled ? "Saved · enter a replacement" : "sk-…"}
      />
      <label className="modelPicker">
        Model
        <select
          value={model}
          disabled={!enabled || busy || test.running}
          onChange={(e) => {
            localStorage.setItem("ai-model", e.target.value);
            choose(e.target.value);
            test.clear();
          }}
        >
          {modelChoices(models ?? undefined, model).map(({ id, note }) => (
            <option key={id} value={id}>
              {id + (note && " (" + note + ")")}
            </option>
          ))}
        </select>
      </label>
      {enabled && models === null && (
        <p>
          Couldn’t list OpenAI’s models. A restricted key needs permission to
          read them.
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {test.result}
      <div className="actions">
        {enabled && (
          <button
            type="button"
            disabled={busy || test.running}
            onClick={() => save(null)}
          >
            Remove key
          </button>
        )}
        <button
          type="button"
          title="Send OpenAI a tiny request with this key"
          disabled={!isTauri() || busy || test.running}
          onClick={test.run}
        >
          {test.running ? "Testing…" : "Test key"}
        </button>
        <button
          className="primary"
          disabled={!isTauri() || busy || test.running}
        >
          Save key
        </button>
      </div>
    </form>
  );
}

type Choice = { sha: string; mime: string };
const pending = new Map<string, Promise<SavedIcon | undefined>>();
const queue: Array<() => void> = [];
let running = 0;

async function find(repo: Repo, token: string, account: number) {
  const base = "/repos/" + repo.full_name + "/git/";
  const key = "icon:" + account + ":" + repo.id;
  let chosen: Choice | undefined;
  try {
    const cache = JSON.parse(localStorage.getItem(key) ?? "null");
    if (cache?.until > Date.now()) {
      // Retry older misses that may have skipped large icons.
      if (cache.choice === null && cache.version === 2) return;
      if (validSha(cache.choice?.sha) && validMime(cache.choice.mime))
        chosen = cache.choice;
    }
  } catch {
    /* Ignore malformed cache entries. */
  }
  if (!chosen) {
    chosen = await suggest(repo, token);
    try {
      localStorage.setItem(
        key,
        JSON.stringify({
          version: 2,
          choice: chosen ?? null,
          until: Date.now() + 86400000 * 7,
        }),
      );
    } catch {
      /* Cache is optional. */
    }
  }
  if (!chosen) return;
  try {
    return await download(repo, token, base, chosen);
  } catch (err) {
    localStorage.removeItem(key);
    throw err;
  }
}

function lookup(repo: Repo, token: string, account: number) {
  const key = account + ":" + repo.id;
  const existing = pending.get(key);
  if (existing) return existing;
  const task = (async () => {
    if (running >= 2) await new Promise<void>((resolve) => queue.push(resolve));
    running++;
    try {
      return await find(repo, token, account);
    } finally {
      running--;
      queue.shift()?.();
      pending.delete(key);
    }
  })();
  pending.set(key, task);
  return task;
}

// Every file on the default branch. Huge repositories come back truncated.
function getTree(repo: Repo, token: string, signal: AbortSignal) {
  const ref = encodeURIComponent(repo.default_branch || "HEAD");
  return request<{ tree: Asset[]; truncated?: boolean }>(
    token,
    "/repos/" + repo.full_name + "/git/trees/" + ref + "?recursive=1",
    signal,
  );
}
async function suggest(
  repo: Repo,
  token: string,
  instruction?: string,
) {
  const { tree } = await getTree(repo, token, AbortSignal.timeout(10000));
  const assets = candidates(tree, repo.name, instruction);
  const index = assets.length
    ? await invoke<number | null>("select_icon", {
        instruction,
        model: savedModel(),
        candidates: assets.map((a) => a.hint),
      })
    : null;
  const asset = index === null ? undefined : assets[index];
  return asset ? { sha: asset.sha, mime: asset.mime } : undefined;
}
// A blob never changes, so a saved copy with the same SHA is always current.
async function download(
  repo: Repo,
  token: string,
  base: string,
  chosen: Choice,
): Promise<SavedIcon> {
  const saved = savedIcon(repo.id);
  if (saved?.sha === chosen.sha) return saved;
  const blob = await request<{
    encoding: string;
    content: string;
  }>(token, base + "blobs/" + chosen.sha);
  if (blob.encoding !== "base64" || !blob.content) throw Error("Invalid icon");
  return {
    sha: chosen.sha,
    url: "data:" + chosen.mime + ";base64," + blob.content.replace(/\s/g, ""),
  };
}

type Preference = { original?: boolean; choice?: Choice };
function preference(key: string): Preference {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
    return {
      original: saved.original === true,
      choice:
        validSha(saved.choice?.sha) && validMime(saved.choice?.mime)
          ? saved.choice
          : undefined,
    };
  } catch {
    return {};
  }
}

// A manual choice needs its exact image. Otherwise keep showing the last
// automatic one while AI checks for a replacement.
function current(id: number, { choice }: Preference, enabled: boolean) {
  const saved = savedIcon(id);
  return (choice ? saved?.sha === choice.sha : enabled) ? saved : undefined;
}

export function Icon({
  repo,
  token,
  account,
  enabled,
  children,
}: {
  repo: Repo;
  token: string;
  account: number;
  enabled: boolean;
  children: ReactNode;
}) {
  const key = "iconPreference:" + account + ":" + repo.id;
  const base = "/repos/" + repo.full_name;
  const [pref, setPref] = useState(() => preference(key));
  const [url, set] = useState(() =>
    token ? current(repo.id, pref, enabled)?.url : undefined,
  );
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [mode, choose] = useState<"instructions" | "path">(
    enabled ? "instructions" : "path",
  );
  const [input, setInput] = useState("");
  const [opened, setOpened] = useState(false);
  const [files, setFiles] = useState<ImageFiles | null>();
  const listing = opened && mode === "path" && !!token;
  useEffect(() => {
    if (!listing) return;
    const controller = new AbortController();
    // Keep an earlier list while checking for new files.
    setFiles((files) => files ?? undefined);
    getTree(repo, token, controller.signal)
      .then(({ tree, truncated }) => {
        if (!controller.signal.aborted)
          setFiles({ paths: imagePaths(tree, repo.name), partial: !!truncated });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFiles((files) => files ?? null);
      });
    return () => controller.abort();
  }, [listing, repo, token]);
  const popup = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const generation = useRef(0);
  useEffect(() => {
    const id = ++generation.current;
    if (!token || pref.original) return;
    const load = pref.choice
      ? download(repo, token, base + "/git/", pref.choice)
      : enabled
        ? lookup(repo, token, account)
        : null;
    load
      ?.then((icon) => {
        if (id !== generation.current) return;
        set(icon?.url);
        // Icons are a disposable cache, so a failed write only costs a download.
        if (icon !== savedIcon(repo.id))
          void saveIcon(token, repo.id, icon).catch(() => {});
      })
      .catch((err) => {
        if (id === generation.current && !current(repo.id, pref, enabled))
          fail(
            typeof err === "string"
              ? err
              : "Could not load this repository icon.",
          );
      });
    return () => {
      generation.current++;
    };
  }, [repo, token, account, enabled, base, pref]);
  function open() {
    const dialog = popup.current!,
      rect = trigger.current!.getBoundingClientRect();
    dialog.showModal();
    setOpened(true);
    // Variables, so that the stylesheet can centre it on a phone instead.
    dialog.style.setProperty(
      "--left",
      Math.max(
        8,
        Math.min(rect.left, window.innerWidth - dialog.offsetWidth - 8),
      ) + "px",
    );
    dialog.style.setProperty(
      "--top",
      Math.max(
        8,
        Math.min(
          rect.bottom + 6,
          window.innerHeight - dialog.offsetHeight - 62,
        ),
      ) + "px",
    );
    dialog.querySelector("input")?.focus();
  }
  function apply(next: Preference) {
    localStorage.setItem(key, JSON.stringify(next));
    generation.current++;
    setPref(next);
    fail("");
    setInput("");
    popup.current?.close();
  }
  async function correct() {
    const text = input.trim();
    if (!text) return;
    const id = ++generation.current;
    wait(true);
    fail("");
    try {
      let choice: Choice | undefined;
      if (mode === "path") {
        const path = iconPath(text);
        const file = await request<Asset>(
          token,
          base + "/contents/" + path.encoded,
        );
        if (file.type !== "file" || !validSha(file.sha) || file.size <= 0)
          throw Error("Choose a non-empty image file.");
        choice = { mime: path.mime, sha: file.sha };
      } else {
        choice = await suggest(repo, token, text);
        if (!choice)
          throw Error(
            "No matching icon. Try another description or an exact path.",
          );
      }
      const image = new Image();
      const icon = await download(repo, token, base + "/git/", choice);
      image.src = icon.url;
      await image.decode();
      if (id === generation.current) {
        apply({ choice });
        void saveIcon(token, repo.id, icon).catch(() => {});
        set(icon.url);
      }
    } catch (err) {
      if (id === generation.current)
        fail(err instanceof Error ? err.message : String(err));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        className="iconTrigger"
        ref={trigger}
        aria-label={"Change icon for " + repo.full_name}
        title="Change repository icon"
        onClick={open}
      >
        {url && !pref.original ? (
          <img
            src={url}
            className="appicon"
            alt=""
            onError={() => {
              set(undefined);
              void saveIcon(token, repo.id).catch(() => {});
              fail("Could not display this image.");
            }}
          />
        ) : (
          <span className={"mark color" + (repo.id % 6)}>{children}</span>
        )}
      </button>
      <dialog
        ref={popup}
        className="iconPopup"
        aria-label="Repository icon"
        onClose={() => {
          setOpened(false);
          if (busy) generation.current++;
        }}
        onClick={(e) => {
          if (e.target === popup.current) popup.current.close();
        }}
      >
        <div>
          <section>
            <h2>Repository icon</h2>
            <button
              aria-label="Close"
              className="right"
              onClick={() => popup.current?.close()}
            >
              <X size={16} />
            </button>
          </section>
          {token ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void correct();
              }}
            >
              <div className="cardTabs">
                {(["instructions", "path"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    disabled={busy}
                    aria-pressed={mode === value}
                    onClick={() => {
                      choose(value);
                      setInput("");
                      fail("");
                    }}
                  >
                    {value === "path" ? "File path" : "Ask AI"}
                  </button>
                ))}
              </div>
              {mode === "path" ? (
                <PathInput
                  files={files}
                  disabled={busy}
                  value={input}
                  onChange={setInput}
                />
              ) : (
                <input
                  required
                  aria-label="Icon instructions"
                  maxLength={300}
                  disabled={busy || !enabled}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Try the dark iOS app icon"
                />
              )}
              <p>
                {mode === "path"
                  ? "Type to search the repository’s images. Only GitHub receives this path."
                  : enabled
                    ? "Your instructions will be sent to OpenAI. Leave out secrets."
                    : "Add an OpenAI key in Settings to use this."}
              </p>
              {error && <p role="alert">{error}</p>}
              <button className="primary" disabled={busy || !input.trim()}>
                {busy
                  ? "Checking…"
                  : mode === "path"
                    ? "Use image"
                    : "Find icon"}
              </button>
            </form>
          ) : (
            <p>Connect GitHub to choose a repository image or ask AI.</p>
          )}
          {(enabled || pref.choice) && (
            <button
              className="restore"
              disabled={busy}
              onClick={() => {
                try {
                  apply({ ...pref, original: !pref.original });
                } catch {
                  fail("Could not save icon preference.");
                }
              }}
            >
              <RotateCcw size={14} />
              {pref.original ? "Use repository icon" : "Use original icon"}
            </button>
          )}
        </div>
      </dialog>
    </>
  );
}
