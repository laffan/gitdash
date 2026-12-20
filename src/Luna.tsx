import { useState, useEffect, useRef, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Check, Copy, Moon } from "lucide-react";
import { request, type Repo } from "./github";
import { candidates, validSha, validMime, type Asset } from "./icons";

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
}: {
  enabled: boolean;
  change: (enabled: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [message, set] = useState("");
  const [busy, wait] = useState(false);
  async function save(key: string | null) {
    wait(true);
    try {
      await invoke("save_openai_key", { key });
      change(!!key);
      input.current!.value = "";
      set(key ? "Key saved. Luna is enabled." : "Key removed.");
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
    >
      <h2>
        <Moon size={17} /> Luna
      </h2>
      <p>
        Find app icons for pinned repositories. OpenAI receives generic image
        hints and sizes, including for private repositories. API charges may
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
        placeholder={enabled ? "Saved · enter a replacement" : "sk-…"}
      />
      {message && <p role="status">{message}</p>}
      <div className="actions">
        {enabled && (
          <button type="button" disabled={busy} onClick={() => save(null)}>
            Remove key
          </button>
        )}
        <button className="primary" disabled={!isTauri() || busy}>
          Save key
        </button>
      </div>
    </form>
  );
}

type Choice = { sha: string; mime: string };
const pending = new Map<string, Promise<string | undefined>>();
const queue: Array<() => void> = [];
let running = 0;

async function find(repo: Repo, token: string, account: number) {
  const base = "/repos/" + repo.full_name + "/git/";
  const key = "icon:" + account + ":" + repo.id;
  let chosen: Choice | undefined;
  try {
    const cache = JSON.parse(localStorage.getItem(key) ?? "null");
    if (cache?.until > Date.now()) {
      if (cache.choice === null) return;
      if (validSha(cache.choice.sha) && validMime(cache.choice.mime))
        chosen = cache.choice;
    }
  } catch {
    /* Ignore malformed cache entries. */
  }
  if (!chosen) {
    const ref = encodeURIComponent(repo.default_branch || "HEAD");
    const { tree } = await request<{ tree: Asset[] }>(
      token,
      base + "trees/" + ref + "?recursive=1",
      AbortSignal.timeout(10000),
    );
    const assets = candidates(tree, repo.name);
    const index = assets.length
      ? await invoke<number | null>("select_icon", {
          candidates: assets.map((a) => a.hint),
        })
      : null;
    const asset = index === null ? undefined : assets[index];
    if (asset) chosen = { sha: asset.sha, mime: asset.mime };
    try {
      localStorage.setItem(
        key,
        JSON.stringify({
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
    const blob = await request<{
      encoding: string;
      content: string;
      size: number;
    }>(token, base + "blobs/" + chosen.sha, AbortSignal.timeout(8000));
    if (blob.encoding !== "base64" || blob.size > 524288)
      throw Error("Invalid icon");
    return "data:" + chosen.mime + ";base64," + blob.content.replace(/\s/g, "");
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

export function Icon({
  repo,
  token,
  account,
  children,
}: {
  repo: Repo;
  token: string;
  account: number;
  children: ReactNode;
}) {
  const [url, set] = useState<string>();
  const [error, fail] = useState("");
  useEffect(() => {
    let alive = true;
    if (token && account)
      lookup(repo, token, account)
        .then((value) => {
          if (alive) set(value);
        })
        .catch((err) => {
          if (alive)
            fail(
              typeof err === "string" ? err : "Luna could not load an icon.",
            );
        });
    return () => {
      alive = false;
    };
  }, [repo, token, account]);
  return url ? (
    <img
      src={url}
      alt=""
      className="appicon"
      onError={() => {
        set(undefined);
        fail("Luna could not display this icon.");
      }}
    />
  ) : (
    <div className={"mark color" + (repo.id % 6)} title={error || undefined}>
      {children}
    </div>
  );
}
