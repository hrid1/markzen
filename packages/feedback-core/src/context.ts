import { sanitizePageUrl, type FeedbackContext, type Point } from './model.ts';

function stableIdentifier(
  element: Element,
): { selector: string; label: string } | null {
  for (const attribute of ['id', 'data-testid']) {
    const value = element.getAttribute(attribute);
    if (!value || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(value)) continue;
    const selector = `[${attribute}="${value}"]`;
    if (document.querySelectorAll(selector).length === 1)
      return { selector, label: `${attribute}: ${value}` };
  }
  return null;
}

function selectorFor(element: Element): string {
  const segments: string[] = [];
  let node: Element | null = element;
  while (node) {
    const stable = stableIdentifier(node);
    if (stable) {
      segments.unshift(stable.selector);
      break;
    }
    const tag = CSS.escape(node.localName);
    let index = 1;
    for (
      let sibling = node.previousElementSibling;
      sibling;
      sibling = sibling.previousElementSibling
    ) {
      if (
        sibling.localName === node.localName &&
        sibling.namespaceURI === node.namespaceURI
      )
        index++;
    }
    segments.unshift(node.parentElement ? `${tag}:nth-of-type(${index})` : tag);
    node = node.parentElement;
  }
  const selector = segments.join(' > ');
  return selector.length <= 2048 ? selector : '';
}

function browserDetails(): Pick<
  FeedbackContext,
  'browser' | 'operatingSystem'
> {
  const agent = navigator.userAgent;
  const version = /\b(Edg|OPR|Chrome|Chromium)\/([\d.]+)/.exec(agent);
  const names: Record<string, string> = {
    Edg: 'Edge',
    OPR: 'Opera',
    Chrome: 'Chrome',
    Chromium: 'Chromium',
  };
  // Edge and Opera also report a Chrome version earlier in their UA string.
  const brand = /\b(Edg|OPR)\/([\d.]+)/.exec(agent) ?? version;
  const operatingSystem =
    /Windows NT|Android|CrOS|Mac OS X|Linux/.exec(agent)?.[0] ?? 'Unknown';
  return {
    browser:
      brand?.[1] && brand[2]
        ? `${names[brand[1]]} ${brand[2]}`.slice(0, 80)
        : 'Unknown',
    operatingSystem,
  };
}

export function captureContext(
  element: Element,
  viewportPoint: Point,
): FeedbackContext | null {
  const pageUrl = sanitizePageUrl(location.href);
  if (!pageUrl || pageUrl.length > 2048) return null;
  const rect = element.getBoundingClientRect();
  const scroll = { x: window.scrollX, y: window.scrollY };

  return {
    pageUrl,
    pageTitle: document.title.slice(0, 512),
    ...browserDetails(),
    viewport: { width: window.innerWidth, height: window.innerHeight },
    screen: { width: window.screen.width, height: window.screen.height },
    devicePixelRatio: window.devicePixelRatio,
    scroll,
    viewportPoint,
    documentPoint: {
      x: viewportPoint.x + scroll.x,
      y: viewportPoint.y + scroll.y,
    },
    tag: element.localName.slice(0, 64),
    selector: selectorFor(element),
    identifier: stableIdentifier(element)?.label ?? null,
    bounds: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    relativePoint: { x: viewportPoint.x - rect.x, y: viewportPoint.y - rect.y },
  };
}
