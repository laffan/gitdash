import test from "node:test";
import assert from "node:assert/strict";
import { defaultModel, modelChoices } from "../src/models.ts";

const ids = (choices) => choices.map(({ id }) => id);
const list = (...names) => names.map((id) => ({ id, shutdown_date: null }));

test("offers current chat models and hides other kinds and snapshots", () => {
  const choices = modelChoices(
    list(
      "gpt-6.3-astra",
      "gpt-6.2-sol",
      "gpt-6-luna",
      "gpt-4o",
      "gpt-6.2-cyber",
      "gpt-5.5-pro",
      "gpt-5.3-codex-spark",
      "gpt-4o-2024-08-06",
      "gpt-3.5-turbo-0125",
      "gpt-image-2.6-flare",
      "gpt-realtime-2.1-mini",
      "gpt-live-1.2",
      "gpt-transcribe",
      "gpt-4o-audio-preview",
      "text-embedding-3-small",
      "omni-moderation-latest",
    ),
    defaultModel,
  );
  assert.deepEqual(ids(choices), [
    "gpt-6.3-astra",
    "gpt-6.2-sol",
    "gpt-6-luna",
    "gpt-4o",
  ]);
  assert.equal(choices[2].note, "default");
});
test("says when a model ends and drops it from that day", () => {
  const models = [
    ...list(defaultModel),
    { id: "gpt-4.1-mini", shutdown_date: "2027-01-14" },
  ];
  const before = modelChoices(models, defaultModel, "2027-01-13");
  assert.match(before[1].note, /^ends .*14/);
  assert.deepEqual(ids(modelChoices(models, defaultModel, "2027-01-14")), [
    defaultModel,
  ]);
  // Someone who chose it has to be able to see what went wrong.
  const after = modelChoices(models, "gpt-4.1-mini", "2027-01-14");
  assert.deepEqual(after[0], { id: "gpt-4.1-mini", note: "unavailable" });
});
test("keeps the chosen model while the list is unknown", () => {
  assert.deepEqual(modelChoices(undefined, "gpt-6.2-sol"), [
    { id: "gpt-6.2-sol", note: "" },
    { id: defaultModel, note: "default" },
  ]);
  assert.equal(modelChoices(undefined, defaultModel).length, 1);
});
