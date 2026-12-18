import {
  captureContext,
  relocate,
  sanitizePageUrl,
  watchPage,
} from '@markzen/feedback-core';
import type { Schema } from '@markzen/api-client';
import {
  failure,
  requestPins,
  saveFeedback,
  sendCapture,
  type RemoteTarget,
} from './messages';
import {
  categories,
  maxDescriptionLength,
  maxTitleLength,
  newFeedbackId,
  priorities,
  type FeedbackRecord,
  type Point,
} from './model';
import css from './overlay.css?inline';

type Draft = { record: FeedbackRecord; pin: HTMLElement };

export function startFeedbackSession(
  remote: RemoteTarget | null,
  onExit: () => void,
) {
  const previousFocus = document.activeElement;
  const listeners = new AbortController();
  const { signal } = listeners;
  const host = document.createElement('div');
  host.setAttribute('data-markzen-overlay', '');
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = new CSSStyleSheet();
  style.replaceSync(css);
  shadow.adoptedStyleSheets = [style];
  const template = document.createElement('template');
  template.innerHTML = `
    <div class="highlight" hidden aria-hidden="true"></div>
    <div class="remote-pins" aria-hidden="true"></div>
    <section class="panel" aria-label="Markzen feedback">
      <header><strong>Markzen</strong><button type="button" class="exit">Stop Feedback</button></header>
      <p class="instructions">Select a page element or focus it with Tab and press Enter. Esc exits.</p>
      <form hidden>
        <label>Title (optional)<input name="title" maxlength="${maxTitleLength}" /></label>
        <label>Description<textarea name="description" required maxlength="${maxDescriptionLength}" rows="3"></textarea></label>
        <label class="field-half">Priority<select name="priority"></select></label>
        <label class="field-half">Category<select name="category"></select></label>
        <label class="include-context"><input name="include-context" type="checkbox" /> Include technical context</label>
        <details><summary>Preview technical context</summary><pre></pre></details>
        <div class="screenshot" hidden>
          <button type="button" class="capture">Capture screenshot</button>
          <button type="button" class="omit-screenshot" hidden>Remove screenshot</button>
          <img class="screenshot-preview" alt="Screenshot preview" hidden />
        </div>
        <div class="actions"><button type="button" class="cancel">Cancel</button><button type="submit">Submit</button></div>
      </form>
      <ul class="detached" aria-label="Detached feedback pins" hidden></ul>
      <p class="status" role="status"></p>
    </section>`;
  shadow.append(template.content);
  document.documentElement.append(host);

  function find<T extends HTMLElement>(selector: string) {
    const element = shadow.querySelector<T>(selector);
    if (!element) throw new Error(`Missing feedback control: ${selector}`);
    return element;
  }

  const highlight = find('.highlight');
  const instructions = find('.instructions');
  const form = find<HTMLFormElement>('form');
  const title = find<HTMLInputElement>('[name=title]');
  const description = find<HTMLTextAreaElement>('[name=description]');
  const priority = find<HTMLSelectElement>('[name=priority]');
  const category = find<HTMLSelectElement>('[name=category]');
  const includeContext = find<HTMLInputElement>('[name=include-context]');
  const preview = find<HTMLDetailsElement>('details');
  const previewText = find('pre');
  const message = find('.status');
  const cancel = find<HTMLButtonElement>('.cancel');
  const submit = find<HTMLButtonElement>('[type=submit]');
  const capture = find<HTMLButtonElement>('.capture');
  const omit = find<HTMLButtonElement>('.omit-screenshot');
  const image = find<HTMLImageElement>('.screenshot-preview');
  const pinLayer = find('.remote-pins');
  const detached = find('.detached');
  find('.screenshot').hidden = remote === null;
  for (const option of priorities)
    priority.add(new Option(option, option, option === 'Medium'));
  for (const option of categories)
    category.add(new Option(option, option, option === 'General feedback'));

  let draft: Draft | null = null;
  let nextPin = 1;
  let pending = false;
  let capturing = false;
  let screenshot: string | undefined;
  let remotePins: Schema['Pin'][] = [];
  let pinRequest = 0;
  let lastPositions = '';
  const sessionPins = new Set<HTMLElement>();
  let focusBeforeDraft: Element | null = null;

  function focusPageElement(element: Element | null) {
    if (element instanceof HTMLElement && element.isConnected) {
      element.focus({ preventScroll: true });
    }
  }

  function stop(restoreFocus = true) {
    if (signal.aborted) return;
    listeners.abort();
    host.remove();
    if (restoreFocus) focusPageElement(previousFocus);
    onExit();
  }

  function pageTarget(event: Event): Element | null {
    const target = event.target;
    if (
      !(target instanceof Element) ||
      target === host ||
      target.closest('iframe, frame')
    )
      return null;
    return target;
  }

  function drawHighlight(target: Element | null) {
    if (!target || draft) {
      highlight.hidden = true;
      return;
    }
    const rect = target.getBoundingClientRect();
    Object.assign(highlight.style, {
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    highlight.hidden = false;
  }

  function setPreview() {
    const context = draft?.record.context;
    preview.hidden = !context || !includeContext.checked;
    previewText.textContent =
      context && includeContext.checked
        ? JSON.stringify(
            { timestamp: draft?.record.createdAt, ...context },
            null,
            2,
          )
        : '';
  }

  function showScreenshot(data?: string) {
    screenshot = data;
    image.hidden = omit.hidden = !data;
    if (data) image.src = data;
    else image.removeAttribute('src');
  }

  function paintPins() {
    const positions = remotePins.map((pin) => ({
      pin,
      point: relocate(pin.context),
    }));
    const signature = JSON.stringify(
      positions.map(({ pin, point }) => [pin.task_id, point]),
    );
    if (lastPositions === signature) return;
    lastPositions = signature;
    detached.replaceChildren();
    pinLayer.replaceChildren();
    for (const { pin, point } of positions) {
      if (!point) {
        const item = document.createElement('li');
        item.textContent = `Detached #${pin.task_number}: ${pin.title}`;
        detached.append(item);
      } else if (
        point.x >= 0 &&
        point.y >= 0 &&
        point.x <= innerWidth &&
        point.y <= innerHeight
      ) {
        const number = document.createElement('span');
        number.className = 'pin remote-pin';
        number.textContent = String(pin.task_number);
        number.style.left = `${point.x}px`;
        number.style.top = `${point.y}px`;
        pinLayer.append(number);
      }
    }
    detached.hidden = !detached.childElementCount;
  }

  async function loadPins() {
    const pageUrl = sanitizePageUrl(location.href);
    if (!remote || !pageUrl) return;
    const request = ++pinRequest;
    const result = await requestPins(remote, pageUrl).catch(() => null);
    if (signal.aborted || request !== pinRequest || !result?.ok) return;
    remotePins = result.value;
    paintPins();
  }

  function select(target: Element, point: Point) {
    focusBeforeDraft = document.activeElement;
    const pin = document.createElement('span');
    pin.className = 'pin';
    pin.setAttribute('aria-hidden', 'true');
    pin.textContent = String(nextPin);
    const { scrollWidth, scrollHeight } = document.documentElement;
    pin.style.left = `${Math.max(8, Math.min(point.x + window.scrollX, scrollWidth - 19))}px`;
    pin.style.top = `${Math.max(23, Math.min(point.y + window.scrollY, scrollHeight - 4))}px`;
    shadow.append(pin);

    const record: FeedbackRecord = {
      id: newFeedbackId(),
      createdAt: new Date().toISOString(),
      title: '',
      description: '',
      priority: 'Medium',
      category: 'General feedback',
      context: captureContext(target, point),
    };
    draft = { pin, record };
    showScreenshot();
    form.reset();
    preview.open = false;
    includeContext.checked = record.context !== null;
    includeContext.disabled = record.context === null;
    setPreview();
    highlight.hidden = true;
    instructions.hidden = true;
    message.textContent = '';
    form.hidden = false;
    description.focus({ preventScroll: true });
  }

  function closeDraft(keepPin: boolean) {
    if (draft && keepPin) sessionPins.add(draft.pin);
    else draft?.pin.remove();
    draft = null;
    showScreenshot();
    form.hidden = true;
    instructions.hidden = false;
    previewText.textContent = '';
    focusPageElement(focusBeforeDraft);
    focusBeforeDraft = null;
  }

  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.isTrusted) drawHighlight(pageTarget(event));
    },
    { signal, passive: true },
  );

  window.addEventListener(
    'focusin',
    (event) => {
      if (event.isTrusted) drawHighlight(pageTarget(event));
    },
    { signal },
  );

  window.addEventListener(
    'click',
    (event) => {
      if (draft || event.button !== 0 || !event.isTrusted) return;
      const target = pageTarget(event);
      if (!target) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      select(target, { x: event.clientX, y: event.clientY });
    },
    { signal, capture: true },
  );

  window.addEventListener(
    'keydown',
    (event) => {
      if (!event.isTrusted) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        stop();
      } else if (
        !draft &&
        event.key === 'Enter' &&
        !event.repeat &&
        !event.isComposing &&
        !event.altKey &&
        !event.metaKey &&
        !event.shiftKey &&
        !event.ctrlKey
      ) {
        const target = pageTarget(event);
        if (
          !target ||
          target === document.body ||
          target.closest('input, textarea, select, [contenteditable]')
        )
          return;
        const rect = target.getBoundingClientRect();
        event.preventDefault();
        event.stopImmediatePropagation();
        select(target, {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        });
      }
    },
    { signal, capture: true },
  );

  find('.exit').addEventListener('click', () => stop(), { signal });
  cancel.addEventListener('click', () => closeDraft(false), { signal });
  includeContext.addEventListener('change', setPreview, { signal });
  omit.addEventListener('click', () => showScreenshot(), { signal });
  capture.addEventListener(
    'click',
    () => {
      if (!draft || capturing || pending || !remote) return;
      capturing = true;
      submit.disabled = capture.disabled = true;
      const current = draft;
      host.style.visibility = 'hidden';
      // Allow the compositor to paint the page without Markzen UI before asking Chrome for the frame.
      const settle = new Promise<void>((resolve) =>
        window.setTimeout(resolve, 100),
      );
      void settle
        .then(() =>
          signal.aborted ? failure('Capture cancelled.') : sendCapture(),
        )
        .catch(() =>
          failure(
            'Could not capture this tab. You can submit without a screenshot.',
          ),
        )
        .then((result) => {
          if (signal.aborted || current !== draft) return;
          if (result.ok) showScreenshot(result.value);
          else message.textContent = result.error;
        })
        .finally(() => {
          host.style.removeProperty('visibility');
          capturing = false;
          submit.disabled = capture.disabled = false;
        });
    },
    { signal },
  );

  watchPage((changed) => {
    if (changed) {
      if (draft) closeDraft(false);
      for (const pin of sessionPins) pin.remove();
      sessionPins.clear();
      nextPin = 1;
      remotePins = [];
      void loadPins();
    }
    if (remote) paintPins();
  }, signal);
  void loadPins();

  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      if (!draft || pending || capturing || !event.isTrusted) return;
      if (!description.value.trim()) {
        message.textContent = 'Enter a description before submitting.';
        description.focus();
        return;
      }

      const record: FeedbackRecord = {
        ...draft.record,
        title: title.value,
        description: description.value,
        priority: priorities[priority.selectedIndex] ?? draft.record.priority,
        category: categories[category.selectedIndex] ?? draft.record.category,
        context: includeContext.checked ? draft.record.context : null,
      };

      pending = true;
      submit.disabled = true;
      cancel.disabled = true;
      message.textContent = 'Saving feedback…';

      void saveFeedback(record, remote, screenshot)
        .catch(() => failure('Could not save feedback. Try again.'))
        .then((result) => {
          if (signal.aborted) return;
          if (result.ok) {
            nextPin++;
            const posted = result.value === 'sent';
            closeDraft(!posted || !record.context);
            if (posted) void loadPins();
            message.textContent = posted
              ? 'Feedback sent to your project.'
              : result.value === 'queued'
                ? 'Feedback queued. Markzen will retry automatically.'
                : 'Feedback saved on this device.';
          } else {
            message.textContent = result.error;
          }
        })
        .finally(() => {
          pending = false;
          submit.disabled = false;
          cancel.disabled = false;
        });
    },
    { signal },
  );

  return { stop };
}
