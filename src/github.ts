export type Repo = {
  id: number;
  full_name: string;
  default_branch?: string;
  name: string;
  private: boolean;
  language: string | null;
  stargazers_count: number;
  pushed_at: string | null;
  description: string | null;
};
export type Account = { login: string; id: number; repos: Repo[] };
export type Commit = {
  sha: string;
  commit: { message: string; committer: { date: string } | null };
};
export type Release = {
  tag_name: string;
  published_at: string | null;
  draft: boolean;
};

export async function request<T>(
  token: string,
  path: string,
  signal?: AbortSignal,
  onHeaders?: (headers: Headers) => void,
): Promise<T> {
  const response = await fetch("https://api.github.com" + path, {
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
    },
    cache: "no-store",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(30000)])
      : AbortSignal.timeout(30000),
  });
  if (response.status === 409 && path.includes("/commits?")) return [] as T;
  if (response.status === 409 && path.includes("/git/trees/"))
    return { tree: [] } as T;
  if (!response.ok) {
    if (response.status === 401)
      throw Error("GitHub rejected this token. Check it in Settings.");
    if (
      response.status === 429 ||
      response.headers.get("X-RateLimit-Remaining") === "0"
    )
      throw Error("GitHub rate limit reached. Try again later.");
    if ([403, 404].includes(response.status))
      throw Error("Check repository access and Contents read permission.");
    throw Error("GitHub request failed (" + response.status + ").");
  }
  onHeaders?.(response.headers);
  return response.json();
}

export type PageProgress = { loaded: number; total: number };

function lastPage(headers: Headers) {
  const link = headers.get("Link")?.match(/<([^>]+)>;\s*rel="last"/i);
  if (!link) return;
  try {
    const page = Number(new URL(link[1]).searchParams.get("page"));
    if (Number.isSafeInteger(page) && page > 0) return page;
  } catch {
    // An invalid pagination link should not prevent loading the next page.
    return;
  }
}

export async function getAccount(
  token: string,
  progress?: (pages: PageProgress) => void,
): Promise<Account> {
  const { login, id } = await request<{ login: string; id: number }>(
    token,
    "/user",
  );
  const repos = new Map<number, Repo>();
  let total: number | undefined;
  for (let page = 1; ; page++) {
    const batch = await request<Repo[]>(
      token,
      "/user/repos?sort=full_name&per_page=100&page=" + page,
      undefined,
      (headers) => {
        total = lastPage(headers) ?? total;
      },
    );
    for (const repo of batch) repos.set(repo.id, repo);
    if (total && page <= total) progress?.({ loaded: page, total });
    if (batch.length < 100 || page === total) break;
  }
  return { login, id, repos: [...repos.values()] };
}
// Make the requests the dashboard depends on. A token can be valid and still
// lack repositories or permissions. Resolves to the account it belongs to.
export async function testToken(token: string) {
  let login = "";
  try {
    login = (await request<{ login: string }>(token, "/user")).login;
    const repos = await request<Repo[]>(
      token,
      "/user/repos?sort=pushed&per_page=100",
    );
    // Public repositories can be read without permission. Prefer a private one.
    const repo = repos.find((repo) => repo.private) ?? repos[0];
    if (!repo) throw Error("This token has no access to any repositories.");
    await request(token, "/repos/" + repo.full_name + "/commits?per_page=1");
    return login;
  } catch (err) {
    // Browsers report a failed connection as a TypeError.
    if (
      err instanceof TypeError ||
      (err instanceof DOMException && err.name === "TimeoutError")
    )
      throw Error("Could not reach GitHub. Check your connection.");
    const reason = err instanceof Error ? err.message : String(err);
    throw Error(login ? "Signed in as " + login + ". " + reason : reason);
  }
}
export function reorder(ids: number[], from: number, to: number) {
  const next = [...ids];
  const index = ids.indexOf(from),
    destination = ids.indexOf(to);
  if (index < 0 || destination < 0) return ids;
  next.splice(index, 1);
  next.splice(destination, 0, from);
  return next;
}
export function matches(repo: Repo, search: string) {
  return [repo.full_name, repo.description, repo.language].some((value) =>
    value?.toLowerCase().includes(search.trim().toLowerCase()),
  );
}

// Only keep fields the dashboard actually uses. Reuse unchanged records so
// icon lookups and cache writes don't run again for every repository.
export function reconcileAccount(
  previous: Account | undefined,
  fresh: Account,
): Account {
  const old = new Map(
    (previous?.id === fresh.id ? previous.repos : []).map((repo) => [
      repo.id,
      repo,
    ]),
  );
  const repos = fresh.repos.map(
    ({
      id,
      name,
      full_name,
      default_branch,
      private: isPrivate,
      language,
      stargazers_count,
      pushed_at,
      description,
    }) => {
      const repo = {
        id,
        name,
        full_name,
        default_branch,
        private: isPrivate,
        language,
        stargazers_count,
        pushed_at,
        description,
      };
      const saved = old.get(id);
      return saved &&
        (Object.keys(repo) as (keyof Repo)[]).every(
          (key) => saved[key] === repo[key],
        )
        ? saved
        : repo;
    },
  );
  return { ...fresh, repos };
}

type TreeItem = { path: string; type: "tree" | "blob" | "commit"; sha: string };
export type DirectoryData = { tree: TreeItem[]; truncated?: boolean };

// Non-recursive requests keep the root inexpensive. Child tree IDs refer to
// the same snapshot even if the default branch advances while browsing.
export async function getDirectory(
  token: string,
  repo: Repo,
  sha: string | undefined,
  signal: AbortSignal,
) {
  const ref = encodeURIComponent(sha ?? repo.default_branch ?? "HEAD");
  const data = await request<DirectoryData>(
    token,
    "/repos/" + repo.full_name + "/git/trees/" + ref,
    signal,
  );
  data.tree.sort(
    (a, b) =>
      Number(b.type === "tree") - Number(a.type === "tree") ||
      a.path.localeCompare(b.path),
  );
  return data;
}

export function repositorySlug(title: string) {
  return title.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-/, "").slice(0, 100).replace(/-$/, "");
}

export async function createRepository(token: string, name: string): Promise<Repo> {
  const response = await fetch("https://api.github.com/user/repos", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name, private: true }),
    signal: AbortSignal.timeout(30000),
  });
  if (response.status === 403) throw Error("Your GitHub token needs permission to create private repositories.");
  if (response.status === 422) throw Error("GitHub rejected this repository name. Refresh to check for an existing repository, or change the project title.");
  if (!response.ok) throw Error("GitHub could not create the repository (" + response.status + ").");
  return response.json();
}
