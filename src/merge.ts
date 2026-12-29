import {
  notes,
  type Data,
  type Dot,
  type Project,
  type Replica,
} from "./vault.ts";

// iCloud sync has no server to put edits in order, so every value says which
// edit it came from: the device and that device's edit number. `seen` holds the
// last edit each device is known to have made. Comparing the two answers the
// one question that matters: was the other version replaced on purpose, or did
// two devices change the same thing without knowing of each other?
type Fields = Map<string, string>;
const field = (name: string, id: number | string) => name + ":" + id;

// Everything that can change on its own, as text that is cheap to compare.
function fields(data: Data): Fields {
  const all: Fields = new Map();
  if (data.pins.length) all.set("pins", JSON.stringify(data.pins));
  for (const id of data.pins) all.set(field("level", id), "pinned");
  for (const id of data.active ?? []) all.set(field("level", id), "active");
  for (const [id, project] of Object.entries(data.projects)) {
    if (Number(id) < 0) all.set(field("title", id), project.title ?? "");
    const text = notes(project);
    if (text) all.set(field("note", id), text);
    if (project.keys.length)
      all.set(
        field("keys", id),
        JSON.stringify(project.keys.map(({ label, value }) => [label, value])),
      );
  }
  return all;
}

function build(all: Fields): Data {
  const projects: Data["projects"] = {};
  const levels = { pinned: new Set<number>(), active: [] as number[] };
  function project(id: number): Project {
    return (projects[id] ??= {
      ...(id < 0 ? { title: "" } : {}),
      bugs: "",
      revisions: "",
      keys: [],
    });
  }
  for (const [key, value] of all) {
    if (key === "pins") continue;
    const [name, text] = key.split(":");
    const id = Number(text);
    if (name === "level") {
      if (value === "active") levels.active.push(id);
      else levels.pinned.add(id);
    } else if (name === "title") project(id).title = value;
    else if (name === "note") project(id).revisions = value;
    else
      project(id).keys = (JSON.parse(value) as [string, string][]).map(
        ([label, value]) => ({ label, value }),
      );
  }
  // A standalone project only exists as a card.
  const independent = Object.keys(projects).map(Number).filter((id) => id < 0);
  for (const id of independent) levels.pinned.add(id);
  for (const id of levels.pinned) if (id < 0) project(id);
  const order: number[] = JSON.parse(all.get("pins") ?? "[]");
  const pins = order.filter((id) => levels.pinned.has(id));
  const rest = [...levels.pinned]
    .filter((id) => !pins.includes(id))
    .sort((a, b) => a - b);
  const active = levels.active.sort((a, b) => a - b);
  return {
    pins: [
      ...rest.filter((id) => id < 0),
      ...pins,
      ...rest.filter((id) => id >= 0),
    ],
    projects,
    ...(active.length ? { active } : {}),
  };
}

export function sameData(a: Data, b: Data) {
  const left = fields(a),
    right = fields(b);
  return (
    left.size === right.size &&
    [...left].every(([key, value]) => right.get(key) === value)
  );
}

// Credit this device with whatever differs from the values it had.
function credit(device: string, had: Fields, replica: Replica): Replica {
  const seen = { ...replica.seen };
  const dots: Replica["dots"] = {};
  const forks: Replica["forks"] = {};
  for (const [key, value] of fields(replica.data)) {
    const same = had.get(key) === value;
    if (same && replica.forks[key]) forks[key] = replica.forks[key];
    else if (same && replica.dots[key]) dots[key] = replica.dots[key];
    else dots[key] = [device, (seen[device] = (seen[device] ?? 0) + 1)];
  }
  return { data: replica.data, seen, dots, forks };
}
export function record(device: string, before: Replica, data: Data): Replica {
  return credit(device, fields(before.data), { ...before, data });
}
export const untracked = (data: Data): Replica => ({
  data,
  seen: {},
  dots: {},
  forks: {},
});

type Version = Replica["forks"][string][number];
function versions({ dots, forks }: Replica, all: Fields, key: string) {
  const value = all.get(key);
  if (forks[key]) return forks[key];
  return value !== undefined && dots[key]
    ? [[dots[key], value] satisfies Version]
    : [];
}
const earlier = ([[a, m]]: Version, [[b, n]]: Version) =>
  a === b ? m - n : a < b ? -1 : 1;

const divider =
  "\n\n---\n*This note was also edited on another device. The other version:*\n\n";
// How to show several versions as one value. Editing that value replaces them.
const combine: Record<string, (texts: string[]) => string> = {
  note: (texts) => texts.join(divider),
  keys: (texts) => {
    const keys = texts.flatMap((text) =>
      (JSON.parse(text) as unknown[]).map((key) => JSON.stringify(key)),
    );
    return "[" + [...new Set(keys)].join(",") + "]";
  },
};

// Merging gives every device the same result, in any order and any number of
// times. A note edited in two places at once keeps both texts, and API keys
// keep every entry. For a title, a level or the card order, one device wins.
export function merge(device: string, mine: Replica, theirs: Replica): Replica {
  const left = fields(mine.data),
    right = fields(theirs.data);
  const chosen: Fields = new Map();
  const dots: Replica["dots"] = {};
  const forks: Replica["forks"] = {};
  // Keep what the other side has too, or hasn't heard of. What it knew and no
  // longer has was replaced or removed there.
  const keep = (own: Version[], other: Version[], { seen }: Replica) =>
    own.filter(
      ([[origin, count]]) =>
        (seen[origin] ?? 0) < count ||
        other.some(([[a, b]]) => a === origin && b === count),
    );
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const a = versions(mine, left, key),
      b = versions(theirs, right, key);
    const kept = new Map<string, Version>();
    // The same text written twice is one version, and so is one both have.
    for (const version of [...keep(a, b, theirs), ...keep(b, a, mine)].sort(
      earlier,
    ))
      kept.set(version[1], version);
    const all = [...kept.values()].sort(earlier);
    const last = all.at(-1);
    if (!last) continue;
    const join = combine[key.split(":")[0]];
    if (join && all.length > 1) {
      forks[key] = all;
      chosen.set(key, join(all.map(([, text]) => text)));
    } else {
      dots[key] = last[0];
      chosen.set(key, last[1]);
    }
  }
  const seen = { ...mine.seen };
  for (const [origin, count] of Object.entries(theirs.seen))
    seen[origin] = Math.max(seen[origin] ?? 0, count);
  return credit(device, chosen, { data: build(chosen), seen, dots, forks });
}

export function sameReplica(a: Replica, b: Replica) {
  const flat = ({ data, seen, dots, forks }: Replica) =>
    JSON.stringify(
      [[...fields(data)], ...[seen, dots, forks].map(Object.entries)].map(
        (entries) => entries.sort(([a], [b]) => (a < b ? -1 : 1)),
      ),
    );
  return flat(a) === flat(b);
}
