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

export function candidates(tree: Asset[], repoName: string) {
  const list = [];
  for (const file of tree) {
    const path = file.path.toLowerCase();
    const name = path.split("/").pop()!;
    const ext = name.split(".").pop()!;
    if (
      file.type !== "blob" ||
      file.size <= 0 ||
      file.size > 524288 ||
      !Object.hasOwn(formats, ext) ||
      !validSha(file.sha)
    )
      continue;
    if (
      /(^|\/)(node_modules|vendor|third_party|tests?|examples?|fixtures|target|\.yarn)\//.test(
        path,
      )
    )
      continue;
    const branded = name.includes(repoName.toLowerCase());
    if (!branded && !/(icon|launcher|logo|brand|android-chrome)/.test(path))
      continue;
    let score = branded ? 25 : 0;
    if (/(app[-_]?icon|ic_launcher|apple-touch-icon)/.test(path)) score += 40;
    if (/src-tauri\/icons\//.test(path)) score += 35;
    if (/^(icon|logo|favicon)\./.test(name)) score += 28;
    if (/(128x128|256x256|192x192)/.test(name)) score += 20;
    if (ext === "png") score += 5;
    if (/(toolbar|actions|buttons|lucide|maskable|monochrome)/.test(path))
      score -= 30;
    // Only fixed vocabulary and image dimensions leave the device.
    const hint = [
      ...(branded ? ["product-name"] : []),
      ...(path.match(hints) ?? []).slice(-10),
      ext,
    ].join(" ");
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
