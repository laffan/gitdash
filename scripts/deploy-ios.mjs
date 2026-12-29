#!/usr/bin/env node
/**
 * Build GitDash and install it on an iPhone or iPad, over Wi-Fi or a cable:
 *
 *   npm run deploy:ios                      the only device there is
 *   npm run deploy:iphone                   the only iPhone
 *   npm run deploy:ios -- --device "Name"   by name or UDID
 *   npm run deploy:ios -- --device all      every paired iPhone and iPad
 *   npm run deploy:ios -- --ipa path.ipa    one that is built already
 *
 * Pair the device in Xcode first, and unlock it.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const APPLE = "src-tauri/gen/apple";

function run(tool, args, show = false) {
  const result = spawnSync(tool, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: show ? "inherit" : "pipe",
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(
      `${tool} ${args[0]} failed (${result.signal ?? result.status})\n` +
        [result.stdout, result.stderr].filter(Boolean).join("\n").trim(),
    );
  return result.stdout;
}

function build() {
  if (!existsSync(APPLE))
    throw new Error("There is no iOS project yet. Run `npm run ios:init`.");
  const started = Date.now() - 1000;
  // Exported for development, so signed for the team's registered devices.
  run("npx", ["tauri", "ios", "build", "--export-method", "debugging"], true);
  const output = join(APPLE, "build");
  const fresh = readdirSync(output, { recursive: true })
    .filter((file) => file.endsWith(".ipa"))
    .map((file) => join(output, file))
    .filter((file) => statSync(file).mtimeMs >= started);
  if (fresh.length !== 1)
    throw new Error(
      `Expected one new .ipa in ${output} and found ${fresh.length}. Name it with --ipa.`,
    );
  return fresh[0];
}

function deploy({ device, family, ipa }, dir) {
  const families = ["iPhone", "iPad"].filter(
    (name) => !family || name.toLowerCase() === family.toLowerCase(),
  );
  if (!families.length) throw new Error("--family is iPhone or iPad.");
  // Xcode's progress would be mixed into the result, so it goes to a file.
  function devicectl(args, timeout = 20) {
    const out = join(dir, "result.json");
    rmSync(out, { force: true });
    run("xcrun", [
      "devicectl", ...args, "--timeout", String(timeout), "--json-output", out,
    ]);
    return JSON.parse(readFileSync(out, "utf8")).result;
  }

  const found = [];
  for (const d of devicectl(["list", "devices"]).devices) {
    // Xcode has changed what these are called.
    const hw = d.properties?.hardware ?? d.hardwareProperties;
    const link = d.properties?.connection ?? d.connectionProperties;
    const name = d.properties?.state?.name ?? d.deviceProperties?.name;
    if (!hw?.udid || !families.includes(hw.productFamily ?? hw.deviceType))
      continue;
    if ((hw.fidelity ?? hw.reality) !== "physical") continue;
    if (link?.pairingState !== "paired") continue;
    if ((link.state ?? link.tunnelState) === "unavailable") continue;
    found.push({ name: name || hw.productFamily, udid: hw.udid, id: d.identifier });
  }
  const chosen =
    !device || device === "all"
      ? found
      : found.filter((d) =>
          [d.name, d.udid, d.id].some(
            (value) => value?.toLowerCase() === device.toLowerCase(),
          ),
        );
  const list = found
    .map((d) => `\n  ${d.name}  --device ${d.udid}`)
    .join("");
  if (!chosen.length)
    throw new Error(
      `No paired ${families.join(" or ")}${device && device !== "all" ? ` called "${device}"` : ""} can be reached. Unlock it, then check Window → Devices and Simulators in Xcode.${list}`,
    );
  if (!device && chosen.length > 1)
    throw new Error(
      `There is more than one device. Choose with --device, or use --device all.${list}`,
    );

  const from = resolve(ipa ?? build());
  const unpacked = join(dir, "unpacked");
  run("ditto", ["-x", "-k", from, unpacked]);
  const app = readdirSync(join(unpacked, "Payload")).find((file) =>
    file.endsWith(".app"),
  );
  if (!app) throw new Error(`There is no app in ${from}.`);
  const path = join(unpacked, "Payload", app);
  const info = JSON.parse(
    run("plutil", ["-convert", "json", "-o", "-", join(path, "Info.plist")]),
  );
  if (!info.NSUbiquitousContainers)
    console.warn("! This build has no iCloud. `npm run ios:setup` adds it.");
  for (const { name, udid } of chosen) {
    console.log(`Installing on ${name} …`);
    devicectl(["device", "install", "app", "--device", udid, path], 180);
    console.log(`✓ ${name}`);
  }
}

const dir = mkdtempSync(join(tmpdir(), "gitdash-"));
try {
  const { values } = parseArgs({
    options: {
      device: { type: "string" },
      family: { type: "string" },
      ipa: { type: "string" },
    },
  });
  deploy(values, dir);
} catch (error) {
  console.error("✗ " + error.message);
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
