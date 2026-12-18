'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Schema } from '@markzen/api-client';
import {
  Bell,
  Crosshair,
  Folder,
  LayoutGrid,
  List,
  Plus,
  Settings,
  UserRound,
  Users,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { create } from 'zustand';
import { client, payload, priorities, statuses } from './client';
import { Board } from './board';
import { ProjectSettings, Team, Notices, Profile } from './settings';
import { TaskPanel } from './task-panel';
import { Button } from './ui/button';

type View =
  'board' | 'list' | 'mine' | 'project' | 'team' | 'notices' | 'profile';
const useView = create<{ view: View; setView: (view: View) => void }>(
  (set) => ({ view: 'board', setView: (view) => set({ view }) }),
);
const navigation = [
  ['board', 'Board', LayoutGrid],
  ['list', 'Task list', List],
  ['mine', 'My tasks', UserRound],
  ['project', 'Project settings', Settings],
  ['team', 'Team', Users],
  ['notices', 'Notifications', Bell],
  ['profile', 'Profile', UserRound],
] as const;

function read(form: HTMLFormElement, key: string) {
  return String(new FormData(form).get(key) ?? '');
}

export function Workbench({
  profile,
  invitation,
}: {
  profile: Schema['Profile'];
  invitation: string;
}) {
  const query = useQueryClient();
  const { view, setView } = useView();
  const [workspaceId, setWorkspace] = useState('');
  const [projectId, setProject] = useState('');
  const [selected, setSelected] = useState('');
  const [creating, setCreating] = useState<
    'workspace' | 'project' | 'task' | null
  >(null);
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const [priority, setPriority] = useState('');
  const [status, setStatus] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const workspaces = useQuery({
    queryKey: ['workspaces'],
    queryFn: async () => payload(await client.GET('/api/v1/workspaces')),
  });
  const workspace =
    workspaces.data?.find((value) => value.id === workspaceId) ??
    workspaces.data?.[0];
  const projects = useQuery({
    queryKey: ['projects', workspace?.id],
    enabled: !!workspace,
    queryFn: async () =>
      payload(
        await client.GET('/api/v1/workspaces/{workspace_id}/projects', {
          params: { path: { workspace_id: workspace!.id } },
        }),
      ),
  });
  const project =
    projects.data?.find((value) => value.id === projectId) ??
    projects.data?.find((value) => value.status === 'active') ??
    projects.data?.[0];
  const team = useQuery({
    queryKey: ['members', workspace?.id],
    enabled: !!workspace,
    queryFn: async () =>
      payload(
        await client.GET('/api/v1/workspaces/{workspace_id}/members', {
          params: { path: { workspace_id: workspace!.id } },
        }),
      ),
  });
  const tasks = useQuery({
    queryKey: ['tasks', project?.id, search, view === 'mine', archived],
    enabled: !!project && ['board', 'list', 'mine'].includes(view),
    queryFn: async () =>
      payload(
        await client.GET('/api/v1/projects/{project_id}/tasks', {
          params: {
            path: { project_id: project!.id },
            query: { q: search, mine: view === 'mine', archived, limit: 250 },
          },
        }),
      ),
  });

  async function run(action: () => Promise<void>) {
    setNotice('');
    setBusy(true);
    try {
      await action();
      await query.invalidateQueries();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  }

  function createItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    void run(async () => {
      if (creating === 'workspace') {
        const result = payload(
          await client.POST('/api/v1/workspaces', {
            body: { name: read(form, 'name') },
          }),
        );
        setWorkspace(result.id);
        setProject('');
      }
      if (creating === 'project' && workspace) {
        const result = payload(
          await client.POST('/api/v1/workspaces/{workspace_id}/projects', {
            params: { path: { workspace_id: workspace.id } },
            body: {
              name: read(form, 'name'),
              task_prefix: read(form, 'prefix'),
              website_url: read(form, 'url'),
              description: '',
            },
          }),
        );
        setProject(result.id);
        setView('board');
      }
      if (creating === 'task' && project) {
        const result = payload(
          await client.POST('/api/v1/projects/{project_id}/tasks', {
            params: { path: { project_id: project.id } },
            body: {
              title: read(form, 'name'),
              description: read(form, 'description'),
              status: 'Backlog',
              priority: 'Medium',
              category: 'General feedback',
            },
          }),
        );
        setSelected(result.id);
      }
      setCreating(null);
    });
  }

  const isTaskView = ['board', 'list', 'mine'].includes(view);
  const canManage = workspace && ['owner', 'admin'].includes(workspace.role);

  return (
    <div className="workbench">
      <aside className="sidebar">
        <a href="/" className="brand">
          <Crosshair aria-hidden /> Markzen
        </a>
        <label className="workspace-label">
          Workspace
          <select
            value={workspace?.id ?? ''}
            onChange={(event) => {
              setWorkspace(event.target.value);
              setProject('');
              setSelected('');
            }}
          >
            {!workspace && <option value="">No workspace</option>}
            {workspaces.data?.map((value) => (
              <option key={value.id} value={value.id}>
                {value.name}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          variant="ghost"
          onClick={() => setCreating('workspace')}
        >
          <Plus size={16} aria-hidden /> New workspace
        </Button>
        <div className="nav-group">
          <p>Projects</p>
          {projects.data?.map((value) => (
            <button
              className="nav-link"
              key={value.id}
              aria-current={value.id === project?.id ? 'page' : undefined}
              onClick={() => {
                setProject(value.id);
                setSelected('');
                setView('board');
              }}
            >
              <Folder size={16} aria-hidden />
              {value.name}
              {value.status === 'archived' && (
                <span className="muted"> · Archived</span>
              )}
            </button>
          ))}
          {canManage && (
            <Button variant="ghost" onClick={() => setCreating('project')}>
              <Plus size={16} aria-hidden /> New project
            </Button>
          )}
        </div>
        <nav aria-label="Workspace navigation" className="nav-group">
          {navigation.map(([value, label, Icon]) => (
            <button
              key={value}
              className="nav-link"
              aria-current={view === value ? 'page' : undefined}
              onClick={() => {
                setView(value);
                setSelected('');
              }}
            >
              <Icon size={16} aria-hidden />
              {label}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div>
            <strong>{profile.name}</strong>
            <small>{profile.email}</small>
          </div>
          <Button
            variant="ghost"
            onClick={() =>
              void run(async () => {
                payload(await client.POST('/api/v1/auth/logout'));
                query.clear();
                window.location.assign('/');
              })
            }
          >
            Sign out
          </Button>
        </div>
      </aside>
      <main className="workspace">
        <header className="workspace-header">
          <div>
            <p>{workspace?.name ?? 'Workspace'}</p>
            <h1>
              {view === 'notices'
                ? 'Notifications'
                : view === 'profile'
                  ? 'Profile'
                  : view === 'team'
                    ? 'Team'
                    : (project?.name ?? 'Your projects')}
            </h1>
          </div>
          {project?.status === 'active' && isTaskView && (
            <Button variant="primary" onClick={() => setCreating('task')}>
              <Plus size={18} aria-hidden /> New task
            </Button>
          )}
        </header>
        {notice && (
          <p role="alert" className="error status-banner">
            {notice}
          </p>
        )}
        {(workspaces.isError || projects.isError) && (
          <p role="alert">
            The workspace could not be loaded. Refresh to retry.
          </p>
        )}
        {invitation && (
          <section className="panel invitation">
            <p>Join the workspace from your invitation.</p>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  payload(
                    await client.POST('/api/v1/invitations/accept', {
                      body: { token: invitation },
                    }),
                  );
                  window.location.replace('/');
                })
              }
            >
              Accept invitation
            </Button>
          </section>
        )}
        {creating && (
          <section className="panel creation">
            <h2>New {creating}</h2>
            <form className="form-stack" onSubmit={createItem}>
              <label>
                {creating === 'task' ? 'Task title' : 'Name'}
                <input name="name" required maxLength={120} autoFocus />
              </label>
              {creating === 'project' && (
                <>
                  <label>
                    Website URL
                    <input
                      type="url"
                      name="url"
                      placeholder="https://example.com"
                      required
                    />
                  </label>
                  <label>
                    Task prefix
                    <input
                      name="prefix"
                      required
                      pattern="[A-Za-z][A-Za-z0-9]{1,7}"
                      placeholder="WEB"
                    />
                  </label>
                </>
              )}
              {creating === 'task' && (
                <label>
                  Description
                  <textarea name="description" maxLength={4000} />
                </label>
              )}
              <div className="row">
                <Button variant="primary" disabled={busy}>
                  Create {creating}
                </Button>
                <Button type="button" onClick={() => setCreating(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          </section>
        )}
        {view === 'profile' && <Profile profile={profile} run={run} />}
        {view === 'notices' && <Notices showTask={setSelected} run={run} />}
        {view === 'team' && workspace && (
          <Team
            workspace={workspace}
            project={project}
            members={team.data ?? []}
            run={run}
          />
        )}
        {view === 'project' && project && (
          <ProjectSettings project={project} manage={!!canManage} run={run} />
        )}
        {isTaskView && project && (
          <>
            <div className="toolbar">
              <label>
                Search tasks
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search by title or description"
                />
              </label>
              <label>
                Priority
                <select
                  value={priority}
                  onChange={(event) => setPriority(event.target.value)}
                >
                  <option value="">All priorities</option>
                  {priorities.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label>
                Status
                <select
                  value={status}
                  onChange={(event) => setStatus(event.target.value)}
                >
                  <option value="">All statuses</option>
                  {statuses.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={archived}
                  onChange={(event) => setArchived(event.target.checked)}
                />{' '}
                Archived
              </label>
            </div>
            {tasks.isPending && <p className="muted">Loading tasks…</p>}
            {tasks.isError && (
              <p role="alert" className="error">
                {tasks.error.message}
              </p>
            )}
            {tasks.data && (
              <Board
                tasks={tasks.data.filter(
                  (task) =>
                    (!priority || task.priority === priority) &&
                    (!status || task.status === status),
                )}
                prefix={project.task_prefix}
                list={view !== 'board'}
                canMove={!archived && project.status === 'active'}
                openTask={setSelected}
                move={(id, status, beforeId) =>
                  void run(async () => {
                    payload(
                      await client.POST('/api/v1/tasks/{task_id}/move', {
                        params: { path: { task_id: id } },
                        body: { status, before_id: beforeId },
                      }),
                    );
                  })
                }
              />
            )}
          </>
        )}
        {!workspace &&
          !creating &&
          workspaces.isSuccess &&
          view !== 'profile' && (
            <section className="panel empty">
              <h2>Create your first workspace</h2>
              <p>
                A workspace gives your team a shared place to organize website
                projects and feedback.
              </p>
              <Button
                variant="primary"
                onClick={() => setCreating('workspace')}
              >
                Create workspace
              </Button>
            </section>
          )}
        {workspace &&
          !project &&
          !creating &&
          projects.isSuccess &&
          isTaskView && (
            <section className="panel empty">
              <h2>No projects yet</h2>
              <p>
                {canManage
                  ? 'Add a website project to start tracking feedback.'
                  : 'Ask a workspace administrator for project access.'}
              </p>
              {canManage && (
                <Button
                  variant="primary"
                  onClick={() => setCreating('project')}
                >
                  Create project
                </Button>
              )}
            </section>
          )}
      </main>
      {selected && (
        <TaskPanel
          key={selected}
          id={selected}
          members={team.data ?? []}
          profile={profile}
          canManage={!!canManage}
          message={notice}
          close={() => setSelected('')}
          run={run}
        />
      )}
    </div>
  );
}

export type RunAction = (action: () => Promise<void>) => Promise<void>;
