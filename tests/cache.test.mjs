import "fake-indexeddb/auto";
import { openDB } from "idb";
import test from "node:test";
import assert from "node:assert/strict";
import {
  clearCache,
  readCache,
  readIcons,
  savedIcon,
  saveIcon,
  writeCache,
} from "../src/cache.ts";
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

test("icons survive a restart, stay encrypted and leave with their repository or credential", async () => {
  const token = "example-token";
  const icon = { sha: "a".repeat(40), url: "data:image/png;base64,c2VjcmV0" };
  await writeCache(token, account);
  await saveIcon(token, 1, icon);
  await saveIcon(token, 2, icon);
  // Drawn on first render, before any storage request completes.
  assert.deepEqual(savedIcon(1), icon);
  const db = await openDB("gitdash-repositories");
  const [row] = await db.getAll("icons");
  assert.ok(!Buffer.from(row.content).includes("c2VjcmV0"));

  // readIcons starts from an empty memory cache, as a new session does.
  await readIcons("different-token");
  assert.equal(savedIcon(1), undefined);
  await readIcons(token);
  assert.deepEqual(savedIcon(1), icon);

  await saveIcon(token, 2);
  await readIcons(token);
  assert.equal(savedIcon(2), undefined);

  await writeCache(token, { ...account, repos: account.repos.slice(1) }, account);
  await readIcons(token);
  assert.equal(savedIcon(1), undefined);

  await saveIcon(token, 3, icon);
  await clearCache();
  assert.equal(savedIcon(3), undefined);
  assert.equal(await db.count("icons"), 0);
  db.close();
});
