import type { Account, Commit, Release } from "./github";
const ago = (hours: number) =>
  new Date(Date.now() - hours * 3600000).toISOString();
const projects: [string, string, number, number, string][] = [
  [
    "radix-ui/primitives",
    "TypeScript",
    128,
    0.2,
    "A collection of accessible React components",
  ],
  ["tokio-rs/axum", "Rust", 64, 1, "Lightweight event streaming service"],
  ["go-gitea/gitea", "Go", 42, 3, "Backend services for Atlas"],
  [
    "mathiasbynens/dotfiles",
    "Shell",
    16,
    5,
    "Personal development environment",
  ],
  ["vercel/next.js", "TypeScript", 24, 8, "Personal website and writing"],
  ["python-pillow/Pillow", "Python", 37, 22, "Image processing experiments"],
  ["markedjs/marked", "JavaScript", 8, 28, "A simple markdown editor"],
  ["Alamofire/Alamofire", "Swift", 13, 68, "A native weather client"],
  ["prometheus/prometheus", "Go", 21, 110, "Service monitoring"],
  ["animate-css/animate.css", "CSS", 4, 150, "CSS studies"],
  ["python/cpython", "Python", 2, 340, "File utilities"],
  ["laffan/gitdash", "TypeScript", 0, 420, "GitHub dashboard"],
];
export const demo: Account = {
  login: "Demo",
  id: 0,
  repos: projects.map(
    ([full_name, language, stargazers_count, time, description], id) => ({
      id,
      name: full_name.split("/")[1],
      full_name,
      language,
      stargazers_count,
      pushed_at: ago(time),
      description,
      private: false,
    }),
  ),
};
const messages = [
  [
    "Add keyboard navigation to tabs",
    "Fix focus ring on dialog close",
    "Update component documentation",
  ],
  [
    "Improve connection pooling",
    "Retry failed events with backoff",
    "Bump tokio dependency",
  ],
  [
    "Add pagination to search results",
    "Cache frequent queries",
    "Update OpenAPI schema",
  ],
];
export function sample(id: number) {
  const commits: Commit[] = (
    messages[id] ?? ["Update README", "Configure build", "Initial commit"]
  ).map((message, i) => ({
    sha: String(i),
    commit: {
      message,
      committer: {
        date: i ? ago([0, 3, 24][i] + id * 6) : demo.repos[id].pushed_at!,
      },
    },
  }));
  const releases: Release[] =
    [["v2.4.0", "v2.3.1"], ["v0.8.2"], ["v1.6.0"]][id]?.map((tag_name, i) => ({
      tag_name,
      draft: false,
      published_at: ago(48 + id * 72 + i * 200),
    })) ?? [];
  return { commits, releases };
}
