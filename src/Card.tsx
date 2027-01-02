import { createPortal } from "react-dom";
import { Modal } from "./Projects";
import { Icon } from "./Luna";
import { memo, useState, useEffect, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Pin,
  Maximize2,
  File,
  Folder,
  ChevronRight,
  LoaderCircle,
  Tag,
  GitCommitHorizontal,
  ArrowUpRight,
  Layers,
  Orbit,
  Gem,
  Zap,
  Box,
  Triangle,
  Hexagon,
} from "lucide-react";
import {
  getDirectory,
  type DirectoryData,
  request,
  type Commit,
  type Release,
  type Repo,
} from "./github";
import { sample } from "./demo";

export function age(date?: string | null) {
  if (!date) return "";
  const mins = Math.floor((Date.now() - Date.parse(date)) / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return mins + "m ago";
  if (mins < 1440) return Math.floor(mins / 60) + "h ago";
  if (mins < 43200) return Math.floor(mins / 1440) + "d ago";
  return new Date(date).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
export function Link({
  repo,
  path = "",
  children,
  title,
}: {
  repo: Repo;
  path?: string;
  children: ReactNode;
  title?: string;
}) {
  const url = "https://github.com/" + repo.full_name + path;
  return (
    <a
      href={url}
      title={title}
      target="_blank"
      rel="noreferrer"
      onClick={(event) => {
        if (isTauri()) {
          event.preventDefault();
          void openUrl(url);
        }
      }}
    >
      {children}
    </a>
  );
}
type LevelProps = { repo: Repo; active: boolean; toggle: () => void };
export function PinButton({ repo, active, toggle }: LevelProps) {
  const label = (active ? "Unpin " : "Pin ") + repo.full_name;
  return (
    <button
      title={label}
      aria-label={label}
      className={active ? "active" : ""}
      onClick={toggle}
    >
      <Pin size={17} fill={active ? "currentColor" : "none"} />
    </button>
  );
}
export function ActiveButton({ repo, active, toggle }: LevelProps) {
  const label = active
    ? "Remove " + repo.full_name + " from active"
    : "Mark " + repo.full_name + " as active";
  return (
    <button
      title={label}
      aria-label={label}
      className={active ? "active" : ""}
      onClick={toggle}
    >
      <Zap size={17} fill={active ? "currentColor" : "none"} />
    </button>
  );
}
/** The repository's app icon, or a symbol when there is none. */
export function RepoIcon({
  repo,
  account,
  token,
  luna,
  size,
}: {
  repo: Repo;
  account: number;
  token: string;
  luna: boolean;
  size: number;
}) {
  const Symbol = [Orbit, Gem, Layers, Box, Triangle, Hexagon][repo.id % 6];
  return (
    <Icon
      key={account + "-" + luna}
      enabled={luna}
      account={account}
      token={token}
      repo={repo}
    >
      <Symbol size={size} />
    </Icon>
  );
}
type Props = {
  noted: boolean;
  notes: ReactNode;
  luna: boolean;
  revision: number;
  actions: ReactNode;
  account: number;
  repo: Repo;
  token: string;
  toggle: () => void;
  controls: ReactNode;
  editing: boolean;
};
export function Card({
  noted,
  notes,
  luna,
  revision,
  actions,
  account,
  repo,
  token,
  toggle,
  controls,
  editing,
}: Props) {
  const [tab, setTab] = useState("Notes");
  const [commits, setCommits] = useState<Commit[]>();
  const [release, setRelease] = useState<Release | null | "error">();
  const [error, setError] = useState("");

  const { id, name, full_name } = repo;
  useEffect(() => {
    setError("");

    if (!token) {
      const data = sample(id);
      setCommits(data.commits);
      setRelease(data.releases[0] ?? null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const base = "/repos/" + full_name;
    request<Commit[]>(token, base + "/commits?per_page=3", signal)
      .then(setCommits)
      .catch((e) => {
        if (!signal.aborted) setError(e.message);
      });
    request<Release[]>(token, base + "/releases?per_page=100", signal)
      .then((rows) => setRelease(rows.find((r) => !r.draft) ?? null))
      .catch(() => {
        if (!signal.aborted) setRelease("error");
      });
    return () => controller.abort();
  }, [token, id, full_name, revision]);
  return (
    <article data-noted={noted}>
      <div className="repoHeading">
        <RepoIcon
          repo={repo}
          account={account}
          token={token}
          luna={luna}
          size={31}
        />
        <div className="cardhead">
          <Link repo={repo} title={full_name}>
            {name}
          </Link>
          {!editing && (
            <>
              {actions}
              <PinButton repo={repo} active toggle={toggle} />
            </>
          )}
          {controls}
        </div>
        <div className="cardTabs" role="group" aria-label={"View for " + name}>
          {["Notes", "Commits", "Files"].map((name) => (
            <button
              key={name}
              aria-pressed={tab === name}
              onClick={() => setTab(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <FilePanel repo={repo} active={tab === "Files"}>
        <Directory
          key={JSON.stringify([
            account,
            full_name,
            repo.pushed_at,
            repo.default_branch,
            revision,
          ])}
          repo={repo}
          token={token}
          active={tab === "Files"}
        />
      </FilePanel>
      {tab === "Notes" && notes}
      {tab === "Commits" && (
        <div className="history">
          {error ? (
            <span>{error}</span>
          ) : !commits ? (
            "Loading commits…"
          ) : !commits.length ? (
            "No commits yet"
          ) : (
            commits.map(({ commit, sha }) => (
              <Link
                key={sha}
                repo={repo}
                path={token ? "/commit/" + sha : "/commits"}
                title={commit.message}
              >
                <GitCommitHorizontal size={16} />
                <span>{commit.message.split("\n")[0]}</span>
                <time>{age(commit.committer?.date)}</time>
              </Link>
            ))
          )}
        </div>
      )}
      <footer>
        {release === "error" ? (
          <span>Releases unavailable</span>
        ) : release ? (
          <Link
            repo={repo}
            path={
              token
                ? "/releases/tag/" + encodeURIComponent(release.tag_name)
                : "/releases"
            }
          >
            <Tag size={15} />
            <strong>{release.tag_name}</strong>
            <time>{age(release.published_at)}</time>
          </Link>
        ) : (
          <span>
            {release === null ? "No published releases" : "Loading releases…"}
          </span>
        )}
        <Link repo={repo} path="/releases">
          Releases <ArrowUpRight size={14} />
        </Link>
      </footer>
    </article>
  );
}

// Move the same tree between the card and dialog to preserve open folders,
// scroll position and in-flight requests.
function FilePanel({
  repo,
  active,
  children,
}: {
  repo: Repo;
  active: boolean;
  children: ReactNode;
}) {
  const [expanded, expand] = useState(false);
  const [tree] = useState(() => {
    const node = document.createElement("div");
    node.className = "files";
    return node;
  });
  const host = (node: HTMLDivElement | null) => {
    if (node && tree.parentNode !== node) node.appendChild(tree);
  };
  return (
    <>
      <div className="filePanel" hidden={!active}>
        {!expanded && <div ref={host} />}
        <button
          className="expandFiles"
          title="Expand files"
          aria-label={"Expand files for " + repo.full_name}
          onClick={() => expand(true)}
        >
          <Maximize2 size={15} />
        </button>
      </div>
      {expanded && (
        <Modal expanded title={repo.full_name} close={() => expand(false)}>
          <div className="editorTitle">
            <Folder size={16} /> Files
          </div>
          <div className="fileHost" ref={host} />
          <div className="actions">
            <button className="primary" onClick={() => expand(false)}>
              Done
            </button>
          </div>
        </Modal>
      )}
      {createPortal(children, tree)}
    </>
  );
}

// Keep a loaded directory mounted when collapsed or switching tabs.
const Directory = memo(function Directory({
  repo,
  token,
  active,
  sha,
  path = "",
}: {
  repo: Repo;
  token: string;
  active: boolean;
  sha?: string;
  path?: string;
}) {
  const [data, setData] = useState<DirectoryData>();
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const visible = sha ? open : active;
  useEffect(() => {
    if (!visible || data || error) return;
    if (!token) {
      setData({
        tree: sha
          ? [{ path: "main.ts", type: "blob", sha: "sample" }]
          : [
              { path: "src", type: "tree", sha: "src" },
              { path: "README.md", type: "blob", sha: "readme" },
            ],
      });
      return;
    }
    const controller = new AbortController();
    getDirectory(token, repo, sha, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [visible, data, error, token, repo, sha]);
  const spinner = visible && !data && !error && (
    <LoaderCircle
      className="spin"
      size={14}
      aria-label="Loading files"
      role="status"
    />
  );
  return (
    <>
      {sha ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <ChevronRight size={13} />
          <Folder size={15} />
          <span>{path.split("/").pop()}</span>
          {spinner}
        </button>
      ) : (
        spinner
      )}
      <div hidden={!visible} className={sha ? "children" : undefined}>
        {error && (
          <button title={error} onClick={() => setError("")}>
            Couldn't load files · Retry
          </button>
        )}
        {data?.tree.length === 0 && "Empty folder"}
        {data?.tree.map((item) => {
          const child = path ? path + "/" + item.path : item.path;
          return item.type === "tree" ? (
            <Directory
              key={item.path}
              repo={repo}
              token={token}
              sha={item.sha}
              path={child}
              active={active}
            />
          ) : (
            <Link
              key={item.path}
              repo={repo}
              title={child}
              path={
                token
                  ? "/blob/HEAD/" +
                    child.split("/").map(encodeURIComponent).join("/")
                  : ""
              }
            >
              <File size={14} />
              <span>{item.path}</span>
            </Link>
          );
        })}
        {data?.truncated && (
          <Link
            repo={repo}
            path={
              "/tree/HEAD/" + path.split("/").map(encodeURIComponent).join("/")
            }
          >
            View full folder on GitHub
          </Link>
        )}
      </div>
    </>
  );
});
