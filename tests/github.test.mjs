import test from "node:test";
import assert from "node:assert/strict";
import {
  getDirectory,
  getAccount,
  matches,
  reorder,
  request,
  testToken,
} from "../src/github.ts";

test("loads every page and deduplicates repositories", async (t) => {
  const pages = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(opts.headers.Authorization, "Bearer test");
    const parsed = new URL(url);
    assert.equal(parsed.origin, "https://api.github.com");
    if (parsed.pathname === "/user")
      return Response.json({ id: 9, login: "example" });
    pages.push(parsed.searchParams.get("page"));
    return Response.json(
      pages.length === 1
        ? Array.from({ length: 100 }, (_, id) => ({ id }))
        : [{ id: 99 }, { id: 100 }],
    );
  });
  const result = await getAccount("test");
  assert.equal(result.repos.length, 101);
  assert.deepEqual(pages, ["1", "2"]);
});
test("reports rejected credentials", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 401 }),
  );
  await assert.rejects(getAccount("invalid"), /rejected/);
});
test("empty repositories have no commits", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 409 }),
  );
  assert.deepEqual(await request("test", "/repos/a/b/commits?per_page=3"), []);
});
test("search by owner, name, description or language", () => {
  const repo = {
    full_name: "example/gitdash",
    description: "A GitHub dashboard",
    language: "TypeScript",
  };
  for (const term of ["EXAMPLE", "gitdash", " dashboard ", "typeScript"])
    assert.ok(matches(repo, term));
  assert.ok(!matches(repo, "other"));
});
test("moves pins in both directions without changing original", () => {
  const ids = [1, 2, 3];
  assert.deepEqual(reorder(ids, 1, 3), [2, 3, 1]);
  assert.deepEqual(reorder(ids, 3, 1), [3, 1, 2]);
  assert.deepEqual(reorder(ids, 4, 1), [1, 2, 3]);
  assert.deepEqual(ids, [1, 2, 3]);
});

test("reports completed pages from GitHub's last link even when the final page is full", async (t) => {
  const progress = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith("/user"))
      return Response.json({ login: "example", id: 9 });
    const page = Number(new URL(url).searchParams.get("page"));
    assert.ok(page <= 2);
    return Response.json(
      Array.from({ length: 100 }, (_, i) => ({ id: 100 * page + i })),
      {
        headers:
          page === 1
            ? {
                Link: '<https://api.github.com/user/repos?per_page=100&page=2>; rel="next", <https://api.github.com/user/repos?per_page=100&page=2>; rel="last"',
              }
            : {},
      },
    );
  });
  const account = await getAccount("token", (pages) => progress.push(pages));
  assert.equal(account.repos.length, 200);
  assert.deepEqual(progress, [
    { loaded: 1, total: 2 },
    { loaded: 2, total: 2 },
  ]);
});

test("keeps loading indeterminate when the total is unavailable", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) =>
    url.endsWith("/user")
      ? Response.json({ login: "example", id: 9 })
      : Response.json([], {
          headers: {
            Link: '<https://api.github.com/user/repos?page=unknown>; rel="last"',
          },
        }),
  );
  await getAccount("token", () => assert.fail("unexpected progress"));
});

test("loads one tree at a time, with folders first and nested listings by SHA", async (t) => {
  const repo = { full_name: "example/orbit", default_branch: "release/next" };
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url);
    return Response.json({
      tree: [
        { path: "a.txt", type: "blob", sha: "a" },
        { path: "src", type: "tree", sha: "abc" },
      ],
    });
  });
  const signal = new AbortController().signal;
  const root = await getDirectory("test", repo, undefined, signal);
  assert.deepEqual(requests, [
    "https://api.github.com/repos/example/orbit/git/trees/release%2Fnext",
  ]);
  assert.equal(root.tree[0].path, "src");
  await getDirectory("test", repo, root.tree[0].sha, signal);
  assert.equal(
    requests[1],
    "https://api.github.com/repos/example/orbit/git/trees/abc",
  );
});
test("an empty repository has an empty file listing", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 409 }),
  );
  const result = await getDirectory(
    "test",
    { full_name: "example/orbit" },
    undefined,
    new AbortController().signal,
  );
  assert.deepEqual(result.tree, []);
});

function github(t, answers) {
  const paths = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const { pathname } = new URL(url);
    paths.push(pathname);
    const answer = answers[pathname];
    if (answer instanceof Error) throw answer;
    return typeof answer === "number"
      ? new Response(null, { status: answer })
      : Response.json(answer);
  });
  return paths;
}
test("testing a token reads a private repository when there is one", async (t) => {
  const paths = github(t, {
    "/user": { login: "example" },
    "/user/repos": [
      { full_name: "example/open", private: false },
      { full_name: "example/secret", private: true },
    ],
    "/repos/example/secret/commits": [],
  });
  assert.equal(await testToken("t"), "example");
  assert.equal(paths.at(-1), "/repos/example/secret/commits");
});
test("testing a token says what is missing", async (t) => {
  const repos = [{ full_name: "example/secret", private: true }];
  const user = { login: "example" };
  for (const [answers, message] of [
    [{ "/user": 401 }, /^GitHub rejected this token/],
    [{ "/user": new TypeError("Load failed") }, /^Could not reach GitHub/],
    [
      { "/user": user, "/user/repos": [] },
      /^Signed in as example\. This token has no access to any repositories/,
    ],
    [
      {
        "/user": user,
        "/user/repos": repos,
        "/repos/example/secret/commits": 403,
      },
      /^Signed in as example\. Check repository access and Contents/,
    ],
  ]) {
    github(t, answers);
    await assert.rejects(testToken("t"), { message });
  }
});
