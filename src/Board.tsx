import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";
import {
  DndContext,
  closestCenter,
  pointerWithin,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, ArrowLeft, ArrowRight } from "lucide-react";

type Move = (from: number, to: number) => Promise<boolean>;

// Height of the notes, commits or files area, shared by every pinned card.
const heights = { min: 60, initial: 105, max: 640 };
const clamp = (height: number) =>
  Math.round(Math.min(heights.max, Math.max(heights.min, height)));
function savedHeight() {
  return clamp(
    Number(localStorage.getItem("card-height")) || heights.initial,
  );
}
function Slot({
  id,
  name,
  previous,
  next,
  move,
  editing,
  resizer,
  children,
}: {
  id: number;
  name: string;
  resizer: ReactNode;
  previous?: number;
  next?: number;
  move: Move;
  editing: boolean;
  children: (controls: ReactNode) => ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
  } = useSortable({ id: String(id) });
  const controls = editing ? (
    <>
      <button
        className="mover"
        aria-label={"Move " + name + " earlier"}
        disabled={previous === undefined}
        onClick={() => move(id, previous!)}
      >
        <ArrowLeft />
      </button>
      <button
        className="mover"
        aria-label={"Move " + name + " later"}
        disabled={next === undefined}
        onClick={() => move(id, next!)}
      >
        <ArrowRight />
      </button>
    </>
  ) : (
    <button
      className="grip"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label={"Drag " + name + " to reorder"}
      title="Drag to reorder"
    >
      <GripVertical size={18} />
    </button>
  );
  return (
    <div className={"slot" + (isOver ? " target" : "")}>
      <div
        className={"movable" + (isDragging ? " lifted" : "")}
        ref={setNodeRef}
        style={{
          transform: CSS.Translate.toString(transform),
          transition: isDragging ? "none" : transition,
        }}
      >
        {children(controls)}
        {resizer}
      </div>
    </div>
  );
}
export function Board({
  cards,
  move,
  editing,
  children,
}: {
  cards: { id: number; name: string }[];
  move: Move;
  editing: boolean;
  children: (id: number, controls: ReactNode) => ReactNode;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 3 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const [dragging, setDragging] = useState(false);
  const [optimistic, setOptimistic] = useState<number[]>();
  const grid = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(savedHeight);
  const [resizing, setResizing] = useState(false);
  const drag = useRef<{ y: number; from: number; to: number; rows: number }>(
    undefined,
  );
  function resize(next: number) {
    setHeight(next);
    localStorage.setItem("card-height", String(next));
  }
  function startResize(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    // Every row above grows too. Share the movement between them so that the
    // edge stays under the pointer.
    const bottom = handle.getBoundingClientRect().bottom;
    const rows = new Set(
      Array.from(grid.current!.children, (slot) =>
        Math.round(slot.getBoundingClientRect().top),
      ).filter((top) => top < bottom),
    ).size;
    drag.current = { y: event.clientY, from: height, to: height, rows };
    setResizing(true);
  }
  function moveResize(event: PointerEvent) {
    const current = drag.current;
    if (!current) return;
    current.to = clamp(
      current.from + (event.clientY - current.y) / current.rows,
    );
    // Skip React while dragging. The cards only depend on this property.
    grid.current!.style.setProperty("--card-body", current.to + "px");
  }
  function endResize() {
    if (!drag.current) return;
    resize(drag.current.to);
    drag.current = undefined;
    setResizing(false);
  }
  const byId = new Map(cards.map((card) => [card.id, card]));
  const displayed =
    optimistic &&
    optimistic.length === cards.length &&
    optimistic.every((id) => byId.has(id))
      ? optimistic.map((id) => byId.get(id)!)
      : cards;
  function place(from: number, to: number) {
    const order = displayed.map((card) => card.id);
    const start = order.indexOf(from),
      end = order.indexOf(to);
    if (start < 0 || end < 0) return Promise.resolve(false);
    order.splice(start, 1);
    order.splice(end, 0, from);
    setOptimistic(order);
    const result = move(from, to);
    void result.finally(() =>
      setOptimistic((current) => (current === order ? undefined : current)),
    );
    return result;
  }
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={(args) => {
        const underPointer = pointerWithin(args);
        return underPointer.length ? underPointer : closestCenter(args);
      }}
      onDragStart={() => setDragging(true)}
      onDragCancel={() => setDragging(false)}
      onDragEnd={({ active, over }) => {
        setDragging(false);
        if (over && active.id !== over.id)
          place(Number(active.id), Number(over.id));
      }}
    >
      <SortableContext
        items={displayed.map((c) => String(c.id))}
        strategy={rectSortingStrategy}
      >
        <div
          ref={grid}
          className={
            "grid" +
            (dragging ? " dragging" : "") +
            (resizing ? " resizing" : "")
          }
          style={{ "--card-body": height + "px" } as CSSProperties}
        >
          {displayed.map(({ id, name }, i) => (
            <Slot
              key={id}
              id={id}
              name={name}
              previous={displayed[i - 1]?.id}
              next={displayed[i + 1]?.id}
              move={place}
              editing={editing}
              resizer={
                <div
                  className="resizer"
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="Height of pinned cards"
                  aria-valuemin={heights.min}
                  aria-valuemax={heights.max}
                  aria-valuenow={height}
                  title="Drag to resize pinned cards. Double-click to reset."
                  // They all set the same height, so one keyboard stop is enough.
                  tabIndex={i ? -1 : 0}
                  onPointerDown={startResize}
                  onPointerMove={moveResize}
                  onPointerUp={endResize}
                  onLostPointerCapture={endResize}
                  onDoubleClick={() => resize(heights.initial)}
                  onKeyDown={(event) => {
                    const step = { ArrowUp: -15, ArrowDown: 15 }[event.key];
                    if (!step) return;
                    event.preventDefault();
                    resize(clamp(height + step));
                  }}
                />
              }
            >
              {(controls) => children(id, controls)}
            </Slot>
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
