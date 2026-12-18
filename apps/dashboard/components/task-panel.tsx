'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Schema } from '@markzen/api-client';
import { X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  categories,
  client,
  path,
  payload,
  priorities,
  statuses,
} from './client';
import { Button } from './ui/button';
import type { RunAction } from './workbench';

export function TaskPanel({
  id,
  members,
  profile,
  canManage,
  message,
  close,
  run,
}: {
  id: string;
  members: Schema['Member'][];
  profile: Schema['Profile'];
  canManage: boolean;
  message: string;
  close: () => void;
  run: RunAction;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState('');
  const [editSnapshot, setEditSnapshot] = useState<Schema['Task']>();
  const query = useQueryClient();
  useEffect(() => {
    modal.current?.showModal();
  }, []);
  const task = useQuery({
    queryKey: ['task', id],
    queryFn: async () =>
      payload(await client.GET('/api/v1/tasks/{task_id}', path(id))),
  });
  const editBase = editSnapshot ?? task.data;
  useEffect(() => {
    if (task.data) setEditSnapshot((current) => current ?? task.data);
  }, [task.data]);
  const comments = useQuery({
    queryKey: ['comments', id],
    queryFn: async () =>
      payload(await client.GET('/api/v1/tasks/{task_id}/comments', path(id))),
  });
  const activity = useQuery({
    queryKey: ['activity', id],
    queryFn: async () =>
      payload(await client.GET('/api/v1/tasks/{task_id}/activity', path(id))),
  });
  const attachments = useQuery({
    queryKey: ['attachments', id],
    queryFn: async () =>
      payload(
        await client.GET('/api/v1/tasks/{task_id}/attachments', path(id)),
      ),
  });
  const feedback = useQuery({
    queryKey: ['feedback-context', id],
    queryFn: async () =>
      payload(
        await client.GET('/api/v1/tasks/{task_id}/feedback-context', path(id)),
      ),
  });

  function updateTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editBase) return;
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? '');
    const body: Schema['TaskPatch'] = {
      expected_updated_at: editBase.updated_at,
    };
    if (value('title') !== editBase.title) body.title = value('title');
    if (value('description') !== editBase.description)
      body.description = value('description');
    if (value('status') !== editBase.status)
      body.status = value('status') as Schema['TaskInput']['status'];
    if (value('priority') !== editBase.priority)
      body.priority = value('priority') as Schema['TaskInput']['priority'];
    if (value('category') !== editBase.category)
      body.category = value('category') as Schema['TaskInput']['category'];
    if (value('due_date') !== (editBase.due_date ?? ''))
      body.due_date = value('due_date') || null;
    if (value('assignee_id') !== (editBase.assignee_id ?? ''))
      body.assignee_id = value('assignee_id') || null;
    if (value('labels') !== (editBase.labels ?? []).join(', ')) {
      body.labels = value('labels')
        .split(',')
        .map((label) => label.trim())
        .filter(Boolean);
    }
    void run(async () => {
      const result = await client.PATCH('/api/v1/tasks/{task_id}', {
        ...path(id),
        body,
      });
      if (result.response.status === 409) {
        await task.refetch({ throwOnError: true });
        return;
      }
      const saved = payload(result);
      query.setQueryData(['task', id], saved);
      setEditSnapshot(saved);
    });
  }

  function sendComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const data = new FormData(element);
    void run(async () => {
      payload(
        await client.POST('/api/v1/tasks/{task_id}/comments', {
          ...path(id),
          body: {
            content: String(data.get('content')),
            visibility: data.get('internal') ? 'internal' : 'public',
          },
        }),
      );
      element.reset();
    });
  }

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const file = new FormData(element).get('image');
    if (!(file instanceof File) || !file.size) return;
    void run(async () => {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
        throw new Error('Choose a PNG, JPEG, or WebP image.');
      const { url, attachment } = payload(
        await client.POST('/api/v1/attachments/upload-url', {
          params: { query: { task_id: id } },
          body: {
            file_name: file.name,
            file_size: file.size,
            content_type: file.type as Schema['UploadRequest']['content_type'],
          },
        }),
      );
      const sent = await fetch(url, {
        method: 'PUT',
        credentials: 'omit',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!sent.ok) throw new Error('Image upload failed.');
      payload(
        await client.POST('/api/v1/attachments/complete', {
          params: { query: { attachment_id: attachment.id } },
        }),
      );
      element.reset();
    });
  }

  return (
    <dialog
      ref={modal}
      className="task-panel"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      aria-labelledby="task-panel-title"
    >
      <header className="row">
        <h2 id="task-panel-title">Task details</h2>
        <Button variant="ghost" aria-label="Close task" onClick={close}>
          <X size={20} />
        </Button>
      </header>
      {message && (
        <p role="alert" className="error">
          {message}
        </p>
      )}
      {task.isPending && <p>Loading task…</p>}
      {task.isError && <p role="alert">{task.error.message}</p>}
      {task.data && editBase && (
        <>
          {editBase.updated_at !== task.data.updated_at && (
            <div className="row">
              <p role="alert">
                This task changed while you were editing. Reloading replaces
                your unsaved edits.
              </p>
              <Button type="button" onClick={() => setEditSnapshot(task.data)}>
                Reload task fields
              </Button>
            </div>
          )}
          <form
            className="form-stack"
            key={editBase.updated_at}
            onSubmit={updateTask}
          >
            <label>
              Title
              <input
                name="title"
                defaultValue={editBase.title}
                required
                maxLength={120}
              />
            </label>
            <label>
              Description
              <textarea
                name="description"
                defaultValue={editBase.description}
                rows={4}
                maxLength={4000}
              />
            </label>
            <div className="field-grid">
              <label>
                Status
                <select name="status" defaultValue={editBase.status}>
                  {statuses.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label>
                Priority
                <select name="priority" defaultValue={editBase.priority}>
                  {priorities.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label>
                Category
                <select name="category" defaultValue={editBase.category}>
                  {categories.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label>
                Due date
                <input
                  type="date"
                  name="due_date"
                  defaultValue={editBase.due_date ?? ''}
                />
              </label>
            </div>
            <label>
              Assignee
              <select
                name="assignee_id"
                defaultValue={editBase.assignee_id ?? ''}
              >
                <option value="">Unassigned</option>
                {members.map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Labels
              <input
                name="labels"
                defaultValue={editBase.labels?.join(', ')}
                placeholder="Comma-separated labels"
              />
            </label>
            <div className="row">
              <Button variant="primary">Save task</Button>
              <Button
                type="button"
                onClick={() =>
                  void run(async () => {
                    const route = task.data.archived_at
                      ? '/api/v1/tasks/{task_id}/restore'
                      : '/api/v1/tasks/{task_id}/archive';
                    payload(await client.POST(route, path(id)));
                  })
                }
              >
                {task.data.archived_at ? 'Restore' : 'Archive'}
              </Button>
            </div>
          </form>
          {feedback.data?.context && (
            <section className="task-section">
              <h3>Technical context</h3>
              <p>{feedback.data.context.pageUrl}</p>
              <details>
                <summary>View browser and element details</summary>
                <pre className="context">
                  {JSON.stringify(feedback.data.context, null, 2)}
                </pre>
              </details>
            </section>
          )}
          <section className="task-section">
            <h3>Attachments</h3>
            <ul className="rows">
              {attachments.data?.map((item) => (
                <li key={item.id}>
                  <button
                    className="card-title"
                    onClick={() =>
                      void run(async () => {
                        const result = payload(
                          await client.GET(
                            '/api/v1/attachments/{attachment_id}/download-url',
                            { params: { path: { attachment_id: item.id } } },
                          ),
                        );
                        const link = document.createElement('a');
                        link.href = result.url;
                        link.rel = 'noreferrer';
                        link.click();
                      })
                    }
                  >
                    {item.file_name}
                  </button>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      void run(async () => {
                        payload(
                          await client.DELETE(
                            '/api/v1/attachments/{attachment_id}',
                            { params: { path: { attachment_id: item.id } } },
                          ),
                        );
                      })
                    }
                  >
                    Delete
                  </Button>
                </li>
              ))}
            </ul>
            <form className="form-stack" onSubmit={upload}>
              <label>
                Attach image
                <input
                  name="image"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  required
                />
              </label>
              <Button>Upload image</Button>
            </form>
          </section>
          <section className="task-section">
            <h3>Comments</h3>
            <ul className="comments">
              {comments.data?.map((comment) => (
                <li key={comment.id}>
                  {editing === comment.id ? (
                    <form
                      className="form-stack"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const content = String(
                          new FormData(event.currentTarget).get('content'),
                        );
                        void run(async () => {
                          payload(
                            await client.PATCH(
                              '/api/v1/comments/{comment_id}',
                              {
                                params: { path: { comment_id: comment.id } },
                                body: {
                                  content,
                                  visibility: comment.visibility,
                                },
                              },
                            ),
                          );
                          setEditing('');
                        });
                      }}
                    >
                      <label>
                        Comment
                        <textarea
                          name="content"
                          defaultValue={comment.content}
                          required
                          maxLength={4000}
                        />
                      </label>
                      <div className="row">
                        <Button>Save comment</Button>
                        <Button type="button" onClick={() => setEditing('')}>
                          Cancel
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <p>{comment.content}</p>
                  )}
                  <small>
                    {comment.visibility === 'internal'
                      ? 'Internal note'
                      : 'Public comment'}{' '}
                    · {new Date(comment.created_at).toLocaleString()}
                  </small>
                  {(canManage || comment.author_user_id === profile.id) &&
                    editing !== comment.id && (
                      <div className="row">
                        <Button
                          variant="ghost"
                          onClick={() => setEditing(comment.id)}
                        >
                          Edit comment
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            void run(async () => {
                              payload(
                                await client.DELETE(
                                  '/api/v1/comments/{comment_id}',
                                  {
                                    params: {
                                      path: { comment_id: comment.id },
                                    },
                                  },
                                ),
                              );
                            })
                          }
                        >
                          Delete comment
                        </Button>
                      </div>
                    )}
                </li>
              ))}
            </ul>
            <form className="form-stack" onSubmit={sendComment}>
              <label>
                Write a comment
                <textarea name="content" maxLength={4000} required />
              </label>
              <label className="check">
                <input name="internal" type="checkbox" /> Internal note
              </label>
              <Button>Post comment</Button>
            </form>
          </section>
          <section className="task-section">
            <h3>Activity</h3>
            <ul className="rows">
              {activity.data?.map((item) => (
                <li key={item.id}>
                  <span>{item.action.replaceAll('_', ' ')}</span>
                  <time dateTime={item.created_at}>
                    {new Date(item.created_at).toLocaleString()}
                  </time>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </dialog>
  );
}
