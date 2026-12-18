import { apiClient, apiError } from '@markzen/api-client';

let refresh: Promise<Response> | undefined;

export const client = apiClient('', {
  credentials: 'same-origin',
  fetch: async (request) => {
    const retry = request.clone();
    const response = await fetch(request);
    const path = new URL(request.url).pathname;
    if (
      response.status !== 401 ||
      (path.includes('/auth/') && !path.endsWith('/auth/me'))
    )
      return response;
    refresh ??= fetch('/api/v1/auth/refresh', { method: 'POST' }).finally(
      () => {
        refresh = undefined;
      },
    );
    if (!(await refresh).ok) return response;
    return fetch(retry);
  },
} as Parameters<typeof apiClient>[1] & {
  fetch: (request: Request) => Promise<Response>;
});

export function payload<T>(result: {
  data?: T;
  error?: unknown;
  response: Response;
}): T {
  if (result.data === undefined || !result.response.ok)
    throw new Error(apiError(result.error));
  return result.data;
}

export const path = (id: string) => ({ params: { path: { task_id: id } } });

export const statuses = [
  'Backlog',
  'To Do',
  'In Progress',
  'In Review',
  'Done',
] as const;
export const priorities = ['Low', 'Medium', 'High', 'Urgent'] as const;
export const categories = [
  'Bug',
  'UI issue',
  'UX issue',
  'Content change',
  'Feature request',
  'General feedback',
] as const;
