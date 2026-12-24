import { useEffect, useRef, useState } from "react";
import { Archive, ChevronDown, Copy, Trash2 } from "lucide-react";
import { Modal } from "./Projects";
import { copyText } from "./clipboard";
import type { ArchivedNote } from "./vault";
import type { Vault } from "./useVault";

function Entry({ entry, remove }: { entry: ArchivedNote; remove: () => void }) {
  const [expanded, expand] = useState(false);
  const [status, setStatus] = useState("");
  const [offset, move] = useState(0);
  const start = useRef<number | null>(null);
  const dragged = useRef(false);
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(""), 2000);
    return () => clearTimeout(timer);
  }, [status]);
  async function copy() {
    try {
      await copyText(entry.text);
      setStatus("Copied");
    } catch {
      setStatus("Copy failed");
    }
  }
  return (
    <li className="archiveEntry">
      <div className="swipeTrack">
        {offset !== 0 && (
          <div className="swipeHint" aria-hidden="true">
            {offset > 0 ? <Copy size={18} /> : <Trash2 size={18} />}
          </div>
        )}
        <div
          className="archiveRow"
          style={{ transform: "translateX(" + offset + "px)" }}
        >
          <button
            className="archiveSummary"
            aria-expanded={expanded}
            onPointerDown={(e) => {
              if (!e.isPrimary || e.button !== 0) return;
              dragged.current = false;
              start.current = e.clientX;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (start.current === null || !e.isPrimary) return;
              const delta = e.clientX - start.current;
              if (Math.abs(delta) > 7) dragged.current = true;
              if (dragged.current) move(Math.max(-82, Math.min(82, delta)));
            }}
            onPointerCancel={() => {
              start.current = null;
              move(0);
            }}
            onPointerUp={(e) => {
              if (start.current === null || !e.isPrimary) return;
              const delta = e.clientX - start.current;
              start.current = null;
              move(0);
              if (Math.abs(delta) < 58) return;
              dragged.current = true;
              if (delta > 0) void copy();
              else remove();
            }}
            onClick={(e) => {
              if (!e.detail || !dragged.current) expand(!expanded);
            }}
          >
            <ChevronDown size={16} />
            <span>
              <strong>{entry.project}</strong>
              <time dateTime={new Date(entry.usedAt).toISOString()}>
                {new Date(entry.usedAt).toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </time>
              {!expanded && (
                <span className="archiveSnippet">{entry.text}</span>
              )}
            </span>
          </button>
          <button
            aria-label={"Copy note from " + entry.project}
            title="Copy"
            onClick={copy}
          >
            <Copy size={16} />
          </button>
          <button
            aria-label={"Delete note from " + entry.project}
            title="Delete"
            onClick={remove}
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
      {status && <div role="status">{status}</div>}
      {expanded && <div className="archiveText">{entry.text}</div>}
    </li>
  );
}

export function NoteArchive({
  vault,
  demo,
  close,
}: {
  vault: Vault;
  demo: boolean;
  close: () => void;
}) {
  const entries = vault.archive ?? [];
  const [pending, confirm] = useState<ArchivedNote | "all">();
  const clear = pending === "all";
  return (
    <Modal title="Archive" close={close} expanded>
      <div className="archiveBar">
        <span>
          {entries.length} {entries.length === 1 ? "note" : "notes"} ·{" "}
          {demo ? "Demo session" : "This device"}
        </span>
        <button
          disabled={!entries.length || vault.busy}
          onClick={() => confirm("all")}
        >
          <Trash2 size={15} />
          Clear archive
        </button>
      </div>
      {vault.error && <p role="alert">{vault.error}</p>}
      {entries.length ? (
        <>
          <p className="archiveHint">
            Tap to expand. Swipe right to copy or left to delete.
          </p>
          <ul className="archiveList">
            {entries.map((entry) => (
              <Entry
                key={entry.id}
                entry={entry}
                remove={() => confirm(entry)}
              />
            ))}
          </ul>
        </>
      ) : (
        <div className="archiveEmpty">
          <Archive size={32} />
          <strong>No archived notes</strong>
          <span>Choose Use in expanded notes to archive a copy here.</span>
        </div>
      )}
      {pending && (
        <Modal
          title={clear ? "Clear archive?" : "Delete archived note?"}
          close={() => confirm(undefined)}
        >
          <p>
            {clear
              ? "All archived notes on this device for this account will be permanently deleted."
              : "This permanently deletes the archived note from " +
                pending.project +
                "."}{" "}
            Active notes will stay unchanged.
          </p>
          <div className="actions">
            <button onClick={() => confirm(undefined)}>Cancel</button>
            <button
              className="primary danger"
              disabled={vault.busy}
              onClick={async () => {
                await vault.editArchive((items) =>
                  clear ? [] : items.filter((item) => item.id !== pending.id),
                );
                confirm(undefined);
              }}
            >
              {clear ? "Clear all" : "Delete"}
            </button>
          </div>
        </Modal>
      )}
    </Modal>
  );
}
