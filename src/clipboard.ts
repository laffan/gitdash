import { invoke, isTauri } from "@tauri-apps/api/core";

export async function copyText(value: string) {
  if (isTauri()) {
    await invoke("copy_key", { value }).catch(() =>
      navigator.clipboard.writeText(value),
    );
  } else {
    await navigator.clipboard.writeText(value);
  }
}
