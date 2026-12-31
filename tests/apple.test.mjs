import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { addEntitlements, addInfo, excludeLibraries, keepTeam } from "../scripts/ios-project.mjs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const container = "iCloud." + JSON.parse(read("src-tauri/tauri.conf.json")).identifier;

test("every file names the same iCloud container", () => {
  for (const [path, times] of [
    ["src-tauri/src/icloud.rs", 1],
    ["src-tauri/icloud/Entitlements.plist", 2],
    ["src-tauri/icloud/Info.plist", 1],
    ["scripts/macos-build.sh", 1],
  ])
    assert.deepEqual(read(path).match(/iCloud\.io\.[\w.]+/g), Array(times).fill(container), path);
  assert.ok(read("docs/icloud.md").includes("`" + container + "`"));
});

test("versions agree", () => {
  const { version } = JSON.parse(read("src-tauri/tauri.conf.json"));
  assert.equal(JSON.parse(read("package.json")).version, version);
  assert.match(read("src-tauri/Cargo.toml"), new RegExp(`^version = "${version}"$`, "m"));
});

test("the App Store icon has no alpha channel", () => {
  const png = readFileSync(new URL("../src-tauri/icons/ios/AppIcon-512@2x.png", import.meta.url));
  assert.equal(png[25], 2, "App Store Connect takes only an RGB icon, without alpha");
});

// Laid out as in Tauri 2.13's project.yml.
const spec = `settingGroups:
  app:
    base:
      PRODUCT_NAME: GitDash
      PRODUCT_BUNDLE_IDENTIFIER: io.natelaffan.gitdash
targets:
  gitdash_iOS:
    sources:
      - path: Sources
      - path: Externals
      - path: gitdash_iOS
    info:
      path: gitdash_iOS/Info.plist
      properties:
        CFBundleVersion: "0.1.0"
    entitlements:
      path: gitdash_iOS/gitdash_iOS.entitlements
    scheme: {}
`;
test("the iOS project gets iCloud once, however often it is set up", () => {
  const setup = (from, info = { NSUbiquitousContainers: { [container]: {} } }) =>
    addInfo(
      addEntitlements(excludeLibraries(keepTeam(from, "ABCDE12345")), { services: ["CloudDocuments"] }, { other: true }),
      info,
    );
  const once = setup(spec);
  assert.equal(setup(once), once);
  assert.match(once, /DEVELOPMENT_TEAM: ABCDE12345/);
  assert.match(once, /- path: Externals\n {8}excludes: \["\*\*\/\*\.a"\]\n {6}- path: gitdash_iOS/);
  assert.match(once, /entitlements\n {6}properties: \{"other":true,"services":\["CloudDocuments"\]\}/);
  assert.match(once, /CFBundleVersion/);
  assert.doesNotMatch(setup(once, {}), /NSUbiquitousContainers/);
  assert.throws(() => addInfo("targets:\n", {}), /project\.yml/);
});

test("deploys to the chosen device and never guesses", { skip: process.platform === "win32" }, (t) => {
  const root = mkdtempSync(join(tmpdir(), "mock ios "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const tool = (name, body) => writeFileSync(join(root, name), "#!/bin/sh\nset -eu\n" + body, { mode: 0o755 });
  mkdirSync(join(root, "src-tauri/gen/apple/build/arm64"), { recursive: true });
  tool("npx", `[ "$*" = "tauri ios build --export-method debugging" ]; : > src-tauri/gen/apple/build/arm64/GitDash.ipa`);
  tool("ditto", '/bin/mkdir -p "$4/Payload/GitDash.app"');
  tool("plutil", `echo '{"NSUbiquitousContainers":{}}'`);
  tool("xcrun", `for output do :; done
    case "$2 $3" in
      "list devices") echo "$DEVICES" > "$output" ;;
      "device install") [ -d "$7" ]; echo "$6" >> installed; echo '{"result":{}}' > "$output" ;;
    esac`);
  const device = (name, productFamily, udid, connection) => ({ properties: {
    state: { name },
    hardware: { productFamily, fidelity: "physical", udid },
    connection: { pairingState: "paired", state: "disconnected", ...connection },
  } });
  const devices = [
    device("Pocket", "iPhone", "PHONE"),
    device("Tablet", "iPad", "TABLET"),
    device("Stranger", "iPhone", "OTHER", { pairingState: "unpaired" }),
    device("Away", "iPhone", "AWAY", { state: "unavailable" }),
  ];
  const run = (...args) => {
    rmSync(join(root, "installed"), { force: true });
    const result = spawnSync(process.execPath, [resolve("scripts/deploy-ios.mjs"), ...args], {
      cwd: root, encoding: "utf8",
      env: { PATH: root, TMPDIR: root, DEVICES: JSON.stringify({ result: { devices } }) },
    });
    let installed = [];
    try { installed = readFileSync(join(root, "installed"), "utf8").trim().split("\n"); } catch {}
    return { ...result, installed };
  };
  const only = run("--family", "iPhone");
  assert.deepEqual([only.status, only.installed], [0, ["PHONE"]], only.stderr);
  assert.deepEqual(run("--device", "tablet").installed, ["TABLET"]);
  assert.deepEqual(run("--device", "all").installed, ["PHONE", "TABLET"]);
  const unsure = run();
  assert.deepEqual([unsure.status, unsure.installed], [1, []]);
  assert.match(unsure.stderr, /more than one device/);
  assert.match(run("--device", "Away").stderr, /called "Away"/);
});
