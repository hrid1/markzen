import { positionInBounds, type FeedbackContext } from './model.ts';

export function relocate(context: FeedbackContext, page: Document = document) {
  try {
    const identifier = /^(id|data-testid): ([a-zA-Z][\w-]{0,63})$/.exec(
      context.identifier ?? '',
    );
    const match = identifier
      ? page.querySelectorAll(`[${identifier[1]}="${identifier[2]}"]`)
      : context.selector
        ? page.querySelectorAll(context.selector)
        : null;
    const element = match?.length === 1 ? match[0] : null;
    if (!element || element.localName !== context.tag) return null;
    const bounds = element.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return null;
    return positionInBounds(context, bounds);
  } catch {
    return null;
  }
}

export function watchPage(
  update: (changedUrl: boolean) => void,
  signal: AbortSignal,
) {
  let previousUrl = location.href;
  let frame = 0;
  const refresh = () => {
    if (frame || signal.aborted) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      const changed = previousUrl !== location.href;
      previousUrl = location.href;
      update(changed);
    });
  };
  window.addEventListener('scroll', refresh, {
    signal,
    passive: true,
    capture: true,
  });
  window.addEventListener('resize', refresh, { signal });
  window.addEventListener('popstate', refresh, { signal });
  window.addEventListener('hashchange', refresh, { signal });
  const tick = window.setInterval(refresh, 350);
  signal.addEventListener(
    'abort',
    () => {
      window.clearInterval(tick);
      window.cancelAnimationFrame(frame);
    },
    { once: true },
  );
  refresh();
}
