import { useEffect, useState } from 'react';
import {
  workspaceAction,
  type RemoteStatus,
} from '../../src/feedback/messages';

export function ProjectLink() {
  const [state, setState] = useState<RemoteStatus>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function update(
    action: Parameters<typeof workspaceAction>[0],
    project?: string,
  ) {
    setBusy(true);
    setMessage('');
    try {
      const result = await workspaceAction(action, project);
      if (result.ok) {
        setState(result.value);
        setMessage(result.value.status);
      } else setMessage(result.error);
    } catch {
      setMessage('Project settings are unavailable. Try again.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void update('status');
  }, []);
  return (
    <section className="project-link" aria-label="Project connection">
      {state?.linked ? (
        <>
          <label>
            Submit feedback to
            <select
              disabled={busy}
              value={state.selected ?? ''}
              onChange={(event) => void update('select', event.target.value)}
            >
              <option value="">This device only</option>
              {state.selected &&
                !state.projects.some(
                  (project) => project.id === state.selected,
                ) && (
                  <option value={state.selected}>
                    Previously selected project
                  </option>
                )}
              {state.projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void update('unlink')}
          >
            Unlink account
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => void update('link')}
        >
          Link Markzen account
        </button>
      )}
      {state?.queued ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void update('retry')}
        >
          Retry queued feedback ({state.queued})
        </button>
      ) : null}
      {message && (
        <p className="status" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
