import { openDB } from "idb";
import type { Account, Repo } from "./github";

// A disposable cache, separate from both the local vault and the shared file.
// Bind it to the saved credential so a replacement token can't open old data.
const utf8 = new TextEncoder();
async function cacheKey(token: string) {
  const material = await crypto.subtle.importKey(
    "raw",
    utf8.encode(token),
    "HKDF",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: utf8.encode("gitdash"),
      info: utf8.encode("repository cache v1"),
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
function database() {
  return openDB("gitdash-repositories", 2, {
    upgrade(db, version) {
      if (version < 1) db.createObjectStore("repos");
      db.createObjectStore("icons");
    },
  });
}
type Row = { id: number; iv: Uint8Array<ArrayBuffer>; content: ArrayBuffer };
type Scope = "" | "icon:";
function params(id: number, iv: Uint8Array<ArrayBuffer>, scope: Scope) {
  return { name: "AES-GCM", iv, additionalData: utf8.encode(scope + id) };
}
async function encode(
  key: CryptoKey,
  id: number,
  value: unknown,
  scope: Scope = "",
): Promise<Row> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const content = await crypto.subtle.encrypt(
    params(id, iv, scope),
    key,
    utf8.encode(JSON.stringify(value)),
  );
  return { id, iv, content };
}
async function decode(key: CryptoKey, row: Row, scope: Scope = "") {
  const bytes = await crypto.subtle.decrypt(
    params(row.id, row.iv, scope),
    key,
    row.content,
  );
  return JSON.parse(new TextDecoder().decode(bytes));
}
export async function readCache(token: string): Promise<Account | undefined> {
  const db = await database();
  try {
    const rows: Row[] = await db.getAll("repos");
    if (!rows.length) return;
    const key = await cacheKey(token);
    const decoded = await Promise.all(rows.map((row) => decode(key, row)));
    // GitHub repo IDs are positive. Row zero is the account header.
    if (rows[0].id !== 0) return;
    const [{ id, login }, ...repos] = decoded;
    return { id, login, repos };
  } finally {
    db.close();
  }
}

export async function writeCache(
  token: string,
  account: Account,
  previous?: Account,
) {
  const { id, login, repos } = account;
  const reset = !previous || previous.id !== id;
  const existing = new Map(
    (reset ? [] : previous.repos).map((repo) => [repo.id, repo]),
  );
  const changes: Array<[number, Repo | { id: number; login: string }]> = [];
  if (reset || previous.login !== login) changes.push([0, { id, login }]);
  for (const repo of repos) {
    if (existing.get(repo.id) !== repo) changes.push([repo.id, repo]);
    existing.delete(repo.id);
  }
  if (!changes.length && !existing.size) return;
  const key = await cacheKey(token);
  const rows = await Promise.all(
    changes.map(([slot, data]) => encode(key, slot, data)),
  );
  const db = await database();
  try {
    const tx = db.transaction(["repos", "icons"], "readwrite");
    const store = tx.objectStore("repos");
    await Promise.all([
      reset ? store.clear() : undefined,
      ...Array.from(existing.keys(), (id) => [
        store.delete(id),
        tx.objectStore("icons").delete(id),
      ]).flat(),
      ...rows.map((row) => store.put(row, row.id)),
      tx.done,
    ]);
  } finally {
    db.close();
  }
}
export async function clearCache() {
  icons.clear();
  const db = await database();
  try {
    await Promise.all([db.clear("repos"), db.clear("icons")]);
  } finally {
    db.close();
  }
}

// Decrypted icons stay in memory so that cards can draw them on first render.
export type SavedIcon = { sha: string; url: string };
const icons = new Map<number, SavedIcon>();
export function savedIcon(id: number) {
  return icons.get(id);
}
export async function readIcons(token: string) {
  icons.clear();
  const db = await database();
  try {
    const rows: Row[] = await db.getAll("icons");
    if (!rows.length) return;
    const key = await cacheKey(token);
    // One unreadable icon can be downloaded again without losing the others.
    await Promise.all(
      rows.map(async (row) => {
        const icon = await decode(key, row, "icon:").catch(() => undefined);
        if (icon) icons.set(row.id, icon);
      }),
    );
  } finally {
    db.close();
  }
}
export async function saveIcon(token: string, id: number, icon?: SavedIcon) {
  if (icon) icons.set(id, icon);
  else icons.delete(id);
  const row =
    icon && (await encode(await cacheKey(token), id, icon, "icon:"));
  const db = await database();
  try {
    if (row) await db.put("icons", row, id);
    else await db.delete("icons", id);
  } finally {
    db.close();
  }
}
