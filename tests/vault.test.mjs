import { updateProject, notes as projectNotes } from "../src/vault.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  seal,
  localState,
  readData,
  reconcile,
  randomKey,
  localKey,
  unseal,
} from "../src/vault.ts";

const password = "example passphrase";
const current = {
  pins: [1, 2],
  projects: {
    1: {
      bugs: "fix",
      revisions: "v1",
      keys: [{ label: "service", value: "sample-value" }],
    },
  },
};
const other = { pins: [2, 1], projects: {} };
const remote = await seal(5, password, other);
function disk(raw) {
  return {
    raw,
    read: async function () {
      return this.raw;
    },
    write: async function (expected, value) {
      assert.equal(this.raw, expected);
      this.raw = value;
    },
  };
}
test("local data and sync configuration use a separate device key", async () => {
  const key = await localKey(randomKey());
  const state = { data: current, config: { folder: "/tmp", password } };
  const bytes = await seal(5, key, state);
  assert.ok(!bytes.includes(password) && !bytes.includes("sample-value"));
  assert.deepEqual(await unseal(5, key, bytes), state);
  await assert.rejects(unseal(5, await localKey(randomKey()), bytes));
});
test("rejects other accounts, wrong passphrases and invalid snapshots", async () => {
  await assert.rejects(readData(6, password, remote));
  await assert.rejects(readData(5, "different", remote));
  await assert.rejects(
    readData(
      5,
      password,
      await seal(5, password, { pins: [1, 1], projects: {} }),
    ),
  );
});
test("creates an encrypted file and publishes edits only on matching data", async () => {
  const file = disk(null);
  await assert.rejects(reconcile(file, 5, password, current), /missing/);
  assert.equal(
    await reconcile(file, 5, password, current, { create: true }),
    null,
  );
  assert.ok(!file.raw.includes("sample-value"));
  assert.deepEqual(await readData(5, password, file.raw), current);
  assert.equal(
    await reconcile(file, 5, password, other, { before: current }),
    null,
  );
  assert.deepEqual(await readData(5, password, file.raw), other);
});
test("divergent files require review even on setup and subsequent local edits", async () => {
  const file = disk(remote);
  const review = await reconcile(file, 5, password, current, { create: true });
  assert.deepEqual(review.data, other);
  const edit = { ...current, pins: [1] };
  assert.deepEqual(
    await reconcile(file, 5, password, edit, { before: current }),
    review,
  );
  assert.equal(file.raw, remote);
  assert.equal(
    await reconcile(file, 5, password, review.data, { review }),
    null,
  );
  assert.equal(file.raw, remote);
  assert.equal(await reconcile(file, 5, password, current, { review }), null);
  assert.deepEqual(await readData(5, password, file.raw), current);
  await assert.rejects(
    reconcile(file, 5, password, other, { review }),
    /changed/,
  );
});
test("corrupt files cannot be replaced by local edits", async () => {
  const file = disk("broken");
  await assert.rejects(
    reconcile(file, 5, password, current, { before: other }),
  );
  assert.equal(file.raw, "broken");
});

test("one notes field preserves both existing entries and keeps credentials separate", async () => {
  const { notes, withNotes } = await import("../src/vault.ts");
  const before = current.projects[1];
  assert.equal(notes(before), "fix\n\nv1");
  const after = withNotes(before, "one text box");
  assert.equal(notes(after), "one text box");
  assert.deepEqual(after.keys, before.keys);
  assert.equal(notes(withNotes(after, "")), "");
});

test("queued edits to inline notes and keys preserve each other", () => {
  const data = updateProject(current, 1, "New text");
  const keys = [{ label: "test", value: "example" }];
  const edited = updateProject(data, 1, keys);
  assert.equal(projectNotes(edited.projects[1]), "New text");
  const cleared = updateProject(edited, 1, "");
  assert.deepEqual(cleared.projects[1].keys, keys);
  assert.deepEqual(updateProject(cleared, 1, []).projects, {});
  assert.equal(current.projects[1].bugs, "fix");
});

test("standalone projects round-trip through sync, keep their titles and never affect repository notes", async () => {
  const { createProject, removeProject } = await import("../src/vault.ts");
  const created = createProject(current, -42);
  created.projects[-42].title = "A new project";
  const edited = updateProject(created, -42, "# Plan");
  const synced = await readData(5, password, await seal(5, password, edited));
  assert.deepEqual(synced.pins, [-42, 1, 2]);
  assert.equal(projectNotes(synced.projects[-42]), "# Plan");
  assert.equal(
    updateProject(synced, -42, "").projects[-42].title,
    "A new project",
  );
  assert.deepEqual(removeProject(synced, -42), current);
  assert.deepEqual(
    updateProject(removeProject(synced, -42), -42, "late update"),
    current,
  );
  assert.deepEqual(removeProject(synced, 1), synced);
});

test("local archives are encrypted, separate from the sync snapshot and optional for existing installs", async () => {
  const key = await localKey(randomKey());
  const archive = [
    { id: "1", project: "Project", text: "Used **draft**", usedAt: Date.now() },
  ];
  const state = { data: current, archive };
  const raw = await seal(5, key, state);
  assert.ok(!raw.includes(archive[0].text));
  const restored = localState.parse(await unseal(5, key, raw));
  assert.deepEqual(restored, state);
  assert.deepEqual(localState.parse({ data: current }), { data: current });
  const shared = await seal(5, password, restored.data);
  assert.deepEqual(await readData(5, password, shared), current);
});

test("a repository is either pinned or active, and files without active repositories keep the old format", async () => {
  const { level, setLevel, removeProject, createProject } = await import(
    "../src/vault.ts"
  );
  const marked = setLevel(setLevel(current, 9, "active"), 2, "active");
  assert.deepEqual(marked.pins, [1]);
  assert.deepEqual(marked.active, [2, 9]);
  assert.equal(level(marked, 2), "active");
  assert.equal(level(marked, 1), "pinned");
  assert.equal(level(marked, 3), undefined);
  assert.deepEqual(await readData(5, password, await seal(5, password, marked)), marked);

  // Other edits keep the list, including deleting a standalone project.
  const edited = removeProject(createProject(marked, -7), -7);
  assert.equal(JSON.stringify(edited), JSON.stringify(marked));
  assert.deepEqual(updateProject(marked, 1, "Text").active, [2, 9]);

  const pinned = setLevel(marked, 2, "pinned");
  assert.deepEqual(pinned.pins, [1, 2]);
  assert.deepEqual(pinned.active, [9]);
  assert.deepEqual(setLevel(pinned, 1, "pinned").pins, [1, 2]);
  assert.equal(
    JSON.stringify(setLevel(pinned, 9)),
    JSON.stringify(current),
  );
});
test("the same active repositories sync without a review, whatever order they were added in", async () => {
  const { setLevel } = await import("../src/vault.ts");
  const here = setLevel(setLevel(other, 8, "active"), 7, "active");
  const there = setLevel(setLevel(other, 7, "active"), 8, "active");
  const file = disk(await seal(5, password, there));
  assert.equal(await reconcile(file, 5, password, here), null);
});
