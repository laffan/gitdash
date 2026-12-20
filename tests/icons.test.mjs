import test from "node:test";
import assert from "node:assert/strict";
import { candidates, validMime, validSha } from "../src/icons.ts";

function image(path, overrides = {}) {
  return { type: "blob", path, size: 8192, sha: "e".repeat(40), ...overrides };
}
test("Luna prioritizes application icons and keeps identifying paths out of model hints", () => {
  const assets = candidates(
    [
      image("assets/icons/toolbar/delete.svg"),
      image("confidential/client-sunrise/src-tauri/icons/128x128.png"),
      image("client-sunrise.png"),
    ],
    "client-sunrise",
  );
  assert.equal(assets[0].hint, "tauri icon 128x128 png");
  assert.ok(assets.some((a) => a.hint === "product-name png"));
  assert.doesNotMatch(
    JSON.stringify(assets),
    /client|sunrise|confidential|delete/,
  );
});
test("Luna ignores dependencies, oversized blobs, source files and invalid object IDs", () => {
  assert.deepEqual(
    candidates(
      [
        image("vendor/icon.png"),
        image("logo.js"),
        image("appicon.png", { size: 524289 }),
        image("icon.svg", { sha: "bad" }),
        image("icon.ico", { type: "tree" }),
      ],
      "demo",
    ),
    [],
  );
  assert.equal(validMime("text/html"), false);
  assert.equal(validSha("../private"), false);
});
test("Luna limits the number of candidates sent for each repository", () => {
  const many = Array.from({ length: 100 }, (_, i) =>
    image("icons/" + i + ".png"),
  );
  assert.equal(candidates(many, "demo").length, 24);
});
