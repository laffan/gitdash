import { z } from "zod";

const project = z.strictObject({
  title: z.string().optional(),
  bugs: z.string(),
  revisions: z.string(),
  keys: z.array(z.strictObject({ label: z.string(), value: z.string() })),
});
// GitHub IDs are positive. Negative IDs identify independent project cards.
const id = z.number().int();
export const snapshot = z.strictObject({
  pins: z.array(id).refine((ids) => new Set(ids).size === ids.length),
  projects: z.record(z.string().regex(/^(0|-?[1-9]\d*)$/), project),
  // Absent when empty, so builds without active repositories can still sync.
  active: z.array(id).optional(),
});
export type Project = z.infer<typeof project>;
export type Data = z.infer<typeof snapshot>;
export type Config = { folder: string; password: string };
const archivedNote = z.strictObject({
  id: z.string(),
  project: z.string(),
  text: z.string(),
  usedAt: z.number().int(),
});
export type ArchivedNote = z.infer<typeof archivedNote>;
export const localState = z.strictObject({
  archive: z.array(archivedNote).optional(),
  data: snapshot,
  config: z
    .strictObject({ folder: z.string(), password: z.string() })
    .optional(),
});
export type State = z.infer<typeof localState>;
export const same = (a: Data, b: Data) =>
  JSON.stringify(a) === JSON.stringify(b);

const utf8 = new TextEncoder();
function encode(bytes: Uint8Array) {
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}
function decode(value: string) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}
export function randomKey() {
  return encode(crypto.getRandomValues(new Uint8Array(32)));
}
export function localKey(value: string) {
  return crypto.subtle.importKey("raw", decode(value), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
async function derive(password: string, salt: string) {
  const base = await crypto.subtle.importKey(
    "raw",
    utf8.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: decode(salt), iterations: 600000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
const envelope = z.strictObject({
  version: z.literal(1),
  salt: z.string(),
  iv: z.string(),
  body: z.string(),
});
function params(account: number, iv: string, shared: boolean) {
  return {
    name: "AES-GCM",
    iv: decode(iv),
    additionalData: utf8.encode(
      "gitdash-v1-" + (shared ? "sync" : "local") + "-" + account,
    ),
  };
}
export async function seal(
  account: number,
  secret: CryptoKey | string,
  data: Data | State,
) {
  const salt =
    typeof secret === "string"
      ? encode(crypto.getRandomValues(new Uint8Array(16)))
      : "";
  const key = typeof secret === "string" ? await derive(secret, salt) : secret;
  const iv = encode(crypto.getRandomValues(new Uint8Array(12)));
  const result = await crypto.subtle.encrypt(
    params(account, iv, !!salt),
    key,
    utf8.encode(JSON.stringify(data)),
  );
  return JSON.stringify({
    version: 1,
    salt,
    iv,
    body: encode(new Uint8Array(result)),
  });
}
export async function unseal(
  account: number,
  secret: CryptoKey | string,
  raw: string,
): Promise<unknown> {
  try {
    const { salt, iv, body } = envelope.parse(JSON.parse(raw));
    if (
      decode(iv).length !== 12 ||
      decode(salt).length !== (typeof secret === "string" ? 16 : 0)
    )
      throw Error();
    const key =
      typeof secret === "string" ? await derive(secret, salt) : secret;
    const bytes = await crypto.subtle.decrypt(
      params(account, iv, !!salt),
      key,
      decode(body),
    );
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw Error(
      "Cannot unlock data. Check the passphrase, GitHub account and file integrity.",
    );
  }
}
export async function readData(account: number, password: string, raw: string) {
  const parsed = snapshot.safeParse(await unseal(account, password, raw));
  if (!parsed.success) throw Error("This file has an unsupported data format.");
  return parsed.data;
}

export type Proposal = { raw: string; data: Data };
export type FileIO = {
  read: () => Promise<string | null>;
  write: (expected: string | null, contents: string) => Promise<void>;
};

// Only publish a local edit when the disk still matches its starting point.
export async function reconcile(
  io: FileIO,
  account: number,
  password: string,
  current: Data,
  options: { before?: Data; create?: boolean; review?: Proposal } = {},
): Promise<Proposal | null> {
  const raw = await io.read();
  if (options.review && raw !== options.review.raw)
    throw Error("File changed during review. Check again before choosing.");
  if (raw === null && !options.create)
    throw Error(
      "Sync file missing. Restore it or choose the folder again to create a new file.",
    );
  if (raw !== null) {
    const data = await readData(account, password, raw);
    if (same(data, current)) return null;
    if (!options.review && (!options.before || !same(data, options.before)))
      return { raw, data };
  }
  await io.write(raw, await seal(account, password, current));
  return null;
}

// Keep the original sync schema readable on older devices.
export function notes(project: Project) {
  return [project.bugs, project.revisions].filter(Boolean).join("\n\n");
}

export function withNotes(project: Project, text: string): Project {
  return { ...project, bugs: "", revisions: text };
}

// Apply only the field being edited, even if another save was queued first.
export function updateProject(
  data: Data,
  id: number,
  patch: string | Project["keys"],
): Data {
  if (id < 0 && !data.projects[id]) return data;
  const projects = { ...data.projects };
  const current = projects[id] ?? { bugs: "", revisions: "", keys: [] };
  const next =
    typeof patch === "string"
      ? withNotes(current, patch)
      : { ...current, keys: patch };
  if (id >= 0 && !notes(next) && !next.keys.length) delete projects[id];
  else projects[id] = next;
  return { ...data, projects };
}

export type Level = "pinned" | "active";
export function level(data: Data, id: number): Level | undefined {
  if (data.pins.includes(id)) return "pinned";
  if (data.active?.includes(id)) return "active";
}

// A repository sits at one level at a time, so choosing one leaves the other.
export function setLevel(data: Data, id: number, next?: Level): Data {
  const { pins, active = [], ...rest } = data;
  const others = active.filter((item) => item !== id);
  // Keep a stable order. The list follows the dashboard's sort, and two devices
  // with the same selection should never look different to sync.
  if (next === "active") others.push(id);
  others.sort((a, b) => a - b);
  return {
    pins:
      next !== "pinned"
        ? pins.filter((pin) => pin !== id)
        : pins.includes(id)
          ? pins
          : [...pins, id],
    ...rest,
    ...(others.length ? { active: others } : {}),
  };
}

export function createProject(data: Data, id: number): Data {
  if (id >= 0 || data.projects[id])
    throw Error("Could not allocate a project ID.");
  return {
    ...data,
    pins: [id, ...data.pins],
    projects: {
      ...data.projects,
      [id]: { title: "", bugs: "", revisions: "", keys: [] },
    },
  };
}
export function removeProject(data: Data, id: number): Data {
  if (id >= 0) return data;
  const projects = { ...data.projects };
  delete projects[id];
  return { ...data, pins: data.pins.filter((pin) => pin !== id), projects };
}
