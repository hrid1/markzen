import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sendTabControl } from '../../src/feedback/messages';
import { SavedFeedback } from './SavedFeedback';
import { ProjectLink } from './ProjectLink';
import './popup.css';

function Popup() {
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState('');
  const [viewing, setViewing] = useState(false);

  useEffect(() => {
    void sendTabControl('status')
      .then((result) => {
        if (result.ok) setActive(result.value);
        else setStatus(result.error);
      })
      .catch(() => setStatus('Feedback status is unavailable. Try again.'))
      .finally(() => setBusy(false));
  }, []);

  async function toggleFeedback() {
    setBusy(true);
    setStatus('');
    try {
      const result = await sendTabControl(active ? 'stop' : 'start');
      if (!result.ok) {
        setStatus(result.error);
        return;
      }
      setActive(result.value);
      if (result.value) window.close();
      else setStatus('Feedback mode stopped.');
    } catch {
      setStatus('Feedback mode could not be changed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <header>
        <h1>Markzen</h1>
        <p>Mark. Resolve. Ship.</p>
      </header>
      <div className="actions">
        <button
          type="button"
          disabled={busy}
          onClick={() => void toggleFeedback()}
        >
          {active ? 'Stop Feedback' : 'Start Feedback'}
        </button>
        <button
          type="button"
          aria-expanded={viewing}
          aria-controls="saved-feedback"
          onClick={() => setViewing(!viewing)}
        >
          {viewing ? 'Hide Saved Feedback' : 'View Feedback'}
        </button>
      </div>
      <p className="status" role="status">
        {status}
      </p>
      {viewing && <SavedFeedback />}
      <ProjectLink />
    </main>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Popup />);
