export type Asset = { type: string; path: string; sha: string; size: number };
const formats: Record<string, string> = {
  png: "png",
  svg: "svg+xml",
  ico: "x-icon",
  webp: "webp",
  jpg: "jpeg",
  jpeg: "jpeg",
};
const hints =
  /appicon|app-icon|app_icon|apple-touch-icon|android-chrome|favicon|ic_launcher|launcher|icon|logo|brand|tauri|public|assets|images|resources|static|android|ios|macos|desktop|light|dark|mono|maskable|adaptive|round|web|[0-9]{2,4}x[0-9]{2,4}|[0-9]{2,4}px/gi;

// How likely an image is to be the application's icon. Takes lowercase paths.
function likelihood(path: string, branded: boolean) {
  const name = path.split("/").pop()!;
  let score = branded ? 25 : 0;
  if (/(app[-_]?icon|ic_launcher|apple-touch-icon)/.test(path)) score += 40;
  if (/src-tauri\/icons\//.test(path)) score += 35;
  if (/^(icon|logo|favicon)\./.test(name)) score += 28;
  if (/(128x128|256x256|192x192)/.test(name)) score += 20;
  if (name.endsWith(".png")) score += 5;
  if (/(toolbar|actions|buttons|lucide|maskable|monochrome)/.test(path))
    score -= 30;
  return score;
}
function isImage(file: Asset) {
  return (
    file.type === "blob" &&
    file.size > 0 &&
    Object.hasOwn(formats, file.path.toLowerCase().split(".").pop()!) &&
    validSha(file.sha)
  );
}
const dependencies =
  /(^|\/)(node_modules|vendor|third_party|tests?|examples?|fixtures|target|\.yarn)\//;

// Every image in a repository, for suggestions on this device. Likely icons
// come first and those of dependencies last.
export function imagePaths(tree: Asset[], repoName: string) {
  const brand = repoName.toLowerCase();
  return tree
    .filter(isImage)
    .map(({ path }) => {
      const lower = path.toLowerCase();
      const branded = lower.split("/").pop()!.includes(brand);
      const score =
        likelihood(lower, branded) - (dependencies.test(lower) ? 200 : 0);
      return { path, score };
    })
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .map(({ path }) => path);
}
// Paths with every word of the search, file name matches first.
export function matchPaths(paths: string[], search: string, limit = 50) {
  const text = search.trim().replace(/^(?:\.\/|\/)/, "").toLowerCase();
  const words = text.split(/\s+/);
  const ranks: string[][] = [[], [], [], []];
  for (const path of paths) {
    const lower = path.toLowerCase();
    if (!words.every((word) => lower.includes(word))) continue;
    const name = lower.split("/").pop()!;
    const rank =
      lower === text
        ? 0
        : name.startsWith(words[0])
          ? 1
          : name.includes(words[0])
            ? 2
            : 3;
    ranks[rank].push(path);
  }
  return ranks.flat().slice(0, limit);
}

export function candidates(tree: Asset[], repoName: string, instruction = "") {
  const list = [];
  const terms = [
    ...new Set(instruction.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []),
  ].filter(
    (term) =>
      ![
        "the",
        "use",
        "instead",
        "from",
        "with",
        "for",
        "and",
        "try",
        "please",
      ].includes(term),
  );
  for (const file of tree) {
    const path = file.path.toLowerCase();
    const name = path.split("/").pop()!;
    const ext = name.split(".").pop()!;
    if (!isImage(file) || dependencies.test(path)) continue;
    const branded = name.includes(repoName.toLowerCase());
    const matches = terms.filter((term) => path.includes(term));
    if (
      !matches.length &&
      !branded &&
      !/(icon|launcher|logo|brand|android-chrome)/.test(path)
    )
      continue;
    const score = likelihood(path, branded) + matches.length * 30;
    // Include matching words supplied by the user, never an entire repository path.
    const hint = [
      ...(branded ? ["product-name"] : []),
      ...(path.match(hints) ?? []).slice(-10),
      ...(matches.length ? ["matches " + matches.join(" ").slice(0, 64)] : []),
      ext,
    ]
      .join(" ")
      .slice(0, 190);
    list.push({ sha: file.sha, mime: "image/" + formats[ext], score, hint });
  }
  return list.sort((a, b) => b.score - a.score).slice(0, 24);
}
export function validSha(value: string) {
  return /^[a-f0-9]{40}$/.test(value);
}
export function validMime(value: string) {
  return Object.values(formats).some((f) => value === "image/" + f);
}

export function iconPath(input: string) {
  const path = input.trim().replace(/^(?:\.\/|\/)/, "");
  const parts = path.split("/");
  const ext = parts.at(-1)!.split(".").pop()!.toLowerCase();
  if (
    !Object.hasOwn(formats, ext) ||
    !parts.at(-1)!.includes(".") ||
    parts.some((p) => !p || p === "." || p === ".." || p.includes("\\")) ||
    path.includes("://")
  )
    throw Error(
      "Enter a repository path to a PNG, SVG, ICO, JPEG or WebP image.",
    );
  return {
    encoded: parts.map(encodeURIComponent).join("/"),
    mime: "image/" + formats[ext],
  };
}
