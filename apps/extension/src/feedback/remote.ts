import { apiClient, apiError, type Schema } from '@markzen/api-client';
import { browser } from 'wxt/browser';
import {
  pendingSubmissions,
  removeSubmission,
  saveSubmission,
  type Submission,
} from './outbox';
import type { FeedbackRecord } from './model';
import type { RemoteTarget } from './messages';

declare const __MARKZEN_API_ORIGIN__: string;
declare const __MARKZEN_DASHBOARD_ORIGIN__: string;

type Authorization = { token: string; account: string; expires: number };
const storage = browser.storage.local;
const authKey = 'markzen:authorization';
const projectKey = 'markzen:selected-project';
let flushing: Promise<void> | null = null;

const projectPath = (project_id: string) => ({ path: { project_id } });

function encode(buffer: ArrayBuffer | Uint8Array) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

async function auth(): Promise<Authorization | null> {
  const value = (await storage.get(authKey))[authKey] as
    Authorization | undefined;
  return value && value.expires > Date.now() ? value : null;
}

function client(token?: string) {
  return apiClient(__MARKZEN_API_ORIGIN__, {
    credentials: 'omit',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
}

function requireData<T>(reply: { data?: T; error?: unknown }): T {
  if (reply.data === undefined) throw new Error(apiError(reply.error));
  return reply.data;
}

export async function linkAccount() {
  const redirect_uri = browser.identity.getRedirectURL('markzen');
  const verifier = encode(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = encode(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
  );
  const state = encode(crypto.getRandomValues(new Uint8Array(24)));
  const url = new URL('/', __MARKZEN_DASHBOARD_ORIGIN__);
  url.search = new URLSearchParams({
    action: 'extension',
    redirect_uri,
    challenge,
    state,
  }).toString();
  const redirect = await browser.identity.launchWebAuthFlow({
    url: url.href,
    interactive: true,
  });
  if (!redirect) throw new Error('Extension linking was cancelled.');
  const callback = new URL(redirect);
  if (
    callback.origin + callback.pathname !== redirect_uri ||
    callback.searchParams.get('state') !== state
  ) {
    throw new Error('The extension linking response was invalid.');
  }
  const result = requireData(
    await client().POST('/api/v1/extension/exchange', {
      body: {
        redirect_uri,
        verifier,
        code: callback.searchParams.get('code') ?? '',
      },
    }),
  );
  if (!result.account_id)
    throw new Error('The server did not identify the linked account.');
  await storage.set({
    [authKey]: {
      token: result.access_token,
      account: result.account_id,
      expires: Date.now() + result.expires_in * 1000,
    },
    [projectKey]: '',
  });
}

export async function unlinkAccount() {
  const account = await auth();
  if (account)
    requireData(await client(account.token).POST('/api/v1/extension/revoke'));
  await storage.remove([authKey, projectKey]);
}

export async function selectedProject(): Promise<string | null> {
  const value = (await storage.get(projectKey))[projectKey];
  return typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value)
    ? value
    : null;
}

export async function currentTarget(): Promise<RemoteTarget | null> {
  const projectId = await selectedProject();
  const cached = (await storage.get(authKey))[authKey] as
    Authorization | undefined;
  return projectId && cached ? { projectId, accountId: cached.account } : null;
}

export async function chooseProject(project: unknown) {
  if (typeof project !== 'string')
    throw new Error('Invalid project selection.');
  if (project) {
    const current = await auth();
    if (!current) throw new Error('Link your Markzen account first.');
    const projects = requireData(
      await client(current.token).GET('/api/v1/extension/projects'),
    );
    if (!projects.some((item) => item.id === project))
      throw new Error('This project is unavailable.');
  }
  await storage.set({ [projectKey]: project });
}

export async function remoteStatus() {
  const account = await auth();
  const selected = await selectedProject();
  const all = await pendingSubmissions();
  const queued = account
    ? all.filter((item) => item.account === account.account).length
    : all.length;
  if (!account)
    return {
      linked: false,
      projects: [] as Schema['Project'][],
      selected,
      queued,
      status: '',
    };
  const response = await client(account.token)
    .GET('/api/v1/extension/projects')
    .catch(() => null);
  return {
    linked: true,
    projects: response?.data ?? [],
    selected,
    queued,
    status: response?.data
      ? ''
      : 'Project list is offline. Your selected project and queued feedback are kept.',
  };
}

export async function remotePins(target: RemoteTarget, pageUrl: string) {
  const account = await auth();
  if (!account || account.account !== target.accountId) return [];
  const result = await client(account.token).GET(
    '/api/v1/projects/{project_id}/feedback/pins',
    {
      params: {
        ...projectPath(target.projectId),
        query: { page_url: pageUrl },
      },
    },
  );
  return result.data ?? [];
}

async function transmit(token: string, item: Submission) {
  const api = client(token);
  const { record, projectId, image } = item;
  const task = requireData(
    await api.POST('/api/v1/projects/{project_id}/feedback', {
      params: projectPath(projectId),
      body: {
        client_id: record.id,
        title: record.title,
        description: record.description,
        priority: record.priority,
        category: record.category,
        context: record.context,
      },
    }),
  );
  if (image && !item.uploadedId) {
    const reservation = requireData(
      await api.POST('/api/v1/attachments/upload-url', {
        params: { query: { task_id: task.id } },
        body: {
          file_name: 'feedback-screenshot.png',
          content_type: 'image/png',
          file_size: image.size,
        },
      }),
    );
    const upload = await fetch(reservation.url, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: image,
      credentials: 'omit',
    });
    if (!upload.ok) throw new Error('Screenshot upload did not complete.');
    item.uploadedId = reservation.attachment.id;
    await saveSubmission(item);
  }
  if (item.uploadedId)
    requireData(
      await api.POST('/api/v1/attachments/complete', {
        params: { query: { attachment_id: item.uploadedId } },
      }),
    );
  await removeSubmission(item.id);
}

export function flushOutbox() {
  if (flushing) return flushing;
  flushing = (async () => {
    const account = await auth();
    if (!account) return;
    for (const record of await pendingSubmissions()) {
      if (record.account !== account.account) continue;
      try {
        await transmit(account.token, record);
      } catch {
        /* Keep failed entries and retry with the same submission ID. */
      }
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

export async function queueFeedback(
  record: FeedbackRecord,
  target: RemoteTarget,
  screenshot: unknown,
) {
  const account = await auth();
  // If the token has expired, the last linked account still owns the offline entry.
  const cached =
    account ??
    ((await storage.get(authKey))[authKey] as Authorization | undefined);
  if (!cached || cached.account !== target.accountId)
    throw new Error('Reopen feedback with the original linked account.');
  let image: Blob | undefined;
  if (
    typeof screenshot === 'string' &&
    screenshot.startsWith('data:image/png;base64,') &&
    screenshot.length <= 11_185_000
  ) {
    image = await (await fetch(screenshot)).blob();
    if (image.size > 8 * 1024 * 1024)
      throw new Error('Screenshot exceeds the 8 MiB limit.');
  }
  await saveSubmission({
    id: record.id,
    account: cached.account,
    projectId: target.projectId,
    record,
    image,
  });
  await flushOutbox();
  return (await pendingSubmissions()).some((entry) => entry.id === record.id)
    ? 'queued'
    : 'sent';
}
