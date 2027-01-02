import test from "node:test";
import assert from "node:assert/strict";
import {
  iconPath,
  imagePaths,
  matchPaths,
  candidates,
  validMime,
  validSha,
} from "../src/icons.ts";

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
test("Luna ignores dependencies, empty files, source files and invalid object IDs", () => {
  assert.deepEqual(
    candidates(
      [
        image("vendor/icon.png"),
        image("logo.js"),
        image("appicon.png", { size: 0 }),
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

test("manual paths stay relative to the repository and encode special characters", () => {
  assert.deepEqual(iconPath("./assets/Icon #1.PNG"), {
    encoded: "assets/Icon%20%231.PNG",
    mime: "image/png",
  });
  assert.equal(iconPath("/brand/logo.svg").mime, "image/svg+xml");
  for (const path of [
    "../secret.png",
    "folder/../../thing.svg",
    "https://example.org/logo.png",
    "file.js",
    "dir.with.dot/png",
    "//example.org/icon.png",
  ])
    assert.throws(() => iconPath(path));
});
test("instructions bring otherwise unrecognized images into consideration without sending paths", () => {
  const asset = image("private-folder/mascot.png");
  assert.equal(candidates([asset], "sample").length, 0);
  const [match] = candidates([asset], "sample", "please use the mascot");
  assert.match(match.hint, /mascot/);
  assert.doesNotMatch(match.hint, /private-folder/);
});

test("Luna includes large icon files", () => {
  const icon = image("appicon.png", { size: 8 * 1024 * 1024 });
  assert.equal(candidates([icon], "demo")[0].sha, icon.sha);
});

test("path suggestions list every image, likely icons first and dependencies last", () => {
  const paths = imagePaths(
    [
      image("node_modules/kit/icon.png"),
      image("docs/screenshot.png"),
      image("src/main.ts"),
      image("src-tauri/icons/128x128.png"),
      image("docs", { type: "tree" }),
      image("empty.png", { size: 0 }),
      image("Logo.SVG"),
    ],
    "demo",
  );
  assert.deepEqual(paths, [
    "src-tauri/icons/128x128.png",
    "Logo.SVG",
    "docs/screenshot.png",
    "node_modules/kit/icon.png",
  ]);
});
test("path search needs every word and prefers file names", () => {
  const paths = [
    "logo/old/photo.png",
    "brand/my-logo.png",
    "brand/Logo.svg",
    "logo.png",
  ];
  assert.deepEqual(matchPaths(paths, ""), paths);
  assert.deepEqual(matchPaths(paths, "logo"), [
    "brand/Logo.svg",
    "logo.png",
    "brand/my-logo.png",
    "logo/old/photo.png",
  ]);
  assert.deepEqual(matchPaths(paths, "svg brand"), ["brand/Logo.svg"]);
  // A complete path comes first, also when written from the root.
  assert.equal(matchPaths(paths, "./LOGO.png")[0], "logo.png");
  assert.deepEqual(matchPaths(paths, "missing"), []);
  assert.equal(matchPaths(paths, "", 2).length, 2);
});
