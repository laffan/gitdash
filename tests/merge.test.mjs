import test from "node:test";
import assert from "node:assert/strict";
import { merge, record, sameData, sameReplica, untracked } from "../src/merge.ts";
import {
  createProject,
  localState,
  notes,
  removeProject,
  replica,
  setLevel,
  updateProject,
} from "../src/vault.ts";

const nothing = untracked({ pins: [], projects: {} });
function device(name, start = nothing) {
  return {
    name,
    state: start,
    edit(change) {
      this.state = record(name, this.state, change(this.state.data));
      return this;
    },
    hear(...others) {
      for (const other of others)
        this.state = merge(name, this.state, other.state ?? other);
      return this;
    },
  };
}
const note = (id, text) => (data) => updateProject(data, id, text);
const pin = (id) => (data) => setLevel(data, id, "pinned");
const text = (device, id) => notes(device.state.data.projects[id] ?? { bugs: "", revisions: "" });

test("an edit replaces the version it was made from without asking", () => {
  const mac = device("mac").edit(pin(1)).edit(note(1, "First"));
  const phone = device("phone").hear(mac);
  assert.deepEqual(phone.state.data, mac.state.data);
  phone.edit(note(1, "Second"));
  mac.hear(phone);
  assert.equal(text(mac, 1), "Second");
  // An old copy of the file arriving late changes nothing.
  const before = phone.state;
  phone.hear(device("mac").edit(pin(1)).edit(note(1, "First")).state);
  assert.ok(sameReplica(phone.state, before));
});

test("changes to different things are combined", () => {
  const mac = device("mac").edit(pin(1)).edit(pin(2));
  const phone = device("phone").hear(mac);
  mac.edit(note(1, "From the Mac")).edit((data) => setLevel(data, 9, "active"));
  phone.edit(note(2, "From the phone")).edit(pin(3));
  mac.hear(phone);
  phone.hear(mac);
  assert.ok(sameReplica(mac.state, phone.state));
  assert.equal(text(phone, 1), "From the Mac");
  assert.equal(text(phone, 2), "From the phone");
  assert.deepEqual(phone.state.data.pins, [1, 2, 3]);
  assert.deepEqual(phone.state.data.active, [9]);
});

test("a note edited on two devices at once keeps both texts, once each", () => {
  const mac = device("mac").edit(note(1, "Draft"));
  const phone = device("phone").hear(mac);
  const tablet = device("tablet").hear(mac);
  mac.edit(note(1, "Mac text"));
  phone.edit(note(1, "Phone text"));
  tablet.edit(note(1, "Tablet text"));
  const sent = [mac.state, phone.state, tablet.state];
  // Each device hears of the others in a different order.
  mac.hear(sent[1], sent[2]);
  phone.hear(sent[2], sent[0]);
  tablet.hear(sent[0]);
  for (let round = 0; round < 3; round++)
    for (const one of [mac, phone, tablet]) one.hear(mac, phone, tablet);
  assert.equal(text(mac, 1), text(phone, 1));
  assert.equal(text(mac, 1), text(tablet, 1));
  for (const version of ["Mac text", "Phone text", "Tablet text"])
    assert.equal(text(mac, 1).split(version).length, 2, version);
  assert.ok(!text(mac, 1).includes("Draft"));
});

test("a kept version follows its own device until someone edits the combined note", () => {
  const mac = device("mac");
  const phone = device("phone");
  mac.edit(note(1, "Mac"));
  phone.edit(note(1, "Pho")).hear(mac);
  assert.match(text(phone, 1), /Mac[^]*Pho/);
  // The Mac goes on typing before it hears of any of this.
  mac.edit(note(1, "Mac, and more"));
  phone.hear(mac);
  mac.hear(phone);
  assert.equal(text(phone, 1), text(mac, 1));
  assert.equal(text(mac, 1).split("Mac").length, 2);
  assert.match(text(mac, 1), /Mac, and more[^]*Pho$/);
  mac.edit(note(1, "Settled"));
  phone.hear(mac);
  assert.equal(text(phone, 1), "Settled");
  assert.deepEqual(phone.state.forks, {});
});

test("API keys added on two devices at once are all kept", () => {
  const keys = (...labels) => (data) =>
    updateProject(data, 1, labels.map((label) => ({ label, value: "x" })));
  const mac = device("mac").edit(keys("shared"));
  const phone = device("phone").hear(mac);
  mac.edit(keys("shared", "mac"));
  phone.edit(keys("shared", "phone"));
  mac.hear(phone);
  phone.hear(mac);
  assert.deepEqual(
    phone.state.data.projects[1].keys.map((key) => key.label),
    ["shared", "mac", "phone"],
  );
  assert.ok(sameReplica(mac.state, phone.state));
});

