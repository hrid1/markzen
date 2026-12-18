export type Point = { x: number; y: number };
type Size = { width: number; height: number };

export type FeedbackContext = {
  pageUrl: string;
  pageTitle: string;
  browser: string;
  operatingSystem: string;
  viewport: Size;
  screen: Size;
  devicePixelRatio: number;
  scroll: Point;
  viewportPoint: Point;
  documentPoint: Point;
  tag: string;
  selector: string;
  identifier: string | null;
  bounds: Point & Size;
  relativePoint: Point;
};

export function sanitizePageUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.origin + url.pathname
      : null;
  } catch {
    return null;
  }
}

export function positionInBounds(
  context: Pick<FeedbackContext, 'bounds' | 'relativePoint'>,
  rect: Point & Size,
): Point {
  const ratio = (distance: number, original: number) =>
    original > 0 ? Math.max(0, Math.min(1, distance / original)) : 0.5;
  return {
    x:
      rect.x +
      rect.width * ratio(context.relativePoint.x, context.bounds.width),
    y:
      rect.y +
      rect.height * ratio(context.relativePoint.y, context.bounds.height),
  };
}
