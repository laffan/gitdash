import { type ReactNode, useState } from "react";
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
function Slot({
  id,
  name,
  previous,
  next,
  move,
  editing,
  children,
}: {
  id: number;
  name: string;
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
        aria-label={"Move " + name + " earlier"}
        disabled={previous === undefined}
        onClick={() => move(id, previous!)}
      >
        <ArrowLeft />
      </button>
      <button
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
        <div className={"grid" + (dragging ? " dragging" : "")}>
          {displayed.map(({ id, name }, i) => (
            <Slot
              key={id}
              id={id}
              name={name}
              previous={displayed[i - 1]?.id}
              next={displayed[i + 1]?.id}
              move={place}
              editing={editing}
            >
              {(controls) => children(id, controls)}
            </Slot>
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
