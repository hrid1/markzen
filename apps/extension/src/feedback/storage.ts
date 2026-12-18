import { isFeedbackId, parseFeedback, type FeedbackRecord } from './model.ts';

const prefix = 'markzen:feedback:';

type LocalStorage = {
  get(keys: null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
};

export function createFeedbackStore(storage: LocalStorage) {
  return {
    async save(value: unknown): Promise<boolean> {
      const record = parseFeedback(value);
      if (!record) return false;
      await storage.set({ [prefix + record.id]: record });
      return true;
    },
    async list(): Promise<FeedbackRecord[]> {
      const data = await storage.get(null);
      const records: FeedbackRecord[] = [];
      for (const [key, value] of Object.entries(data)) {
        if (!key.startsWith(prefix)) continue;
        const record = parseFeedback(value);
        if (record && key === prefix + record.id) records.push(record);
      }
      return records.sort(
        (a, b) =>
          b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
      );
    },
    async remove(id: unknown): Promise<boolean> {
      if (!isFeedbackId(id)) return false;
      await storage.remove(prefix + id);
      return true;
    },
  };
}
