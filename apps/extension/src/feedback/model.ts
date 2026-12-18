import {
  sanitizePageUrl,
  type FeedbackContext,
  type Point,
} from '@markzen/feedback-core';

export { sanitizePageUrl, type FeedbackContext, type Point };

export const priorities = ['Low', 'Medium', 'High', 'Urgent'] as const;
export const categories = [
  'Bug',
  'UI issue',
  'UX issue',
  'Content change',
  'Feature request',
  'General feedback',
] as const;

export const maxTitleLength = 120;
export const maxDescriptionLength = 2000;

type Size = { width: number; height: number };

export type FeedbackRecord = {
  id: string;
  createdAt: string;
  title: string;
  description: string;
  priority: (typeof priorities)[number];
  category: (typeof categories)[number];
  context: FeedbackContext | null;
};

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isFeedbackId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
}

export function newFeedbackId(): string {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) =>
    part.toString(16).padStart(8, '0'),
  ).join('');
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parsePoint(value: unknown): Point | null {
  if (!isObject(value) || !isFiniteNumber(value.x) || !isFiniteNumber(value.y))
    return null;
  return { x: value.x, y: value.y };
}

function parseSize(value: unknown): Size | null {
  if (
    !isObject(value) ||
    !isFiniteNumber(value.width) ||
    !isFiniteNumber(value.height)
  )
    return null;
  if (value.width < 0 || value.height < 0) return null;
  return { width: value.width, height: value.height };
}

function parseContext(value: unknown): FeedbackContext | null {
  if (!isObject(value)) return null;
  const {
    pageUrl,
    pageTitle,
    browser,
    operatingSystem,
    devicePixelRatio,
    tag,
    selector,
    identifier,
  } = value;
  const safeUrl =
    typeof pageUrl === 'string' && pageUrl.length <= 4096
      ? sanitizePageUrl(pageUrl)
      : null;
  if (
    !safeUrl ||
    typeof pageTitle !== 'string' ||
    pageTitle.length > 512 ||
    typeof browser !== 'string' ||
    browser.length > 80 ||
    typeof operatingSystem !== 'string' ||
    operatingSystem.length > 80 ||
    !isFiniteNumber(devicePixelRatio) ||
    devicePixelRatio <= 0 ||
    typeof tag !== 'string' ||
    !/^[a-zA-Z][\w.-]{0,63}$/.test(tag) ||
    typeof selector !== 'string' ||
    selector.length > 2048 ||
    (identifier !== null &&
      (typeof identifier !== 'string' || identifier.length > 80))
  )
    return null;

  const viewport = parseSize(value.viewport);
  const screen = parseSize(value.screen);
  const scroll = parsePoint(value.scroll);
  const viewportPoint = parsePoint(value.viewportPoint);
  const documentPoint = parsePoint(value.documentPoint);
  const boundsPoint = parsePoint(value.bounds);
  const boundsSize = parseSize(value.bounds);
  const relativePoint = parsePoint(value.relativePoint);
  if (
    !viewport ||
    !screen ||
    !scroll ||
    !viewportPoint ||
    !documentPoint ||
    !boundsPoint ||
    !boundsSize ||
    !relativePoint
  ) {
    return null;
  }

  return {
    pageUrl: safeUrl,
    pageTitle,
    browser,
    operatingSystem,
    viewport,
    screen,
    devicePixelRatio,
    scroll,
    viewportPoint,
    documentPoint,
    tag,
    selector,
    identifier,
    bounds: { ...boundsPoint, ...boundsSize },
    relativePoint,
  };
}

export function parseFeedback(value: unknown): FeedbackRecord | null {
  if (!isObject(value)) return null;
  const { id, createdAt, title, description } = value;
  if (
    !isFeedbackId(id) ||
    typeof createdAt !== 'string' ||
    typeof title !== 'string' ||
    title.length > maxTitleLength ||
    typeof description !== 'string' ||
    description.length > maxDescriptionLength ||
    !description.trim()
  )
    return null;

  const date = new Date(createdAt);
  if (!isFiniteNumber(date.valueOf()) || date.toISOString() !== createdAt)
    return null;
  const priority = priorities.find((option) => option === value.priority);
  const category = categories.find((option) => option === value.category);
  const context = value.context === null ? null : parseContext(value.context);
  if (!priority || !category || (value.context !== null && !context))
    return null;

  return {
    id,
    createdAt,
    title: title.trim() || `${category} feedback`,
    description: description.trim(),
    priority,
    category,
    context,
  };
}
