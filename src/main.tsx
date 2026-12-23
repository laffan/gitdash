import { Appearance } from "./Appearance";
import { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  Settings,
  Bell,
  BellDot,
  RefreshCw,
  LoaderCircle,
  Search,
  ArrowDownUp,
  Star,
  LockKeyhole,
  BookMarked,
  X,
  ChevronDown,
  Pin,
  Plus,
  Check,
} from "lucide-react";
import {
  getAccount,
  reconcileAccount,
  matches,
  reorder,
  type PageProgress,
  type Account,
} from "./github";
import { Card, Link, PinButton, age } from "./Card";
import { demo } from "./demo";
import { useVault } from "./useVault";
import { LunaSettings } from "./Luna";
import {
  InlineNotes,
  ProjectCard,
  type NoteTarget,
  ProjectButtons,
  type Section,
  Editor,
  SyncSettings,
  Review,
} from "./Projects";
import type { Repo } from "./github";
import { readCache, writeCache, clearCache } from "./cache";
import { Board } from "./Board";
import { createProject } from "./vault";
import logo from "../logo.svg";
import "./style.css";

const desktop = isTauri();
const colors: Record<string, string> = {
  TypeScript: "#3178c6",
  Rust: "#df916b",
  Go: "#00add8",
  Python: "#3775a8",
  Swift: "#f05138",
  Shell: "#84c44a",
  JavaScript: "#edcc37",
  CSS: "#8051b6",
  HTML: "#e34c26",
  Ruby: "#bb2828",
  Java: "#b07219",
};
function Loading({ pages }: { pages?: PageProgress }) {
  return (
    <main className="loading" role="status">
      {pages ? (
        <>
          <progress
            aria-label="Repository pages loaded"
            max={pages.total}
            value={pages.loaded}
          />
          <span>
            Loading repositories · {pages.loaded} of {pages.total} pages
          </span>
        </>
      ) : (
        <>
          <LoaderCircle className="spin" size={32} aria-hidden="true" />
          <span>Loading repositories…</span>
        </>
      )}
    </main>
  );
}

