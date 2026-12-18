'use client';

import { useQuery } from '@tanstack/react-query';
import type { Schema } from '@markzen/api-client';
import { useState, type FormEvent } from 'react';
import { client, payload } from './client';
import { Button } from './ui/button';
import type { RunAction } from './workbench';

export function ProjectSettings({
  project,
  manage,
  run,
}: {
  project: Schema['Project'];
  manage: boolean;
  run: RunAction;
}) {
  const script = `<script src="${process.env.NEXT_PUBLIC_MARKZEN_WIDGET_URL ?? 'http://127.0.0.1:4300/markzen.js'}" data-project-key="${project.public_project_key}" data-api-origin="${process.env.NEXT_PUBLIC_MARKZEN_API_ORIGIN ?? 'http://127.0.0.1:8000'}" defer></script>`;
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      payload(
        await client.PATCH('/api/v1/projects/{project_id}', {
          params: { path: { project_id: project.id } },
          body: {
            name: String(form.get('name')),
            website_url: String(form.get('website')),
            task_prefix: project.task_prefix,
            description: String(form.get('description')),
            origins: String(form.get('origins'))
              .split(',')
              .map((value) => value.trim())
              .filter(Boolean),
            appearance: {
              button_label: String(form.get('label')),
              color: String(form.get('color')),
            },
          },
        }),
      );
    });
  }
  return (
    <div className="settings-grid">
      <section className="panel">
        <h2>Project settings</h2>
        <form key={project.id} className="form-stack" onSubmit={save}>
          <fieldset disabled={!manage || project.status === 'archived'}>
            <label>
              Name
              <input
                name="name"
                defaultValue={project.name}
                required
                maxLength={120}
              />
            </label>
            <label>
              Website
              <input
                name="website"
                type="url"
                defaultValue={project.website_url}
                required
              />
            </label>
            <label>
              Description
              <textarea
                name="description"
                defaultValue={project.description}
                maxLength={1000}
              />
            </label>
            <label>
              Allowed website origins
              <input
                name="origins"
                defaultValue={project.origins?.join(', ')}
                placeholder="https://example.com, https://staging.example.com"
              />
            </label>
            <label>
              Widget button label
              <input
                name="label"
                defaultValue={
                  project.appearance?.button_label ?? 'Send feedback'
                }
                required
              />
            </label>
            <label>
              Widget color
              <input
                name="color"
                type="color"
                defaultValue={project.appearance?.color ?? '#6366F1'}
              />
            </label>
            <Button variant="primary">Save project</Button>
          </fieldset>
        </form>
        {manage && project.status === 'active' && (
          <Button
            onClick={() =>
              void run(async () => {
                payload(
                  await client.POST('/api/v1/projects/{project_id}/archive', {
                    params: { path: { project_id: project.id } },
                  }),
                );
              })
            }
          >
            Archive project
          </Button>
        )}
      </section>
      <section className="panel">
        <h2>Install the widget</h2>
        <p>
          Add this script to a page on an allowed origin and share a guest
          invitation from Team.
        </p>
        <textarea
          aria-label="Widget install script"
          readOnly
          rows={6}
          value={script}
        />
      </section>
    </div>
  );
}

