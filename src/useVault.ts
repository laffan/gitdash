import { useEffect, useMemo, useSyncExternalStore } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  localKey,
  localState,
  randomKey,
  reconcile,
  seal,
  unseal,
  type State,
  type Config,
  type Data,
  type Proposal,
} from "./vault";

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
  async function persist(state: State) {
    if (device) {
      localStorage.setItem(slot, await seal(account, device, state));
      localStorage.removeItem(legacy);
    } else if (!account) {
      localStorage.setItem(legacy, JSON.stringify(state.data.pins));
    } else throw Error("Local storage is locked.");
    publish({ data: state.data, config: state.config });
  }
  function file({ folder }: Config) {
    return {
      read: () => invoke<string | null>("read_sync", { account, folder }),
      write: (expected: string | null, contents: string) =>
        invoke<void>("write_sync", { account, folder, expected, contents }),
    };
  }
  async function inspect(before?: Data) {
    const { config, data } = view;
    if (!config) return;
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
      await inspect();
    });
  }
  function check() {
    return view.ready ? run(() => inspect()) : load();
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
    edit: (change: (data: Data) => Data) =>
      run(async () => {
        if (!view.ready) throw Error("Unlock local data before editing.");
        const before = view.data;
        await persist({ data: change(before), config: view.config });
        // A failed cloud write must leave the local edit intact.
        try {
          await inspect(before);
        } catch (err) {
          publish({ error: "Saved locally. " + String(err) });
        }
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
    stop: () =>
      run(async () => {
        await persist({ data: view.data });
        publish({ proposal: null });
      }),
    resolve: (review: Proposal, useFile: boolean) =>
      run(async () => {
        const { config, proposal } = view;
        if (!config || proposal?.raw !== review.raw)
          throw Error("Check the latest changes before choosing.");
        const data = useFile ? review.data : view.data;
        try {
          await reconcile(file(config), account, config.password, data, {
            review,
          });
          if (useFile) await persist({ data, config });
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
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [vault]);
  return { ...view, ...vault };
}
export type Vault = ReturnType<typeof useVault>;
