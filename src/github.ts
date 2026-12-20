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
  return response.json();
}

export async function getAccount(token: string): Promise<Account> {
  const { login, id } = await request<{ login: string; id: number }>(
    token,
    "/user",
  );
  const repos = new Map<number, Repo>();
  for (let page = 1; ; page++) {
    const batch = await request<Repo[]>(
      token,
      "/user/repos?sort=full_name&per_page=100&page=" + page,
    );
    for (const repo of batch) repos.set(repo.id, repo);
    if (batch.length < 100) break;
  }
  return { login, id, repos: [...repos.values()] };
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
