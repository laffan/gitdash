import { Icon } from "./Luna";
import { useState, useEffect, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Pin,
  GripVertical,
  ArrowLeft,
  ArrowRight,
  Tag,
  GitCommitHorizontal,
  ArrowUpRight,
  Layers,
  Orbit,
  Zap,
  Box,
  Triangle,
  Hexagon,
} from "lucide-react";
import { request, type Commit, type Release, type Repo } from "./github";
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
export function PinButton({
  repo,
  active,
  toggle,
}: {
  repo: Repo;
  active: boolean;
  toggle: () => void;
}) {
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
type Props = {
  notes: ReactNode;
  luna: boolean;
  revision: number;
  actions: ReactNode;
  account: number;
  repo: Repo;
  token: string;
  toggle: () => void;
  move: (from: number, to: number) => void;
  previous?: number;
  next?: number;
  editing: boolean;
};
export function Card({
  notes,
  luna,
  revision,
  actions,
  account,
  repo,
  token,
  toggle,
  move,
  previous,
  next,
  editing,
}: Props) {
  const [activity, setActivity] = useState(false);
  const [commits, setCommits] = useState<Commit[]>();
  const [release, setRelease] = useState<Release | null | "error">();
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const { id, name, full_name } = repo;
  const Symbol = [Orbit, Zap, Layers, Box, Triangle, Hexagon][id % 6];
  useEffect(() => {
    setError("");
    setCommits(undefined);
    setRelease(undefined);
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
    <article
      className={over ? "over" : ""}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const value = e.dataTransfer.getData("application/gitdash");
        if (value) move(Number(value), id);
      }}
    >
      <div className="cardhead">
        <Icon
          key={account + "-" + luna}
          enabled={luna}
          account={account}
          token={token}
          repo={repo}
        >
          <Symbol size={21} />
        </Icon>
        <Link repo={repo} title={full_name}>
          {name}
        </Link>
        {editing ? (
          <>
            <button
              aria-label={"Move " + name + " earlier"}
              disabled={previous === undefined}
              onClick={() => move(id, previous!)}
            >
              <ArrowLeft />
            </button>
            <button
              aria-label={"Move " + name + " later"}
              disabled={next === undefined}
              onClick={() => move(id, next!)}
            >
              <ArrowRight />
            </button>
          </>
        ) : (
          <>
            {actions}
            <PinButton repo={repo} active toggle={toggle} />
            <span
              className="grip"
              title="Drag to reorder"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("application/gitdash", String(id));
                e.dataTransfer.setDragImage(
                  e.currentTarget.closest("article")!,
                  50,
                  20,
                );
              }}
            >
              <GripVertical size={17} />
            </span>
          </>
        )}
      </div>
      <div className="cardTabs" role="group" aria-label={"View for " + name}>
        <button aria-pressed={!activity} onClick={() => setActivity(false)}>
          Notes
        </button>
        <button aria-pressed={activity} onClick={() => setActivity(true)}>
          Commits
        </button>
      </div>
      {!activity ? (
        notes
      ) : (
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
