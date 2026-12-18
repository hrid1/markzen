import type { FeedbackRecord } from './model';

export type Submission = {
  id: string;
  account: string;
  projectId: string;
  record: FeedbackRecord;
  image?: Blob;
  uploadedId?: string;
};

const storeName = 'feedback';

function openOutbox() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('markzen-outbox', 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(storeName, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transact<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openOutbox();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = action(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const saveSubmission = (entry: Submission) =>
  transact('readwrite', (store) => store.put(entry));
export const pendingSubmissions = () =>
  transact<Submission[]>('readonly', (store) => store.getAll());
export const removeSubmission = (id: string) =>
  transact('readwrite', (store) => store.delete(id));
