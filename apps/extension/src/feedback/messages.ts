import { browser } from 'wxt/browser';
import type { Schema } from '@markzen/api-client';
import type { FeedbackRecord } from './model';

export type TabCommand = 'status' | 'start' | 'stop';
export type RemoteTarget = { projectId: string; accountId: string };
export type SaveMode = 'local' | 'queued' | 'sent';
export type RemoteStatus = {
  linked: boolean;
  projects: Schema['Project'][];
  selected: string | null;
  queued: number;
  status: string;
};

export type FeedbackReply<T> =
  { ok: true; value: T } | { ok: false; error: string };

export function success<T>(value: T): FeedbackReply<T> {
  return { ok: true, value };
}

export function failure(error: string): FeedbackReply<never> {
  return { ok: false, error };
}

export function isTabCommand(value: unknown): value is TabCommand {
  return value === 'status' || value === 'start' || value === 'stop';
}

export function sendTabControl(
  command: TabCommand,
): Promise<FeedbackReply<boolean>> {
  return browser.runtime.sendMessage({ type: 'markzen:tab', command });
}

export function saveFeedback(
  record: FeedbackRecord,
  target: RemoteTarget | null,
  screenshot?: string,
): Promise<FeedbackReply<SaveMode>> {
  return browser.runtime.sendMessage({
    type: 'markzen:save',
    record,
    target,
    screenshot,
  });
}

export function sendCapture(): Promise<FeedbackReply<string>> {
  return browser.runtime.sendMessage({ type: 'markzen:capture' });
}

export function requestPins(
  target: RemoteTarget,
  pageUrl: string,
): Promise<FeedbackReply<Schema['Pin'][]>> {
  return browser.runtime.sendMessage({ type: 'markzen:pins', target, pageUrl });
}

export function workspaceAction(
  command: 'status' | 'link' | 'unlink' | 'select' | 'retry',
  project?: string,
): Promise<FeedbackReply<RemoteStatus>> {
  return browser.runtime.sendMessage({
    type: 'markzen:workspace',
    command,
    project,
  });
}

export function listFeedback(): Promise<FeedbackReply<FeedbackRecord[]>> {
  return browser.runtime.sendMessage({ type: 'markzen:list' });
}

export function deleteFeedback(id: string): Promise<FeedbackReply<null>> {
  return browser.runtime.sendMessage({ type: 'markzen:delete', id });
}
