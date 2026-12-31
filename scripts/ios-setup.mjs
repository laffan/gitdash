#!/usr/bin/env node
/**
 * Add iCloud, the privacy manifest and GitDash's icons to the iOS project in
 * src-tauri/gen/apple.
 * That project isn't committed. `npm run ios:init` makes it and then runs
 * this. `npm run ios:setup` runs it on a project that exists, any number of
 * times.
 *
 * A free Apple ID can't sign for iCloud. --no-icloud takes it out again.
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  addEntitlements, addInfo, appTarget, excludeLibraries, keepTeam,
} from "./ios-project.mjs";

const tauri = resolve(dirname(fileURLToPath(import.meta.url)), "../src-tauri");
const apple = join(tauri, "gen/apple");
const specPath = join(apple, "project.yml");
const icloud = !process.argv.includes("--no-icloud");
const KEYS = /^com\.apple\.developer\.(icloud|ubiquity)-/;

const readPlist = (path) =>
  JSON.parse(
    execFileSync("plutil", ["-convert", "json", "-o", "-", path], {
      encoding: "utf8",
    }),
  );

try {
  if (!existsSync(specPath))
    throw new Error("There is no iOS project yet. Run `npm run ios:init`.");
  const original = readFileSync(specPath, "utf8");
  const app = appTarget(original);
  if (!app) throw new Error("Couldn't find the app's target in project.yml.");

  const icons = join(tauri, "icons/ios");
  const catalog = join(apple, "Assets.xcassets/AppIcon.appiconset");
  for (const file of readdirSync(icons))
    if (existsSync(join(catalog, file)))
      copyFileSync(join(icons, file), join(catalog, file));

  // XcodeGen bundles whatever is in the target's folder.
  copyFileSync(
    join(tauri, "PrivacyInfo.xcprivacy"),
    join(apple, app, "PrivacyInfo.xcprivacy"),
  );

  const project = readdirSync(apple).find((f) => f.endsWith(".xcodeproj"));
  const team =
    project &&
    readFileSync(join(apple, project, "project.pbxproj"), "utf8").match(
      /DEVELOPMENT_TEAM = "?([A-Z0-9]{10})"?;/,
    )?.[1];

  // What the app is signed for apart from iCloud stays.
  const file = join(apple, app, `${app}.entitlements`);
  const others = Object.fromEntries(
    Object.entries(existsSync(file) ? readPlist(file) : {}).filter(
      ([key]) => !KEYS.test(key),
    ),
  );
  const read = (name) =>
    icloud ? readPlist(join(tauri, "icloud", name)) : {};
  let spec = excludeLibraries(keepTeam(original, team));
  spec = addEntitlements(spec, read("Entitlements.plist"), others);
  spec = addInfo(spec, read("Info.plist"));
  if (spec !== original) writeFileSync(specPath, spec);

  try {
    execFileSync("xcodegen", ["generate"], { cwd: apple, stdio: "inherit" });
  } catch {
    throw new Error(
      "`xcodegen generate` failed. If it isn't installed, run `brew install xcodegen`.",
    );
  }
  console.log(
    icloud
      ? "✓ The iOS project has iCloud. In Xcode (npm run ios:open), check the team and the container under Signing & Capabilities."
      : "✓ The iOS project has no iCloud.",
  );
} catch (error) {
  console.error("✗ " + error.message);
  process.exitCode = 1;
}
