import { useEffect, useState } from 'react';
import { deleteFeedback, listFeedback } from '../../src/feedback/messages';
import type { FeedbackRecord } from '../../src/feedback/model';

export function SavedFeedback() {
  const [records, setRecords] = useState<FeedbackRecord[] | null>(null);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let current = true;
    void listFeedback()
      .then((result) => {
        if (!current) return;
        if (result.ok) setRecords(result.value);
        else setError(result.error);
      })
      .catch(() => {
        if (current)
          setError(
            'Saved feedback is unavailable. Try opening this list again.',
          );
      });
    return () => {
      current = false;
    };
  }, []);

  async function remove(id: string) {
    setDeleting(true);
    setError('');
    try {
      const result = await deleteFeedback(id);
      if (result.ok)
        setRecords((items) => items?.filter((item) => item.id !== id) ?? []);
      else setError(result.error);
    } catch {
      setError('This entry could not be deleted. Try again.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section id="saved-feedback" aria-labelledby="saved-heading">
      <h2 id="saved-heading">Saved feedback</h2>
      {error && <p role="alert">{error}</p>}
      {!records && !error && <p role="status">Loading saved feedback…</p>}
      {records?.length === 0 && <p role="status">No feedback saved yet.</p>}
      {records && records.length > 0 && (
        <ul className="saved-list">
          {records.map((record) => (
            <li key={record.id}>
              <h3>{record.title}</h3>
              <p className="record-details">
                {record.category} · {record.priority} ·{' '}
                <time dateTime={record.createdAt}>
                  {new Date(record.createdAt).toLocaleString()}
                </time>
              </p>
              <p className="description">{record.description}</p>
              {record.context && (
                <details>
                  <summary>Technical context</summary>
                  <pre>{JSON.stringify(record.context, null, 2)}</pre>
                </details>
              )}
              <button
                type="button"
                className="delete"
                disabled={deleting}
                aria-label={`Delete ${record.title}`}
                onClick={() => void remove(record.id)}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
