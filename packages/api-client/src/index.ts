import createClient from 'openapi-fetch';
import type { components, paths } from './schema';

export type Schema = components['schemas'];
export type { paths };

export function apiClient(origin: string, options: RequestInit = {}) {
  return createClient<paths>({
    baseUrl: origin.replace(/\/$/, ''),
    ...options,
  });
}

export function apiError(
  error: unknown,
  fallback = 'The request could not be completed.',
) {
  if (error && typeof error === 'object' && 'detail' in error) {
    if (typeof error.detail === 'string') return error.detail;
    if (Array.isArray(error.detail)) {
      const message = error.detail[0]?.msg;
      if (typeof message === 'string') return message;
    }
  }
  return fallback;
}
