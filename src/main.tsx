import { NoteArchive } from "./Archive";
import { Appearance } from "./Appearance";
import { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  Archive,
  Settings,
  Cloud,
  Palette,
  Sparkles,
  GitBranch,
  ListFilter,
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
  testToken,
  type PageProgress,
  type Account,
} from "./github";
import { ActiveButton, Card, Link, PinButton, RepoIcon, age } from "./Card";
import { demo } from "./demo";
import { useVault } from "./useVault";
import { LunaSettings } from "./Luna";
import { useKeyTest } from "./KeyTest";
import {
  InlineNotes,
  ProjectCard,
  type NoteTarget,
  ProjectButtons,
  type Section,
  Editor,
  CloudSetup,
  SyncSettings,
  Review,
} from "./Projects";
import type { Repo } from "./github";
import { readCache, readIcons, writeCache, clearCache } from "./cache";
import { Board } from "./Board";
import { createProject, level, setLevel, type Level } from "./vault";
import logo from "../logo.svg";
import "./viewport";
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

const tabs = [
  ["GitHub", GitBranch],
  ["Appearance", Palette],
  ["AI", Sparkles],
  ["Sync", Cloud],
] as const;
type SettingsTab = (typeof tabs)[number][0];
function App() {
  const [account, setAccount] = useState<Account>(demo);
  const vault = useVault(account.id);
  const pins = vault.data.pins;
  const [repoToEdit, edit] = useState<{ repo: NoteTarget; section: Section }>();
  const [luna, setLuna] = useState(false);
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
  const [archiveOpen, showArchive] = useState(false);
  const [review, showReview] = useState(false);
  const [tab, setTab] = useState<SettingsTab>("GitHub");
  const needsReview = !!(vault.proposal || vault.error);
  const [filter, setFilter] = useState("All");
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
  // The account that was just connected, until it syncs or the offer is closed.
  const [offer, setOffer] = useState<number>();
  useEffect(() => {
    if (vault.config) setOffer(undefined);
  }, [vault.config]);
  function addProject() {
    // Reserve negative, random 52-bit IDs so offline creations can coexist.
    const [high, low] = crypto.getRandomValues(new Uint32Array(2));
    const id = -1 - ((high & 0xfffff) * 2 ** 32 + low);
    setQuery("");
    setFilter("All");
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
  const test = useKeyTest(
    input,
    !!token,
    "token",
    async (typed) => "for " + (await testToken(typed ?? token)),
  );

  async function connect(
    action: "startup" | "save" | "refresh" | "disconnect",
  ) {
    setBusy(true);
    setError("");
    try {
      let key = token;
      if (action === "startup") {
        const enabled = invoke<boolean>("has_openai_key")
          .then(setLuna)
          .catch(() => setLuna(false));
        key = (await invoke<string | null>("load_token")) ?? "";
        // Have saved icons ready before the first cards render.
        await enabled;
        if (key) await readIcons(key).catch(() => {});
      }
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
      // Cached records can't be opened with a replacement token.
      if (action === "save") await clearCache().catch(() => {});
      if (action === "save" || action === "disconnect") {
        setQuery("");
        setFilter("All");
        setEditing(false);
        edit(undefined);
        showReview(false);
        settings.current?.close();
      }
      setToken(key);
      setAccount(data);
      if (action === "save" && data.id !== account.id) setOffer(data.id);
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
  function toggle(id: number, to: Level = "pinned") {
    void vault.edit((data) =>
      setLevel(data, id, level(data, id) === to ? undefined : to),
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
  const filtering = !!query.trim() || filter !== "All";
  const repos = account.repos
    .filter((repo) => {
      if (!matches(repo, query)) return false;
      switch (filter) {
        case "With notes":
          return !!vault.note(repo.id).trim();
        case "Pinned":
          return pins.includes(repo.id);
        case "Active":
          return level(vault.data, repo.id) === "active";
        case "Private":
          return repo.private;
        case "Public":
          return !repo.private;
        default:
          return true;
      }
    })
    .sort((a, b) =>
      sort === "Name"
        ? a.name.localeCompare(b.name)
        : sort === "Most stars"
          ? b.stargazers_count - a.stargazers_count
          : (b.pushed_at ?? "").localeCompare(a.pushed_at ?? ""),
    );
  // Searching and filtering show one list of matches.
  const active = filtering
    ? []
    : repos.filter((repo) => level(vault.data, repo.id) === "active");
  const others = active.length
    ? repos.filter((repo) => !active.includes(repo))
    : repos;
  function table(rows: Repo[]) {
    return (
      <div className="table">
        <div className="row columns">
          <span>Repository</span>
          <span>Language</span>
          <span>Stars</span>
          <span>Updated</span>
          <span>Keys</span>
          <span>Notes</span>
          <span>Active</span>
          <span>Pin</span>
        </div>
        {rows.map((repo) => {
          const current = level(vault.data, repo.id);
          return (
            <div
              key={repo.id}
              className="row"
              data-noted={!!vault.note(repo.id).trim()}
            >
              <div className="name">
                {current === "active" ? (
                  <RepoIcon
                    repo={repo}
                    account={account.id}
                    token={token}
                    luna={luna}
                    size={16}
                  />
                ) : (
                  <BookMarked size={17} />
                )}
                <Link repo={repo} title={repo.description ?? repo.full_name}>
                  <span>{repo.full_name.split("/")[0]} / </span>
                  {repo.name}
                </Link>
                {repo.private && (
                  <LockKeyhole aria-label="Private" size={13} />
                )}
              </div>
              <div className={repo.language ? "language" : undefined}>
                {repo.language ? (
                  <>
                    <i style={{ background: colors[repo.language] ?? "#999" }} />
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
              <ActiveButton
                repo={repo}
                active={current === "active"}
                toggle={() => toggle(repo.id, "active")}
              />
              <PinButton
                repo={repo}
                active={current === "pinned"}
                toggle={() => toggle(repo.id)}
              />
            </div>
          );
        })}
        {!rows.length && (
          <div className="empty">
            {filtering
              ? "No repositories match your search or filter."
              : repos.length
                ? "All of your repositories are active."
                : "No repositories available to this token."}
          </div>
        )}
      </div>
    );
  }
  function open(section: SettingsTab = needsReview ? "Sync" : "GitHub") {
    setTab(section);
    settings.current?.showModal();
    settings.current
      ?.querySelector<HTMLButtonElement>('[data-tab="' + section + '"]')
      ?.focus();
  }
  return (
    <>
      <header>
        <nav>
          <img src={logo} width="31" alt="" />
          GitDash
          <div className="tools">
            <button
              disabled={!vault.ready}
              onClick={() => showArchive(true)}
              title="Archive"
              aria-label="Archive"
            >
              <Archive size={18} />
              Archive
            </button>
            <button
              aria-label="Refresh repositories"
              title="Refresh repositories"
              disabled={busy}
              onClick={() => connect("refresh")}
            >
              <RefreshCw className={busy ? "spin" : ""} />
            </button>
            <button
              aria-label="Settings"
              className={needsReview ? "attention" : ""}
              aria-description={
                needsReview ? "Sync needs attention" : undefined
              }
              title={needsReview ? "Settings · Check sync" : "Settings"}
              onClick={() => open()}
            >
              <Settings />
            </button>
            {!token && <span className="demoLabel">Demo mode</span>}
          </div>
        </nav>
      </header>
      <main>
        {vault.error && (
          <p role="alert">
            {vault.error}{" "}
            <button onClick={() => open("Sync")}>Settings</button>
          </p>
        )}
        {error && (
          <p role="alert">
            {error} <button onClick={() => open("GitHub")}>Settings</button>
          </p>
        )}
        <div className="headline">
          <label className="search">
            <Search size={18} />
            <input
              type="search"
              ref={search}
              aria-label="Search repositories"
              placeholder="Search repositories…"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              // The list is already filtered. Put the keyboard away to show it.
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
            {query ? (
              <button
                type="button"
                title="Clear search"
                aria-label="Clear search"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => {
                  setQuery("");
                  search.current?.focus();
                }}
              >
                <X size={16} />
              </button>
            ) : (
              <kbd>/</kbd>
            )}
          </label>
          <label className="right sort filter">
            <ListFilter size={16} />
            {filter === "All" ? "Filter" : filter}
            <select
              aria-label="Filter repositories"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="All">All repositories</option>
              <option>Pinned</option>
              <option>Active</option>
              <option>With notes</option>
              <option>Private</option>
              <option>Public</option>
            </select>
          </label>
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
          </label>{" "}
          <button
            className="primary newProject"
            disabled={!vault.ready}
            onClick={addProject}
          >
            <Plus size={16} />
            New project
          </button>
        </div>
        {!filtering && (
          <>
            <section>
              <h2>Pinned</h2>
              <b>{pinned.length}</b>

              {pinned.length > 1 && (
                <button className="right" onClick={() => setEditing(!editing)}>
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
                        account={account}
                        token={token}
                        onCreated={repo => setAccount(current =>
                          current.id === account.id && !current.repos.some(item => item.id === repo.id)
                            ? { ...current, repos: [...current.repos, repo] }
                            : current
                        )}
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
        {!!active.length && (
          <>
            <section>
              <h2>Active</h2>
              <b>{active.length}</b>
            </section>
            {table(active)}
          </>
        )}
        <section>
          <h2>
            {filtering
              ? "Search results"
              : active.length
                ? "Other repositories"
                : "All repositories"}
          </h2>
          <b>{others.length}</b>
        </section>
        {table(others)}
      </main>
      {archiveOpen && (
        <NoteArchive
          vault={vault}
          demo={!account.id}
          close={() => showArchive(false)}
        />
      )}
      {repoToEdit && (
        <Editor
          repo={repoToEdit.repo}
          section={repoToEdit.section}
          vault={vault}
          demo={!account.id}
          close={() => edit(undefined)}
        />
      )}
      {offer === account.id &&
        !vault.config &&
        vault.support?.icloud === "ready" && (
          <CloudSetup vault={vault} close={() => setOffer(undefined)} />
        )}
      {review && (
        <Review
          vault={vault}
          account={account}
          close={() => showReview(false)}
          settings={() => {
            showReview(false);
            open("Sync");
          }}
        />
      )}
      <dialog
        className="preferences"
        ref={settings}
        onClose={() => {
          input.current!.value = "";
          settings.current
            ?.querySelectorAll("form")
            .forEach((form) => form.reset());
        }}
        aria-labelledby="settings-title"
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
        <div className="preferencesBody">
          <div
            role="tablist"
            aria-label="Settings sections"
            aria-orientation="vertical"
          >
            {tabs.map(([name, Symbol], i) => (
              <button
                key={name}
                id={"tab-" + i}
                data-tab={name}
                className={
                  name === "Sync" && needsReview ? "attention" : ""
                }
                role="tab"
                aria-selected={tab === name}
                aria-controls={"panel-" + i}
                tabIndex={tab === name ? 0 : -1}
                onClick={() => setTab(name)}
                onKeyDown={(e) => {
                  const next =
                    e.key === "ArrowDown" || e.key === "ArrowRight"
                      ? (i + 1) % tabs.length
                      : e.key === "ArrowUp" || e.key === "ArrowLeft"
                        ? (i + tabs.length - 1) % tabs.length
                        : e.key === "Home"
                          ? 0
                          : e.key === "End"
                            ? tabs.length - 1
                            : null;
                  if (next === null) return;
                  e.preventDefault();
                  setTab(tabs[next][0]);
                  document.getElementById("tab-" + next)?.focus();
                }}
              >
                <Symbol size={17} />
                <span>{name}</span>
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id="panel-0"
            aria-labelledby="tab-0"
            hidden={tab !== tabs[0][0]}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (input.current!.value.trim()) void connect("save");
              }}
              onReset={test.clear}
            >
              <h2>GitHub</h2>
              <p>
                {desktop
                  ? token
                    ? "Connected as " + account.login + "."
                    : "Viewing sample repositories. Connect GitHub to load your own."
                  : "This browser preview uses sample data. Open the GitDash app to connect GitHub."}
              </p>
              <label>
                GitHub personal access token
                <input
                  type="password"
                  autoComplete="off"
                  placeholder={
                    token ? "Enter a replacement token" : "github_pat_…"
                  }
                  ref={input}
                  required
                  disabled={!desktop || busy}
                  onChange={test.clear}
                />
              </label>
              <p>
                Grant read access to Contents and Metadata for the repositories
                you want to track. To use the rocket button, grant permission to create private repositories. GitDash saves the token in your system
                credential store.
              </p>
              {error && <p role="alert">{error}</p>}
              {test.result}
              <div className="actions">
                {desktop && (token || error) && (
                  <button
                    type="button"
                    disabled={busy || test.running}
                    onClick={() => connect("disconnect")}
                  >
                    Disconnect
                  </button>
                )}
                <button
                  type="button"
                  title="Check the token and its permissions with GitHub"
                  disabled={!desktop || busy || test.running}
                  onClick={test.run}
                >
                  {test.running ? "Testing…" : "Test token"}
                </button>
                <button
                  className="primary"
                  disabled={!desktop || busy || test.running}
                >
                  {busy ? "Connecting…" : "Save and connect"}
                </button>
              </div>
            </form>
          </div>
          <div
            role="tabpanel"
            id="panel-1"
            aria-labelledby="tab-1"
            hidden={tab !== tabs[1][0]}
          >
            <Appearance />
          </div>
          <div
            role="tabpanel"
            id="panel-2"
            aria-labelledby="tab-2"
            hidden={tab !== tabs[2][0]}
          >
            <LunaSettings
              enabled={luna}
              change={setLuna}
              visible={tab === "AI"}
            />
          </div>
          <div
            role="tabpanel"
            id="panel-3"
            aria-labelledby="tab-3"
            hidden={tab !== tabs[3][0]}
          >
            <SyncSettings
              key={account.id}
              account={account.id}
              vault={vault}
              review={compare}
            />
          </div>
        </div>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
