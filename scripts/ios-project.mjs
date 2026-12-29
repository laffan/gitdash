/**
 * Edits to src-tauri/gen/apple/project.yml, the XcodeGen spec Tauri writes.
 *
 * XcodeGen writes the app's entitlements and Info.plist from the spec each
 * time it runs, so anything added to those files by hand is lost. Every line
 * added here ends in a mark, and a later run replaces it.
 */

/** The app target, which Tauri names <app>_iOS. */
export const appTarget = (spec) =>
  spec.match(/^  ([A-Za-z0-9_-]+_iOS):\s*$/m)?.[1];

const unmarked = (spec, mark) =>
  spec.replace(new RegExp(`^.* # gitdash-${mark}\\n`, "gm"), "");

function insertAfter(spec, entry, lines, what) {
  if (!entry.test(spec))
    throw new Error(`Couldn't find ${what} in project.yml.`);
  return spec.replace(entry, (found) => found + lines);
}

/** Tauri's entry names only the file, so `current`, what that file holds
 *  already, has to go into the spec too. JSON is valid YAML. */
export function addEntitlements(spec, wanted, current = {}) {
  const target = appTarget(spec);
  const entry = new RegExp(
    `^    entitlements:\\s*\\n      path: ${target}/${target}\\.entitlements[ \\t]*\\n`,
    "m",
  );
  const out = unmarked(spec, "entitlements");
  if (new RegExp(entry.source + "      properties:", "m").test(out))
    throw new Error(
      `project.yml already lists entitlements for ${target}. Add these to them: ${JSON.stringify(wanted)}`,
    );
  return insertAfter(
    out,
    entry,
    `      properties: ${JSON.stringify({ ...current, ...wanted })} # gitdash-entitlements\n`,
    `${target}'s entitlements`,
  );
}

export function addInfo(spec, wanted) {
  const target = appTarget(spec);
  const lines = Object.entries(wanted).map(
    ([key, value]) =>
      `        ${key}: ${JSON.stringify(value)} # gitdash-info\n`,
  );
  return insertAfter(
    unmarked(spec, "info"),
    new RegExp(
      `^    info:\\s*\\n      path: ${target}/Info\\.plist[ \\t]*\\n      properties:[ \\t]*\\n`,
      "m",
    ),
    lines.join(""),
    `${target}'s Info.plist properties`,
  );
}

/** The team chosen in Xcode is only in the project XcodeGen is about to
 *  replace. */
export function keepTeam(spec, team) {
  const out = unmarked(spec, "team");
  if (!team) return spec;
  const own = /^( *DEVELOPMENT_TEAM: ).*$/m;
  if (own.test(out)) return out.replace(own, "$1" + team);
  return insertAfter(
    out,
    /^      PRODUCT_BUNDLE_IDENTIFIER: .*\n/m,
    `      DEVELOPMENT_TEAM: ${team} # gitdash-team\n`,
    "the bundle identifier",
  );
}

/** Projects made by an older Tauri list the built library as a resource when
 *  they are generated again after a build, and then fail with "Multiple
 *  commands produce libapp.a". Newer ones exclude it, as this does. */
export const excludeLibraries = (spec) =>
  spec.replace(
    /^      - path: Externals[ \t]*\n(?!        excludes:)/m,
    (found) => found + '        excludes: ["**/*.a"]\n',
  );
