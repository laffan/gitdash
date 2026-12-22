import "fake-indexeddb/auto";
import { openDB } from "idb";
import test from "node:test";
import assert from "node:assert/strict";
import { clearCache, readCache, writeCache } from "../src/cache.ts";
import { reconcileAccount } from "../src/github.ts";

const repo = (id) => ({
  id,
  name: "private-" + id,
  full_name: "team/private-" + id,
  private: true,
  language: "Rust",
  description: null,
  pushed_at: null,
  stargazers_count: 0,
});
const account = { id: 99, login: "test", repos: [repo(1), repo(2), repo(3)] };
test("cache is credential-bound and writes only added, removed or changed GitHub records", async () => {
  const token = "example-token";
  await writeCache(token, account);
  await assert.rejects(readCache("different-token"));
  const saved = await readCache(token);
  assert.deepEqual(saved, account);
  const db = await openDB("gitdash-repositories");
  const before = await db.getAll("repos");
  const edited = { ...repo(2), stargazers_count: 5 };
  const next = reconcileAccount(saved, {
    ...account,
    repos: [repo(1), edited, repo(4)],
  });
  assert.equal(next.repos[0], saved.repos[0]);
  assert.notEqual(next.repos[1], saved.repos[1]);
  await writeCache(token, next, saved);
  const after = await db.getAll("repos");
  assert.deepEqual(after.slice(0, 2), before.slice(0, 2));
  assert.notDeepEqual(after[2], before[2]);
  assert.deepEqual(
    after.map((r) => r.id),
    [0, 1, 2, 4],
  );
  assert.deepEqual(await readCache(token), {
    ...account,
    repos: [repo(1), edited, repo(4)],
  });
  await clearCache();
  assert.equal(await readCache(token), undefined);
  db.close();
});
