import { useEffect, useMemo, useSyncExternalStore } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { merge, record, sameReplica, untracked } from "./merge";
import {
  notes,
  updateProject,
  localKey,
  localState,
  newSalt,
  randomKey,
  readReplica,
  reconcile,
  seal,
  unseal,
  type State,
  type ArchivedNote,
  type CloudConfig,
  type Data,
  type FolderConfig,
  type Origin,
  type Proposal,
  type Replica,
} from "./vault";

// What this build can sync with. "unsigned" is a build without the iCloud
// entitlement and "off" one that iCloud Drive isn't available to right now.
export type Support = {
  icloud: "unavailable" | "unsigned" | "off" | "ready";
  folders: boolean;
  host: string;
};
type Found = {
  files: Record<string, string>;
  waiting: number;
  uploaded: boolean | null;
  problem: string | null;
};
export type Cloud = Omit<Found, "files"> & { others: number };

const unreadable =
  "Cannot read the file from another device. Use the same passphrase and the latest GitDash on each one. If that device is gone, delete its file from the GitDash folder in iCloud Drive.";

function createVault(account: number) {
  const slot = "vault:" + account;
  const legacy = "pins:" + account;
  const initial: State = {
    data: {
      pins: JSON.parse(
        localStorage.getItem(legacy) ?? (account === 0 ? "[0,1,2]" : "[]"),
      ),
      projects: {},
    },
  };
  let view = {
    ...initial,
    proposal: null as Proposal | null,
    support: undefined as Support | undefined,
    cloud: undefined as Cloud | undefined,
    error: "",
    ready: false,
    busy: false,
  };
  const listeners = new Set<() => void>();
  function publish(changes: Partial<typeof view>) {
    view = { ...view, ...changes };
    listeners.forEach((fn) => fn());
  }
  let device: CryptoKey | undefined;
  let queue = Promise.resolve();
  function run(job: () => Promise<void>) {
    const task = queue.then(async () => {
      publish({ busy: true, error: "" });
      try {
        await job();
        return true;
      } catch (err) {
        publish({ error: err instanceof Error ? err.message : String(err) });
        return false;
      } finally {
        publish({ busy: false });
      }
    });
    queue = task.then(() => {});
    return task;
  }
  function originOf(device: string, host: string, replica: Replica): Origin {
    const { data, ...origins } = replica;
    return { device, host, ...origins };
  }
  // Once a device has used iCloud, keep noting which edits are its own.
  function credited(data: Data): Origin | undefined {
    if (!view.origin || data === view.data) return view.origin;
    const { device, host, ...origins } = view.origin;
    const next = record(device, { data: view.data, ...origins }, data);
    return originOf(device, host, next);
  }
  // Local archive history survives sync imports and configuration changes.
  async function persist({
    data,
    config,
    archive = view.archive,
    origin = credited(data),
  }: State) {
    const state = { data, config, archive, origin };
    if (device) {
      localStorage.setItem(slot, await seal(account, device, state));
      localStorage.removeItem(legacy);
    } else if (!account) {
      localStorage.setItem(
        legacy,
        JSON.stringify(state.data.pins.filter((id) => id >= 0)),
      );
    } else throw Error("Local storage is locked.");
    publish(state);
  }
  function file({ folder }: FolderConfig) {
    return {
      read: () => invoke<string | null>("read_sync", { account, folder }),
      write: (expected: string | null, contents: string) =>
        invoke<void>("write_sync", { account, folder, expected, contents }),
    };
  }
  async function inspect(before?: Data) {
    const { config, data } = view;
    if (!config) return;
    if ("icloud" in config) return syncCloud(config);
    try {
      const proposal = await reconcile(
        file(config),
        account,
        config.password,
        data,
        { before },
      );
      publish({ proposal });
    } catch (err) {
      publish({ proposal: null });
      throw err;
    }
  }

  // Every device writes one file and reads the others. See merge.ts.
  const opened = new Map<string, { raw: string; replica: Replica }>();
  const salt = newSalt();
  async function readCloud(device: string, password: string) {
    const { files, ...status } = await invoke<Found>("read_icloud", {
      account,
      device,
    });
    const names = Object.keys(files);
    const replicas = await Promise.all(
      names.map(async (name) => {
        const known = opened.get(name);
        if (known?.raw === files[name]) return known.replica;
        const replica = await readReplica(
          account,
          password,
          files[name],
        ).catch(() => undefined);
        if (replica) opened.set(name, { raw: files[name], replica });
        return replica;
      }),
    );
    const others = names.filter((name) => name !== device).length;
    return {
      own: replicas[names.indexOf(device)],
      replicas: replicas.filter((replica) => !!replica),
      // This device's own file can be written again. Another's can't.
      unreadable: names.some((name, i) => name !== device && !replicas[i]),
      status: { ...status, others },
    };
  }
  async function syncCloud({ password }: CloudConfig) {
    const { device, host } = view.origin!;
    const found = await readCloud(device, password);
    const { data, config, origin } = view;
    const { seen, dots, forks } = origin!;
    const before: Replica = { data, seen, dots, forks };
    // Text that is still being typed is this device's version. Nothing may be
    // awaited until the result is published, or more could be typed meanwhile.
    let typed = data;
    for (const [id, draft] of drafts) typed = withDraft(typed, id, draft);
    let next = drafts.size ? record(device, before, typed) : before;
    for (const replica of found.replicas) next = merge(device, next, replica);
    publish({ cloud: found.status });
    if (drafts.size || !sameReplica(next, before)) {
      for (const draft of drafts.values()) window.clearTimeout(draft.timer);
      drafts.clear();
      const origin = originOf(device, host, next);
      publish({ data: next.data, origin });
      await persist({ data: next.data, config, origin });
    }
    if (!found.own || !sameReplica(next, found.own)) {
      const contents = await seal(account, password, next, salt);
      await invoke("write_icloud", { account, device, contents });
      opened.set(device, { raw: contents, replica: next });
      publish({ cloud: { ...found.status, uploaded: false } });
    }
    if (found.unreadable) throw Error(unreadable);
  }
  // Number edits as this device. A backup restored to other hardware brings
  // the original's identity along, and two devices may not share one.
  function identify(host: string): Origin {
    const { origin } = view;
    if (origin && (!host || origin.host === host)) return origin;
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    const device = Array.from(bytes, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    if (origin) return { ...origin, device, host };
    const fresh = record(device, untracked(view.data), view.data);
    return originOf(device, host, fresh);
  }

  function load() {
    return run(async () => {
      if (account && isTauri()) {
        const raw = localStorage.getItem(slot);
        device = await localKey(
          await invoke<string>("device_key", {
            account,
            candidate: raw === null ? randomKey() : null,
          }),
        );
        if (raw !== null) {
          const parsed = localState.safeParse(
            await unseal(account, device, raw),
          );
          if (!parsed.success) throw Error("Cannot read local GitDash data.");
          publish(parsed.data);
        } else await persist(initial);
      }
      publish({ ready: true });
      if (device) {
        const support = await invoke<Support>("sync_support");
        publish({ support });
        const origin = view.origin && identify(support.host);
        if (origin !== view.origin)
          await persist({ data: view.data, config: view.config, origin });
      }
      await inspect();
    });
  }
  function check() {
    return view.ready ? run(() => inspect()) : load();
  }
  function edit(change: (data: Data) => Data) {
    return run(async () => {
      if (!view.ready) throw Error("Unlock local data before editing.");
      const before = view.data;
      await persist({ data: change(before), config: view.config });
      // A failed cloud write must leave the local edit intact.
      try {
        await inspect(before);
      } catch (err) {
        publish({ error: "Saved locally. " + String(err) });
      }
    });
  }
  // Drafts live across card remounts and are never written outside the vault.
  type Draft = {
    text: string;
    title?: string;
    timer?: number;
    saving?: Promise<boolean>;
  };
  const drafts = new Map<number, Draft>();
  function withDraft(data: Data, id: number, draft: Draft) {
    const next = updateProject(data, id, draft.text);
    if (id < 0 && draft.title !== undefined && next.projects[id])
      next.projects[id].title = draft.title;
    return next;
  }
  function note(id: number) {
    const project = view.data.projects[id];
    return drafts.get(id)?.text ?? (project ? notes(project) : "");
  }
  function stageNote(id: number, text: string, title = drafts.get(id)?.title) {
    window.clearTimeout(drafts.get(id)?.timer);
    drafts.set(id, {
      text,
      title,
      timer: window.setTimeout(() => flushNote(id), 450),
    });
  }
  function flushNote(id: number) {
    const draft = drafts.get(id);
    if (!draft) return Promise.resolve(true);
    window.clearTimeout(draft.timer);
    if (!draft.saving)
      draft.saving = edit((data) =>
        // Skip a draft that sync has already saved, perhaps with changes from
        // another device, or that newer typing has replaced.
        drafts.get(id) === draft ? withDraft(data, id, draft) : data,
      ).then((ok) => {
        if (ok && drafts.get(id) === draft) drafts.delete(id);
        draft.saving = undefined;
        return ok;
      });
    return draft.saving;
  }
  return {
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    get: () => view,
    load,
    check,
    edit,
    note,
    title: (id: number) =>
      drafts.get(id)?.title ?? view.data.projects[id]?.title ?? "",
    stageNote,
    flushNote,
    editArchive: (change: (entries: ArchivedNote[]) => ArchivedNote[]) =>
      run(async () => {
        if (!view.ready)
          throw Error("Unlock local data before editing the archive.");
        await persist({
          data: view.data,
          config: view.config,
          archive: change(view.archive ?? []),
        });
      }),
    configure: (password: string) =>
      run(async () => {
        if (!device || !view.ready)
          throw Error("Unlock local data before setting up sync.");
        const folder = await invoke<string | null>("choose_folder");
        if (folder === null) return;
        const config = { folder, password };
        const proposal = await reconcile(
          file(config),
          account,
          password,
          view.data,
          { create: true },
        );
        await persist({ data: view.data, config });
        publish({ proposal });
      }),
    refreshSupport: () =>
      run(async () =>
        publish({ support: await invoke<Support>("sync_support") }),
      ),
    enableCloud: (password: string) =>
      run(async () => {
        if (!device || !view.ready)
          throw Error("Unlock local data before setting up sync.");
        const support = await invoke<Support>("sync_support");
        publish({ support });
        const origin = identify(support.host);
        opened.clear();
        // The other devices' files are how a mistyped passphrase is noticed,
        // so give iCloud a little while to deliver them.
        let found = await readCloud(origin.device, password);
        for (let tries = 0; found.status.waiting && tries < 15; tries++) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          found = await readCloud(origin.device, password);
        }
        if (found.unreadable) throw Error(unreadable);
        if (found.status.waiting)
          throw Error(
            "iCloud is still downloading the files from your other devices. Try again in a moment.",
          );
        const config = { icloud: true as const, password };
        await persist({ data: view.data, config, origin });
        publish({ proposal: null });
        await syncCloud(config);
      }),
    stop: () =>
      run(async () => {
        await persist({ data: view.data });
        publish({ proposal: null, cloud: undefined });
      }),
    resolve: (review: Proposal, useFile: boolean) =>
      run(async () => {
        const { config, proposal } = view;
        if (!config || "icloud" in config || proposal?.raw !== review.raw)
          throw Error("Check the latest changes before choosing.");
        const data = useFile ? review.data : view.data;
        try {
          await reconcile(file(config), account, config.password, data, {
            review,
          });
          if (useFile) {
            await persist({ data, config });
            for (const draft of drafts.values())
              window.clearTimeout(draft.timer);
            drafts.clear();
          }
          publish({ proposal: null });
        } catch (err) {
          await inspect();
          throw err;
        }
      }),
  };
}
export function useVault(account: number) {
  const vault = useMemo(() => createVault(account), [account]);
  const view = useSyncExternalStore(vault.subscribe, vault.get);
  useEffect(() => {
    void vault.load();
    function poll() {
      const state = vault.get();
      if (state.config && !state.busy && document.visibilityState === "visible")
        void vault.check();
    }
    const timer = setInterval(poll, 30000);
    // iCloud often reports one change several times.
    let news: number | undefined;
    const unlisten = isTauri()
      ? listen("icloud-changed", () => {
          window.clearTimeout(news);
          news = window.setTimeout(() => {
            if (vault.get().config) void vault.check();
          }, 400);
        })
      : undefined;
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearInterval(timer);
      window.clearTimeout(news);
      void unlisten?.then((stop) => stop());
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [vault]);
  return { ...view, ...vault };
}
export type Vault = ReturnType<typeof useVault>;