test("deleting stays deleted, unless the note was edited elsewhere meanwhile", () => {
  const mac = device("mac").edit((data) => createProject(data, -5));
  mac.edit(note(-5, "Plan")).edit(note(1, "Old"));
  const phone = device("phone").hear(mac);
  const old = mac.state;
  mac.edit((data) => removeProject(data, -5)).edit(note(1, ""));
  phone.hear(mac);
  assert.deepEqual(phone.state.data, { pins: [], projects: {} });
  phone.hear(old);
  assert.deepEqual(phone.state.data, { pins: [], projects: {} });

  const left = device("left", old).edit((data) => removeProject(data, -5));
  const right = device("right", old).edit(note(-5, "Plan, revised"));
  left.hear(right);
  right.hear(left);
  assert.equal(text(left, -5), "Plan, revised");
  // It has to come back as a card. Nothing else shows a standalone project.
  assert.deepEqual(left.state.data.pins, [-5]);
  assert.ok(sameData(left.state.data, right.state.data));
});

test("two devices with data of their own are joined when sync is turned on", () => {
  const mac = device("mac").edit((data) => note(1, "Same")(pin(1)(data)));
  const pad = device("pad").edit((data) => note(1, "Same")(pin(2)(pin(1)(data))));
  mac.hear(pad);
  pad.hear(mac);
  assert.ok(sameData(mac.state.data, pad.state.data));
  assert.deepEqual([...mac.state.data.pins].sort(), [1, 2]);
  assert.equal(text(mac, 1), "Same");
});

test("devices agree after any history, and lose no text written in it", () => {
  // A small generator, so that a failure can be repeated.
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  let checked = 0;
  for (let run = 0; run < 150; run++) {
    const all = ["a", "b", "c"].map((name) => device(name));
    const files = all.map((one) => one.state);
    for (let step = 0; step < 40; step++) {
      const at = random(3);
      const one = all[at];
      const id = [1, 2, 3, -1, -2][random(5)];
      const data = one.state.data;
      switch (random(7)) {
        case 0: one.edit(note(id, id < 0 && !data.projects[id] ? "" : "n" + run + "." + step)); break;
        case 1: if (id > 0) one.edit(pin(id)); break;
        case 2: if (id > 0) one.edit((data) => setLevel(data, id, random(2) ? "active" : undefined)); break;
        case 3: one.edit((data) => (id < 0 && !data.projects[id] ? createProject(data, id) : removeProject(data, id))); break;
        case 4: one.edit((data) => ({ ...data, pins: [...data.pins].reverse() })); break;
        // Files are written and read at different times, so readers see old ones.
        case 5: files[at] = one.state; break;
        default: one.hear(files[random(3)]);
      }
    }
    // Everything written so far that nobody has replaced or removed knowingly.
    const known = ([origin, count], state) => (state.seen[origin] ?? 0) >= count;
    const notesIn = ({ state }) => [
      ...Object.entries(state.dots).map(([key, dot]) => [key, dot, text({ state }, Number(key.slice(5)))]),
      ...Object.entries(state.forks).flatMap(([key, all]) => all.map(([dot, text]) => [key, dot, text])),
    ].filter(([key]) => key.startsWith("note:"));
    const alive = all.flatMap(notesIn).filter(([, dot]) => all.every((other) =>
      !known(dot, other.state) || notesIn(other).some(([, d]) => d.join() === dot.join())))
      .map(([key, , text]) => [Number(key.slice(5)), text]);
    for (let round = 0; round < 4; round++)
      for (const one of all) one.hear(...all);
    for (const one of all.slice(1))
      assert.ok(sameData(one.state.data, all[0].state.data), "run " + run);
    for (const [id, written] of alive)
      for (const part of written.split("\n").filter((line) => /^n\d/.test(line)))
        assert.ok(text(all[0], id).includes(part), "run " + run + " lost " + part);
    // Settled means settled: no device goes on writing files at the others.
    const settled = all[0].state;
    all[0].hear(...all);
    assert.ok(sameReplica(all[0].state, settled));
    replica.parse(all[0].state);
    checked += alive.length;
  }
  assert.ok(checked > 100, "the histories have to contain notes worth losing");
});

test("local data from before iCloud sync still opens", () => {
  const old = { data: nothing.data, config: { folder: "/tmp", password: "p" } };
  assert.deepEqual(localState.parse(old), old);
  const cloud = {
    data: nothing.data,
    config: { icloud: true, password: "p" },
    origin: {
      device: "a",
      host: "h",
      seen: { a: 1, b: 1 },
      dots: { pins: ["a", 1] },
      forks: { "note:1": [[["a", 1], "x"], [["b", 1], "y"]] },
    },
  };
  assert.deepEqual(localState.parse(cloud), cloud);
});
