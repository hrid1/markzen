'use client';

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import type { Schema } from '@markzen/api-client';
import { GripVertical } from 'lucide-react';
import { statuses } from './client';

type Task = Schema['Task'];
type Status = Schema['Move']['status'];
type BoardProps = {
  tasks: Task[];
  prefix: string;
  list: boolean;
  canMove: boolean;
  openTask: (id: string) => void;
  move: (id: string, status: Status, before?: string) => void;
};

function Card({
  task,
  prefix,
  canMove,
  openTask,
}: {
  task: Task;
  prefix: string;
  canMove: boolean;
  openTask: BoardProps['openTask'];
}) {
  const drag = useDraggable({ id: task.id, disabled: !canMove });
  const drop = useDroppable({
    id: 'before:' + task.id,
    data: { status: task.status, before: task.id },
    disabled: !canMove,
  });
  const transform =
    drag.transform &&
    `translate3d(${drag.transform.x}px,${drag.transform.y}px,0)`;
  return (
    <div className="drop-slot" ref={drop.setNodeRef} data-over={drop.isOver}>
      <article
        className="task-card"
        ref={drag.setNodeRef}
        style={{
          transform: transform || undefined,
          zIndex: drag.isDragging ? 3 : undefined,
        }}
      >
        <div className="task-card-top">
          <span>
            {prefix}-{task.task_number}
          </span>
          {canMove && (
            <button
              className="drag-handle"
              type="button"
              aria-label={`Drag ${task.title}`}
              ref={drag.setActivatorNodeRef}
              {...drag.listeners}
              {...drag.attributes}
            >
              <GripVertical size={15} aria-hidden />
            </button>
          )}
        </div>
        <button className="card-title" onClick={() => openTask(task.id)}>
          {task.title}
        </button>
        <div className="task-card-meta">
          <span className="tag">{task.priority ?? 'Medium'}</span>
          <span>{task.source}</span>
        </div>
      </article>
    </div>
  );
}

function Column({
  status,
  tasks,
  prefix,
  canMove,
  openTask,
}: {
  status: Status;
  tasks: Task[];
  prefix: string;
  canMove: boolean;
  openTask: BoardProps['openTask'];
}) {
  const drop = useDroppable({
    id: 'column:' + status,
    data: { status },
    disabled: !canMove,
  });
  return (
    <section
      className="board-column"
      aria-label={status}
      ref={drop.setNodeRef}
      data-over={drop.isOver}
    >
      <h2>
        <span className="column-dot" data-status={status} />
        {status}
        <small>{tasks.length}</small>
      </h2>
      {tasks.map((task) => (
        <Card key={task.id} {...{ task, prefix, canMove, openTask }} />
      ))}
      {!tasks.length && <p className="column-empty">No tasks</p>}
    </section>
  );
}

export function Board({
  tasks,
  prefix,
  list,
  canMove,
  openTask,
  move,
}: BoardProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );
  function onDragEnd({ active, over }: DragEndEvent) {
    if (over?.data.current && over.data.current.before !== active.id) {
      move(
        String(active.id),
        over.data.current.status,
        over.data.current.before,
      );
    }
  }
  if (list)
    return tasks.length ? (
      <ul className="task-list panel">
        {tasks.map((task) => (
          <li key={task.id}>
            <button className="card-title" onClick={() => openTask(task.id)}>
              {prefix}-{task.task_number} · {task.title}
            </button>
            {canMove ? (
              <select
                aria-label={`Move ${task.title}`}
                value={task.status ?? 'Backlog'}
                onChange={(event) =>
                  move(task.id, event.target.value as Status)
                }
              >
                {statuses.map((status) => (
                  <option key={status}>{status}</option>
                ))}
              </select>
            ) : (
              <span>{task.status}</span>
            )}
            <span className="tag">{task.priority}</span>
          </li>
        ))}
      </ul>
    ) : (
      <div className="panel empty">No tasks match this view.</div>
    );
  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="board">
        {statuses.map((status) => (
          <Column
            key={status}
            status={status}
            tasks={tasks.filter(
              (task) => (task.status ?? 'Backlog') === status,
            )}
            {...{ prefix, canMove, openTask }}
          />
        ))}
      </div>
    </DndContext>
  );
}