export function Team({
  workspace,
  project,
  members,
  run,
}: {
  workspace: Schema['Workspace'];
  project?: Schema['Project'];
  members: Schema['Member'][];
  run: RunAction;
}) {
  const [link, setLink] = useState('');
  const canManage = workspace.role === 'owner' || workspace.role === 'admin';
  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      const role = form.get('role') as Schema['InvitationInput']['role'];
      const result = payload(
        await client.POST('/api/v1/workspaces/{workspace_id}/invitations', {
          params: { path: { workspace_id: workspace.id } },
          body: {
            email: String(form.get('email')),
            role,
            project_id: form.get('project') === 'yes' ? project?.id : undefined,
          },
        }),
      );
      setLink(result.url);
    });
  }
  return (
    <div className="settings-grid">
      <section className="panel">
        <h2>Workspace members</h2>
        <ul className="rows">
          {members.map((member) => (
            <li key={member.user_id}>
              <span>
                <strong>{member.name}</strong>
                <small>{member.email}</small>
              </span>
              {workspace.role === 'owner' && member.role !== 'owner' ? (
                <select
                  aria-label={`${member.name} workspace role`}
                  value={member.role}
                  onChange={(event) => {
                    const role = event.target
                      .value as Schema['RoleInput']['role'];
                    void run(async () => {
                      payload(
                        await client.PATCH(
                          '/api/v1/workspaces/{workspace_id}/members/{member_id}',
                          {
                            params: {
                              path: {
                                workspace_id: workspace.id,
                                member_id: member.user_id,
                              },
                            },
                            body: { role },
                          },
                        ),
                      );
                    });
                  }}
                >
                  <option value="member">Member</option>
                  <option value="admin">Administrator</option>
                </select>
              ) : (
                <span className="tag">{member.role}</span>
              )}
              {canManage && project && member.role === 'member' && (
                <div className="row">
                  <Button
                    onClick={() =>
                      void run(async () => {
                        payload(
                          await client.PUT(
                            '/api/v1/projects/{project_id}/members/{member_id}',
                            {
                              params: {
                                path: {
                                  project_id: project.id,
                                  member_id: member.user_id,
                                },
                              },
                            },
                          ),
                        );
                      })
                    }
                  >
                    Grant project
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      void run(async () => {
                        payload(
                          await client.DELETE(
                            '/api/v1/projects/{project_id}/members/{member_id}',
                            {
                              params: {
                                path: {
                                  project_id: project.id,
                                  member_id: member.user_id,
                                },
                              },
                            },
                          ),
                        );
                      })
                    }
                  >
                    Remove
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      {canManage && (
        <section className="panel">
          <h2>Invite someone</h2>
          <form className="form-stack" onSubmit={invite}>
            <label>
              Email
              <input name="email" type="email" required />
            </label>
            <label>
              Role
              <select name="role">
                <option value="member">Member</option>
                <option value="admin">Administrator</option>
                {project && <option value="guest">Guest</option>}
              </select>
            </label>
            {project && (
              <label>
                Project access
                <select name="project">
                  <option value="yes">{project.name}</option>
                  <option value="no">Workspace only</option>
                </select>
              </label>
            )}
            <Button variant="primary">Send invitation</Button>
            {link && (
              <label>
                Invitation link
                <input value={link} readOnly />
              </label>
            )}
          </form>
        </section>
      )}
    </div>
  );
}

export function Notices({
  showTask,
  run,
}: {
  showTask: (id: string) => void;
  run: RunAction;
}) {
  const notices = useQuery({
    queryKey: ['notices'],
    queryFn: async () => payload(await client.GET('/api/v1/notifications')),
  });
  return (
    <section className="panel">
      <div className="row">
        <h2>Inbox</h2>
        <Button
          onClick={() =>
            void run(async () => {
              payload(await client.POST('/api/v1/notifications/read-all'));
            })
          }
        >
          Mark all as read
        </Button>
      </div>
      {notices.isPending && <p>Loading notifications…</p>}
      {notices.isError && <p role="alert">{notices.error.message}</p>}
      {notices.data?.length === 0 && <p>No notifications yet.</p>}
      <ul className="rows">
        {notices.data?.map((notice) => (
          <li key={notice.id}>
            <button
              className="card-title"
              onClick={() => {
                showTask(notice.task_id);
                void run(async () => {
                  payload(
                    await client.PATCH(
                      '/api/v1/notifications/{notice_id}/read',
                      { params: { path: { notice_id: notice.id } } },
                    ),
                  );
                });
              }}
            >
              {notice.type.replaceAll('_', ' ')}
            </button>
            <time dateTime={notice.created_at}>
              {new Date(notice.created_at).toLocaleString()}
            </time>
            {notice.read_at ? null : <span className="tag">New</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Profile({
  profile,
  run,
}: {
  profile: Schema['Profile'];
  run: RunAction;
}) {
  return (
    <section className="panel profile">
      <h2>Profile settings</h2>
      <label>
        Appearance
        <select
          defaultValue={
            typeof document === 'undefined'
              ? 'dark'
              : (document.documentElement.dataset.theme ?? 'dark')
          }
          onChange={(event) => {
            document.documentElement.dataset.theme = event.target.value;
            localStorage.setItem('markzen-theme', event.target.value);
          }}
        >
          <option value="dark">Dark</option>
          <option value="light">Light</option>
        </select>
      </label>
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const name = String(fields.get('name'));
          void run(async () => {
            payload(
              await client.PATCH('/api/v1/auth/me', {
                body: {
                  name,
                  notifications_email: fields.has('notifications_email'),
                },
              }),
            );
          });
        }}
      >
        <label>
          Name
          <input
            name="name"
            defaultValue={profile.name}
            maxLength={120}
            required
          />
        </label>
        <label>
          Email
          <input value={profile.email} readOnly />
        </label>
        <label className="check">
          <input
            name="notifications_email"
            type="checkbox"
            defaultChecked={profile.notifications_email}
          />{' '}
          Email task notifications
        </label>
        <Button variant="primary">Save profile</Button>
      </form>
    </section>
  );
}