function App() {
  const [account, setAccount] = useState<Account>(demo);
  const vault = useVault(account.id);
  const pins = vault.data.pins;
  const [repoToEdit, edit] = useState<{ repo: NoteTarget; section: Section }>();
  const [luna, setLuna] = useState(false);
  useEffect(() => {
    if (desktop)
      invoke<boolean>("has_openai_key")
        .then(setLuna)
        .catch(() => setLuna(false));
  }, []);
  function buttons(repo: Repo, showNotes = true) {
    return (
      <ProjectButtons
        showNotes={showNotes}
        disabled={!vault.ready}
        repo={repo}
        project={vault.data.projects[repo.id]}
        open={(section) => edit({ repo, section })}
      />
    );
  }
  const [review, showReview] = useState(false);
  const alert = vault.proposal
    ? "Review sync changes"
    : vault.error
      ? "Sync error"
      : "File sync";
  function compare() {
    settings.current?.close();
    showReview(true);
  }
  const [token, setToken] = useState("");
  const [pages, setPages] = useState<PageProgress>();
  const [starting, setStarting] = useState(desktop);
  const [busy, setBusy] = useState(desktop);
  const [error, setError] = useState("");
  const [newId, setNewId] = useState<number>();
  function addProject() {
    // Reserve negative, random 52-bit IDs so offline creations can coexist.
    const [high, low] = crypto.getRandomValues(new Uint32Array(2));
    const id = -1 - ((high & 0xfffff) * 2 ** 32 + low);
    setNewId(id);
    setEditing(false);
    void vault.edit((data) => createProject(data, id));
  }
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("Recently updated");
  const [revision, setRevision] = useState(0);
  const cached = useRef<Account | undefined>(undefined);
  const search = useRef<HTMLInputElement>(null);
  const settings = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);

  async function connect(
    action: "startup" | "save" | "refresh" | "disconnect",
  ) {
    setBusy(true);
    setError("");
    try {
      let key = token;
      if (action === "startup")
        key = (await invoke<string | null>("load_token")) ?? "";
      if (action === "save") key = input.current!.value.trim();
      if (action === "disconnect") key = "";
      if (action === "startup" && key) {
        cached.current = await readCache(key).catch(() => undefined);
        if (cached.current) {
          setToken(key);
          setAccount(cached.current);
          setStarting(false);
        }
      }
      const previous = action === "save" ? undefined : cached.current;
      const data = key
        ? reconcileAccount(
            previous,
            await getAccount(
              key,
              action === "startup" && !previous ? setPages : undefined,
            ),
          )
        : demo;
      if (action === "save" || action === "disconnect")
        await invoke("save_token", { token: key || null });
      if (action === "save" || action === "disconnect") {
        setQuery("");
        setEditing(false);
        edit(undefined);
        showReview(false);
        settings.current?.close();
      }
      setToken(key);
      setAccount(data);
      if (action === "refresh") setRevision((r) => r + 1);
      if (key) {
        try {
          await writeCache(key, data, previous);
          cached.current = data;
        } catch {
          cached.current = undefined;
          setError(
            "Could not cache repositories. Notes are stored separately.",
          );
        }
      } else if (action === "disconnect") {
        cached.current = undefined;
        await clearCache();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPages(undefined);
      setBusy(false);
      setStarting(false);
    }
  }
  useEffect(() => {
    if (desktop) void connect("startup");
    function shortcut(e: KeyboardEvent) {
      if (
        e.key === "/" &&
        !document.querySelector("dialog[open]") &&
        !document.activeElement?.matches("input, textarea, [contenteditable]")
      ) {
        e.preventDefault();
        search.current?.focus();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  function update(change: (ids: number[]) => number[]) {
    return vault.edit((data) => ({ ...data, pins: change(data.pins) }));
  }
  function toggle(id: number) {
    update((ids) =>
      ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id],
    );
  }
  useEffect(() => {
    if (pins.length < 2) setEditing(false);
  }, [pins.length]);
  if (starting || (!vault.ready && !vault.error))
    return <Loading pages={pages} />;
  const byId = new Map(account.repos.map((repo) => [repo.id, repo]));
  const pinned = pins.flatMap((id) => {
    const name =
      id < 0
        ? vault.data.projects[id]?.title || "Untitled project"
        : byId.get(id)?.name;
    return name ? [{ id, name }] : [];
  });
  const repos = account.repos
    .filter((repo) => matches(repo, query))
    .sort((a, b) =>
      sort === "Name"
        ? a.name.localeCompare(b.name)
        : sort === "Most stars"
          ? b.stargazers_count - a.stargazers_count
          : (b.pushed_at ?? "").localeCompare(a.pushed_at ?? ""),
    );
  const open = () => settings.current?.showModal();
  return (
    <>
      <header>
        <nav>
          <img src={logo} width="31" alt="" />
          GitDash
          <div className="tools">
            <button
              aria-label="Refresh repositories"
              title="Refresh repositories"
              disabled={busy}
              onClick={() => connect("refresh")}
            >
              <RefreshCw className={busy ? "spin" : ""} />
            </button>
            <button
              aria-label={alert}
              title={alert}
              className={vault.proposal || vault.error ? "attention" : ""}
              onClick={compare}
            >
              {vault.proposal || vault.error ? <BellDot /> : <Bell />}
            </button>
            <button aria-label="Settings" title="Settings" onClick={open}>
              <Settings />
            </button>
            {!token && <span className="demoLabel">Demo mode</span>}
          </div>
        </nav>
      </header>
      <main>
        {vault.error && (
          <p role="alert">
            {vault.error} <button onClick={compare}>Check sync</button>
          </p>
        )}
        {error && (
          <p role="alert">
            {error} <button onClick={open}>Settings</button>
          </p>
        )}
        <div className="headline">
          <h1>Repositories</h1>
          <label className="search">
            <Search size={18} />
            <input
              type="search"
              ref={search}
              aria-label="Search repositories"
              placeholder="Search repositories…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {!query && <kbd>/</kbd>}
          </label>
        </div>
        {!query.trim() && (
          <>
            <section>
              <h2>Pinned</h2>
              <b>{pinned.length}</b>
              <button
                className="right"
                disabled={!vault.ready}
                onClick={addProject}
              >
                <Plus size={16} />
                New project
              </button>
              {pinned.length > 1 && (
                <button onClick={() => setEditing(!editing)}>
                  {editing ? <Check size={15} /> : <ArrowDownUp size={15} />}
                  {editing ? "Done" : "Reorder"}
                </button>
              )}
            </section>
            {pinned.length ? (
              <Board
                key={account.id}
                cards={pinned}
                editing={editing}
                move={(a, b) => update((ids) => reorder(ids, a, b))}
              >
                {(id, controls) => {
                  if (id < 0)
                    return (
                      <ProjectCard
                        id={id}
                        vault={vault}
                        controls={controls}
                        focus={newId === id}
                        expand={(repo) => edit({ repo, section: "notes" })}
                      />
                    );
                  const repo = byId.get(id)!;
                  return (
                    <Card
                      controls={controls}
                      revision={revision}
                      repo={repo}
                      token={token}
                      account={account.id}
                      luna={luna}
                      notes={
                        <InlineNotes
                          vault={vault}
                          repo={repo}
                          expand={() => edit({ repo, section: "notes" })}
                        />
                      }
                      noted={!!vault.note(id).trim()}
                      actions={buttons(repo, false)}
                      editing={editing}
                      toggle={() => toggle(repo.id)}
                    />
                  );
                }}
              </Board>
            ) : (
              <div className="empty">
                <Pin size={18} /> Pin a repository to see notes, commits and
                releases here.
              </div>
            )}
          </>
        )}
        <section>
          <h2>{query.trim() ? "Search results" : "All repositories"}</h2>
          <b>{repos.length}</b>
          <label className="right sort">
            {sort}
            <ChevronDown size={15} />
            <select
              aria-label="Sort repositories"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option>Recently updated</option>
              <option>Name</option>
              <option>Most stars</option>
            </select>
          </label>
        </section>
        <div className="table">
          <div className="row columns">
            <span>Repository</span>
            <span>Language</span>
            <span>Stars</span>
            <span>Updated</span>
            <span>Keys</span>
            <span>Notes</span>
            <span>Pin</span>
          </div>
          {repos.map((repo) => {
            const active = pins.includes(repo.id);
            return (
              <div
                key={repo.id}
                className="row"
                data-noted={!!vault.note(repo.id).trim()}
              >
                <div className="name">
                  <BookMarked size={17} />
                  <Link repo={repo} title={repo.description ?? repo.full_name}>
                    <span>{repo.full_name.split("/")[0]} / </span>
                    {repo.name}
                  </Link>
                  {repo.private && (
                    <LockKeyhole aria-label="Private" size={13} />
                  )}
                </div>
                <div>
                  {repo.language ? (
                    <>
                      <i
                        style={{ background: colors[repo.language] ?? "#999" }}
                      />
                      {repo.language}
                    </>
                  ) : (
                    "—"
                  )}
                </div>
                <div>
                  <Star size={15} />
                  {repo.stargazers_count.toLocaleString()}
                </div>
                <time>{age(repo.pushed_at) || "—"}</time>
                {buttons(repo)}
                <PinButton
                  repo={repo}
                  active={active}
                  toggle={() => toggle(repo.id)}
                />
              </div>
            );
          })}
          {!repos.length && (
            <div className="empty">
              {query
                ? "No repositories match your search."
                : "No repositories available to this token."}
            </div>
          )}
        </div>
      </main>
      {repoToEdit && (
        <Editor
          repo={repoToEdit.repo}
          section={repoToEdit.section}
          vault={vault}
          demo={!account.id}
          close={() => edit(undefined)}
        />
      )}
      {review && (
        <Review
          vault={vault}
          account={account}
          close={() => showReview(false)}
          settings={() => {
            showReview(false);
            open();
          }}
        />
      )}
      <dialog
        ref={settings}
        onClose={() => {
          input.current!.value = "";
          settings.current
            ?.querySelectorAll("form")
            .forEach((form) => form.reset());
        }}
        aria-labelledby="settings-title"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (input.current!.value.trim()) void connect("save");
          }}
        >
          <section>
            <h2 id="settings-title">Settings</h2>
            <button
              type="button"
              aria-label="Close"
              className="right"
              onClick={() => settings.current?.close()}
            >
              <X />
            </button>
          </section>
          <Appearance />
          <p>
            {desktop
              ? token
                ? "Connected as " + account.login + "."
                : "Viewing sample repositories. Connect GitHub to load your own."
              : "This browser preview uses sample data. Open the Tauri desktop app to connect GitHub."}
          </p>
          <label>
            GitHub personal access token
            <input
              type="password"
              autoComplete="off"
              placeholder={token ? "Enter a replacement token" : "github_pat_…"}
              ref={input}
              required
              disabled={!desktop || busy}
            />
          </label>
          <p>
            Grant read access to Contents and Metadata for the repositories you
            want to track. GitDash saves the token in your system credential
            store.
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            {desktop && (token || error) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => connect("disconnect")}
              >
                Disconnect
              </button>
            )}
            <button className="primary" disabled={!desktop || busy}>
              {busy ? "Connecting…" : "Save and connect"}
            </button>
          </div>
        </form>
        <LunaSettings enabled={luna} change={setLuna} />
        <SyncSettings
          key={account.id}
          account={account.id}
          vault={vault}
          review={compare}
        />
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
