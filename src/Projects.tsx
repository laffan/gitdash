import { copyText } from "./clipboard";
import { useRef, useState, useEffect, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Markdown } from "./Markdown";
import type { EditorView } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { CopyKey } from "./Luna";
import {
  Rocket,
  KeyRound,
  NotebookPen,
  Maximize2,
  Check,
  Cloud as CloudIcon,
  CornerDownLeft,
  Eye,
  EyeOff,
  FolderOpen,
  Plus,
  Scissors,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import type { Cloud, Vault } from "./useVault";
import {
  notes,
  updateProject,
  removeProject,
  type Data,
  type Project,
} from "./vault";
import { openUrl } from "@tauri-apps/plugin-opener";
import { createRepository, repositorySlug } from "./github";
import type { Account, Repo } from "./github";

function isBackdrop(event: MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;
  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
  return event.clientX < left || event.clientX >= right ||
    event.clientY < top || event.clientY >= bottom;
}

export function Modal({
  title,
  close,
  children,
  wide = false,
  expanded = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
  expanded?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={close}
      onPointerDown={expanded ? (event) => {
        pressedBackdrop.current = event.isPrimary && event.button === 0 && isBackdrop(event);
      } : undefined}
      onPointerCancel={expanded ? () => { pressedBackdrop.current = false; } : undefined}
      onClick={expanded ? (event) => {
        const dismiss = pressedBackdrop.current && isBackdrop(event);
        pressedBackdrop.current = false;
        if (dismiss) event.currentTarget.close();
      } : undefined}
      className={
        wide ? "comparison" : expanded ? "project expanded" : "project"
      }
    >
      <section>
        <h2>{title}</h2>
        <button aria-label="Close" className="right" onClick={close}>
          <X />
        </button>
      </section>
      {children}
    </dialog>
  );
}

const empty: Project = { bugs: "", revisions: "", keys: [] };
export type Section = "notes" | "keys";
export function ProjectButtons({
  showNotes,
  disabled,
  project,
  repo,
  open,
}: {
  showNotes: boolean;
  disabled: boolean;
  project?: Project;
  repo: Repo;
  open: (section: Section) => void;
}) {
  const keys = project?.keys.length ?? 0;
  return (
    <>
      <button
        disabled={disabled}
        title="API keys"
        aria-label={
          "API keys for " + repo.full_name + (keys ? ", " + keys + " saved" : "")
        }
        className={"keys" + (keys ? " active" : "")}
        onClick={() => open("keys")}
      >
        <KeyRound size={17} />
        {keys > 0 && <span className="keyCount">{keys}</span>}
      </button>
      {showNotes && (
        <button
          disabled={disabled}
          title="Notes"
          aria-label={"Project notes for " + repo.full_name}
          className={project && notes(project) ? "active" : ""}
          onClick={() => open("notes")}
        >
          <NotebookPen size={17} />
        </button>
      )}
    </>
  );
}
export type NoteTarget = Pick<Repo, "id" | "full_name">;
export function ProjectCard({
  vault,
  id,
  controls,
  account,
  token,
  onCreated,
  focus,
  expand,
}: {
  vault: Vault;
  id: number;
  controls: ReactNode;
  account: Account;
  token: string;
  onCreated: (repo: Repo) => void;
  focus: boolean;
  expand: (repo: NoteTarget) => void;
}) {
  const saved = vault.title(id);
  const [, render] = useState(0);
  const [confirming, confirm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const slug = repositorySlug(saved);
  const fullName = account.login + "/" + slug;
  const existing = account.repos.find(item => item.full_name.toLowerCase() === fullName.toLowerCase());
  const action = existing ? "Open " + existing.full_name : "Create private repository " + fullName;
  async function openRepository() {
    setCreating(true);
    setError("");
    try {
      const target = existing ?? await createRepository(token, slug);
      if (!existing) onCreated(target);
      await openUrl("https://github.com/" + target.full_name);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  }
  const repo = { id, full_name: saved || "Untitled project" };
  return (
    <article className="standalone" data-noted={!!vault.note(id).trim()}>
      <div className="cardhead">
        <input
          aria-label="Project title"
          placeholder="Project title"
          autoFocus={focus}
          value={saved}
          onChange={(e) => {
            vault.stageNote(id, vault.note(id), e.target.value);
            render((n) => n + 1);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          onBlur={() => void vault.flushNote(id)}
        />
        <button
          title={!token ? "Connect GitHub to create a repository" : !slug ? "Enter a project title with letters or numbers" : action}
          aria-label={action}
          disabled={!token || !slug || creating}
          onClick={openRepository}
        >
          <Rocket size={16} />
        </button>
        <button
          title="Delete project"
          aria-label={"Delete " + repo.full_name}
          onClick={() => confirm(true)}
        >
          <Trash2 size={16} />
        </button>
        {controls}
      </div>
      {error && <p role="alert">{error}</p>}
      <InlineNotes vault={vault} repo={repo} expand={() => expand(repo)} />
      {confirming && (
        <Modal title="Delete project?" close={() => confirm(false)}>
          <p>This will delete {repo.full_name} and its notes.</p>
          <div className="actions">
            <button onClick={() => confirm(false)}>Cancel</button>
            <button
              className="primary"
              disabled={vault.busy}
              onClick={() => vault.edit((data) => removeProject(data, id))}
            >
              Delete project
            </button>
          </div>
        </Modal>
      )}
    </article>
  );
}
function useNote(vault: Vault, id: number) {
  const [, render] = useState(0);
  const flush = vault.flushNote;
  useEffect(() => {
    function save() {
      void flush(id);
    }
    function onVisibility() {
      if (document.hidden) save();
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", save);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [id, flush]);
  return {
    value: vault.note(id),
    onChange(text: string) {
      vault.stageNote(id, text);
      render((n) => n + 1);
    },
    onBlur: () => void flush(id),
  };
}
export function InlineNotes({
  vault,
  repo,
  expand,
}: {
  vault: Vault;
  repo: NoteTarget;
  expand: () => void;
}) {
  const editor = useRef<EditorView | null>(null);
  const note = useNote(vault, repo.id);
  return (
    <div className="inlineNotes">
      <Markdown
        editor={editor}
        label={"Notes for " + repo.full_name}
        disabled={!vault.ready}
        {...note}
      />
      <div className="noteActions">
        <CopyNotes
          mini={repo.full_name}
          value={note.value}
          // Leave the note unfocused, or the keyboard would open on a phone.
          cut={() => archiveNote(vault, repo, note.value, editor)}
        />
        <button
          type="button"
          title="Expand notes"
          aria-label={"Expand notes for " + repo.full_name}
          onClick={expand}
        >
          <Maximize2 size={15} />
        </button>
      </div>
    </div>
  );
}
/** Archive a note that was just copied, then clear it in its editor. */
async function archiveNote(
  vault: Vault,
  repo: NoteTarget,
  text: string,
  editor: RefObject<EditorView | null>,
) {
  const entry = {
    id: crypto.randomUUID(),
    project: repo.full_name,
    text,
    usedAt: Date.now(),
  };
  if (!(await vault.editArchive((items) => [entry, ...items]))) return false;
  const view = editor.current;
  // Never clear edits made while the clipboard request was pending.
  if (
    view &&
    vault.note(repo.id) === text &&
    view.state.doc.toString() === text
  ) {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length },
      userEvent: "delete.cut",
      // Undo brings back the whole note, even right after typing.
      annotations: isolateHistory.of("full"),
    });
    void vault.flushNote(repo.id);
  }
  return true;
}
function CopyNotes({
  value,
  cut,
  mini,
}: {
  value: string;
  cut?: () => Promise<boolean>;
  /** Show an icon in place of the label. Names the note for screen readers. */
  mini?: string;
}) {
  const action = cut ? "Use" : "Copy";
  const [label, setLabel] = useState(action);
  useEffect(() => {
    if (label === action || label === "Copying…") return;
    const timer = setTimeout(() => setLabel(action), 2000);
    return () => clearTimeout(timer);
  }, [label, action]);
  return (
    <button
      type="button"
      aria-live="polite"
      aria-label={
        mini && (label === action ? action + " notes for " + mini : label)
      }
      className={cut && !mini ? "primary" : undefined}
      title={
        mini && label.endsWith("failed")
          ? label
          : cut
            ? (mini ? "Use: archive" : "Archive") + " and cut notes to clipboard"
            : "Copy notes to clipboard"
      }
      disabled={!value || label === "Copying…"}
      onClick={async () => {
        try {
          setLabel("Copying…");
          await copyText(value);
          setLabel(cut && !(await cut()) ? "Archive failed" : "Copied");
        } catch {
          setLabel("Copy failed");
        }
      }}
    >
      {!mini ? (
        label
      ) : label === "Copied" ? (
        <Check size={15} />
      ) : label.endsWith("failed") ? (
        <TriangleAlert size={15} />
      ) : (
        <Scissors size={15} />
      )}
    </button>
  );
}

export function Editor({
  section,
  vault,
  repo,
  close,
  demo,
}: {
  vault: Vault;
  repo: NoteTarget;
  close: () => void;
  demo: boolean;
  section: Section;
}) {
  const editor = useRef<EditorView | null>(null);
  const note = useNote(vault, repo.id);
  const [draft, set] = useState(() => vault.data.projects[repo.id] ?? empty);
  const [visible, show] = useState(false);
  function update(index: number, changes: Partial<Project["keys"][number]>) {
    set({
      ...draft,
      keys: draft.keys.map((key, i) =>
        i === index ? { ...key, ...changes } : key,
      ),
    });
  }
  return (
    <Modal expanded={section === "notes"} title={repo.full_name} close={close}>
      {demo && (
        <p>
          Demo notes last for this session. Connect GitHub in GitDash to save
          notes and API keys.
        </p>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (section === "notes") return;
          const ok = await vault.edit((data) =>
            updateProject(data, repo.id, draft.keys),
          );
          if (ok) close();
        }}
      >
        {section === "notes" ? (
          <>
            <div className="editorTitle">
              <NotebookPen size={16} /> Notes
              <button
                type="button"
                className="right"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => {
                  const view = editor.current;
                  if (view) {
                    view.dispatch(view.state.replaceSelection("\n- "), {
                      scrollIntoView: true,
                    });
                    view.focus();
                  }
                }}
              >
                <CornerDownLeft size={16} />
                New line
              </button>
            </div>
            <Markdown editor={editor} label="Notes" {...note} />
          </>
        ) : (
          <>
            <section>
              <KeyRound size={16} /> API keys
              {draft.keys.length > 0 && (
                <button type="button" onClick={() => show(!visible)}>
                  {visible ? <EyeOff size={16} /> : <Eye size={16} />}
                  {visible ? "Hide" : "Show"}
                </button>
              )}
              <button
                type="button"
                className="right"
                disabled={demo}
                onClick={() =>
                  set({
                    ...draft,
                    keys: [...draft.keys, { label: "", value: "" }],
                  })
                }
              >
                <Plus size={15} />
                Add key
              </button>
            </section>
            {!draft.keys.length && !demo && (
              <p>No API keys yet. Add a key to store it with this project.</p>
            )}
            {draft.keys.map((key, i) => (
              <div key={i} className="keyentry">
                <div className="keyheading">
                  <label htmlFor={"label-" + i}>Label</label>
                  <div>
                    <label htmlFor={"key-" + i}>API key</label>
                    {key.value && (
                      <CopyKey value={key.value} label={"key " + (i + 1)} />
                    )}
                  </div>
                </div>
                <div className="keyrow">
                  <input
                    required
                    id={"label-" + i}
                    aria-label={"Key label " + (i + 1)}
                    placeholder="Label"
                    value={key.label}
                    onChange={(e) => update(i, { label: e.target.value })}
                  />
                  <input
                    required
                    type={visible ? "text" : "password"}
                    id={"key-" + i}
                    aria-label={"Key value " + (i + 1)}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="API key"
                    value={key.value}
                    onChange={(e) => update(i, { value: e.target.value })}
                  />
                  <button
                    type="button"
                    aria-label={"Remove key " + (i + 1)}
                    onClick={() =>
                      set({
                        ...draft,
                        keys: draft.keys.filter((_, j) => j !== i),
                      })
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
          </>
        )}
        {vault.error && <p role="alert">{vault.error}</p>}
        <div className="actions">
          {section === "notes" ? (
            <>
              <CopyNotes value={note.value} />
              <button type="button" className="right" onClick={close}>
                Done
              </button>
              <CopyNotes
                value={note.value}
                cut={async () => {
                  const done = await archiveNote(
                    vault,
                    repo,
                    note.value,
                    editor,
                  );
                  if (done) editor.current?.focus();
                  return done;
                }}
              />
            </>
          ) : (
            <>
              <button type="button" onClick={close}>
                Cancel
              </button>
              <button className="primary" disabled={vault.busy || demo}>
                Save keys
              </button>
            </>
          )}
        </div>
      </form>
    </Modal>
  );
}

function Passphrase({
  busy,
  action,
  icon,
  submit,
  children,
}: {
  busy: boolean;
  action: string;
  icon: ReactNode;
  submit: (password: string) => Promise<boolean>;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [visible, show] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (await submit(input.current!.value)) {
          // Turning sync on can replace this form with its status.
          if (input.current) input.current.value = "";
          show(false);
        }
      }}
    >
      <label>
        Sync passphrase
        <span className="reveal">
          <input
            type={visible ? "text" : "password"}
            ref={input}
            required
            minLength={12}
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="At least 12 characters"
          />
          <button
            type="button"
            aria-label={visible ? "Hide passphrase" : "Show passphrase"}
            onClick={() => show(!visible)}
          >
            {visible ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </span>
      </label>
      <div className="actions">
        {children}
        <button className="primary" disabled={busy}>
          {icon}
          {action}
        </button>
      </div>
    </form>
  );
}

const passphraseHelp =
  "Choose a passphrase and use the same one on each device. It encrypts your notes and keys before they leave this device. Keep it safe. It cannot be recovered.";

/** Offered after connecting an account that doesn't sync on this device. */
export function CloudSetup({
  vault,
  close,
}: {
  vault: Vault;
  close: () => void;
}) {
  return (
    <Modal title="Keep your data in iCloud" close={close}>
      <p>
        Your pins, notes and project API keys are saved on this device. Turn on
        iCloud to save them to iCloud Drive as well and keep your iPhone, iPad
        and Mac in step.
      </p>
      <p>{passphraseHelp}</p>
      <Passphrase
        busy={vault.busy}
        action={vault.busy ? "Turning on…" : "Turn on iCloud"}
        icon={<CloudIcon size={16} />}
        submit={vault.enableCloud}
      >
        <button type="button" disabled={vault.busy} onClick={close}>
          Not now
        </button>
      </Passphrase>
      {vault.error && <p role="alert">{vault.error}</p>}
    </Modal>
  );
}

function CloudStatus({ cloud }: { cloud?: Cloud }) {
  if (!cloud) return <p role="status">On.</p>;
  const { uploaded, waiting, others, problem } = cloud;
  return (
    <>
      <p role="status">
        {uploaded === null
          ? "On."
          : uploaded
            ? "On. Everything on this device is in iCloud."
            : "On. This device’s latest changes are waiting to upload."}{" "}
        {waiting
          ? "Changes from another device are still downloading."
          : others
            ? "Changes from your other devices are included."
            : "No other device has synced yet."}
      </p>
      {problem && <p role="alert">iCloud says: “{problem}”</p>}
    </>
  );
}

export function SyncSettings({
  vault,
  account,
  review,
}: {
  vault: Vault;
  account: number;
  review: () => void;
}) {
  const { config, support } = vault;
  const cloud = !!config && "icloud" in config;
  const folder = config && "folder" in config ? config.folder : undefined;
  const busy = vault.busy || !vault.ready;
  return (
    <div className="sync-settings">
      <h2>Sync</h2>
      {!account ? (
        <p>
          Connect GitHub to sync pins, notes and API keys between your devices.
        </p>
      ) : (
        <>
          {!config && support && (
            <p>{passphraseHelp}</p>
          )}
          {support && support.icloud !== "unavailable" && (
            <section className="syncMethod" aria-label="iCloud">
              <h3>
                <CloudIcon size={16} /> iCloud
              </h3>
              {cloud ? (
                <>
                  <CloudStatus cloud={vault.cloud} />
                  <div className="actions">
                    <button disabled={vault.busy} onClick={vault.stop}>
                      Turn off
                    </button>
                    <button
                      className="right"
                      disabled={vault.busy}
                      onClick={() => void vault.check()}
                    >
                      {vault.busy ? "Checking…" : "Check now"}
                    </button>
                  </div>
                </>
              ) : support.icloud === "ready" ? (
                <>
                  <p>
                    {folder
                      ? "Replaces folder sync on this device. What is here is combined with what is in iCloud."
                      : "What is on each device is combined. Later changes arrive by themselves."}
                  </p>
                  <Passphrase
                    busy={busy}
                    action={vault.busy ? "Turning on…" : "Turn on iCloud"}
                    icon={<CloudIcon size={16} />}
                    submit={vault.enableCloud}
                  />
                </>
              ) : (
                <>
                  <p>
                    {support.icloud === "off"
                      ? "Sign in to iCloud on this device and turn on iCloud Drive for GitDash. Then try again."
                      : "This build isn’t signed for iCloud. See docs/icloud.md in the GitDash repository."}
                  </p>
                  {support.icloud === "off" && (
                    <button
                      disabled={vault.busy}
                      onClick={() => void vault.refreshSupport()}
                    >
                      Try again
                    </button>
                  )}
                </>
              )}
            </section>
          )}
          {support?.folders && !cloud && (
            <section className="syncMethod" aria-label="Folder">
              <h3>
                <FolderOpen size={16} /> Folder
              </h3>
              <p>
                {folder
                  ? "Syncing with " + folder + "/gitdash-" + account + ".json"
                  : "Choose a local folder or one that Dropbox or another provider syncs. You review changes from other computers before they apply."}
              </p>
              <Passphrase
                busy={busy}
                action="Choose folder"
                icon={<FolderOpen size={16} />}
                submit={async (password) => {
                  const ok = await vault.configure(password);
                  if (ok && vault.get().proposal) review();
                  return ok;
                }}
              >
                {folder && (
                  <button
                    type="button"
                    disabled={vault.busy}
                    onClick={vault.stop}
                  >
                    Stop sync
                  </button>
                )}
              </Passphrase>
              {folder && (
                <button onClick={review}>
                  {vault.proposal ? "Review changes" : "Sync status"}
                </button>
              )}
            </section>
          )}
          {vault.error && <p role="alert">{vault.error}</p>}
          {vault.error && !config && (
            <button disabled={vault.busy} onClick={() => void vault.check()}>
              Try again
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function Review({
  vault,
  account,
  close,
  settings,
}: {
  vault: Vault;
  account: Account;
  close: () => void;
  settings: () => void;
}) {
  const [show, setShow] = useState(false);
  const [review, setReview] = useState(vault.proposal);
  const stale = review?.raw !== vault.proposal?.raw;
  const local = vault.data;
  const remote = review?.data;
  const names = new Map(account.repos.map((r) => [r.id, r.full_name]));
  const name = (id: number, data: Data) =>
    id < 0
      ? data.projects[id]?.title || "Untitled project"
      : (names.get(id) ?? "Repository #" + id);
  const ids = new Set([
    ...Object.keys(local.projects),
    ...Object.keys(remote?.projects ?? {}),
  ]);
  // Only take up a row when at least one version uses the active level.
  const showActive = !!(local.active ?? remote?.active);
  function column(data: Data, other: Data) {
    return (
      <div>
        <div>
          <h3>Pinned order</h3>
          {!data.pins.length && <p>No pins</p>}
          {data.pins.map((id, i) => (
            <div className={other.pins[i] !== id ? "changed" : ""} key={id}>
              {i + 1}. {name(id, data)}
            </div>
          ))}
        </div>
        {showActive && (
          <div className="summary">
            <h3>Active</h3>
            {!data.active && <p>No active repositories</p>}
            {data.active?.map((id) => (
              <div
                className={other.active?.includes(id) ? "" : "changed"}
                key={id}
              >
                {name(id, data)}
              </div>
            ))}
          </div>
        )}
        {[...ids].map((id) => {
          const p = data.projects[id] ?? empty,
            q = other.projects[id] ?? empty;
          return (
            <div className="summary" key={id}>
              <h3 className={p.title !== q.title ? "changed" : ""}>
                {name(Number(id), data)}
              </h3>
              <div className={notes(p) !== notes(q) ? "changed" : ""}>
                Notes<pre>{notes(p) || "—"}</pre>
              </div>
              {Number(id) >= 0 && (
                <div
                  className={
                    JSON.stringify(p.keys) !== JSON.stringify(q.keys)
                      ? "changed"
                      : ""
                  }
                >
                  API keys
                  {!p.keys.length && <pre>—</pre>}
                  {p.keys.map((key, i) => (
                    <pre key={i}>
                      {key.label} · {show ? key.value : "••••••••"}{" "}
                      {key.value !== q.keys[i]?.value ? "(different)" : ""}
                    </pre>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <Modal
      title={remote ? "Review sync changes" : "Folder sync"}
      close={close}
      wide={!!remote}
    >
      {vault.error && <p role="alert">{vault.error}</p>}
      {!remote && !vault.error && (
        <p>
          {vault.config
            ? "Your local data matches the sync file. GitDash checks every 30 seconds."
            : "Set up an encrypted sync file in Settings."}
        </p>
      )}
      {review && remote && (
        <>
          <p>
            Choose one complete version for this device and the shared file. The
            other version will be replaced.
          </p>
          <button onClick={() => setShow(!show)}>
            {show ? "Hide" : "Show"} API keys
          </button>
          <div className="versions">
            <h2>This device</h2>
            <h2>Sync file</h2>
          </div>
          <div
            className="versions details"
            style={{
              gridTemplateRows:
                "repeat(" + (ids.size + (showActive ? 2 : 1)) + ",auto)",
            }}
          >
            {column(local, remote)}
            {column(remote, local)}
          </div>
          {stale ? (
            <p role="alert">
              The file changed. Check again to refresh this comparison.
            </p>
          ) : (
            <div className="versions">
              {[false, true].map((useFile) => (
                <button
                  key={String(useFile)}
                  className="primary"
                  disabled={vault.busy}
                  onClick={async () => {
                    if (await vault.resolve(review, useFile)) close();
                  }}
                >
                  {useFile ? "Use sync file" : "Keep this device"}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <div className="actions">
        <button onClick={settings}>Settings</button>
        <button
          className="right"
          disabled={vault.busy}
          onClick={async () => {
            await vault.check();
            setReview(vault.get().proposal);
            setShow(false);
          }}
        >
          {vault.busy ? "Checking…" : "Check again"}
        </button>
      </div>
    </Modal>
  );
}
