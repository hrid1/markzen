import { apiClient, apiError, type Schema } from '@markzen/api-client';
import {
  captureContext,
  relocate,
  sanitizePageUrl,
  watchPage,
  type FeedbackContext,
} from '@markzen/feedback-core';
import css from './widget.css?inline';

const source = document.currentScript as HTMLScriptElement | null;
const project = source?.dataset.projectKey;
const apiOrigin = source?.dataset.apiOrigin;

if (project && apiOrigin && !document.querySelector('markzen-widget')) {
  const url = new URL(apiOrigin, location.href);
  if (['http:', 'https:'].includes(url.protocol)) mount(project, url.origin);
}

function mount(project: string, base: string) {
  const element = document.createElement('markzen-widget');
  const shadow = element.attachShadow({ mode: 'closed' });
  const style = new CSSStyleSheet();
  style.replaceSync(css);
  shadow.adoptedStyleSheets = [style];
  const markup = document.createElement('template');
  markup.innerHTML = `
    <div class="highlight" hidden></div>
    <div class="pins"></div>
    <button type="button" class="launcher">Send feedback</button>
    <section class="panel" hidden aria-label="Markzen feedback">
      <header><strong>Markzen feedback</strong><button type="button" class="close">Close</button></header>
      <form class="guest">
        <label>Name<input name="name" required maxlength="120"></label>
        <label>Invitation code<input name="invite" required maxlength="180"></label>
        <button>Continue</button>
      </form>
      <button type="button" class="select" hidden>Select page element</button>
      <form class="feedback" hidden>
        <label>Title (optional)<input name="title" maxlength="120"></label>
        <label>Description<textarea name="description" rows="3" required maxlength="4000"></textarea></label>
        <label class="check"><input name="context" type="checkbox" checked> Include technical context</label>
        <button>Send feedback</button>
        <button type="button" class="cancel">Cancel</button>
      </form>
      <section class="thread" hidden>
        <h3>Feedback comments</h3><ul></ul>
        <form class="comment"><label>Comment<textarea name="content" required maxlength="4000"></textarea></label><button>Post comment</button></form>
      </section>
      <p class="status" role="status"></p>
    </section>`;
  shadow.append(markup.content);
  document.body.append(element);

  function find<T extends HTMLElement = HTMLElement>(selector: string) {
    const node = shadow.querySelector<T>(selector);
    if (!node) throw new Error('Missing widget control');
    return node;
  }

  let token = '';
  let selecting = false;
  let context: FeedbackContext | null = null;
  let feedbackId = '';
  let threadId = '';
  let pins: Schema['Pin'][] = [];
  const client = () =>
    apiClient(base, {
      credentials: 'omit',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  const params = { query: { project } };
  const panel = find('.panel');
  const status = find('.status');
  const launcher = find<HTMLButtonElement>('.launcher');
  const guest = find<HTMLFormElement>('.guest');
  const start = find<HTMLButtonElement>('.select');
  const form = find<HTMLFormElement>('.feedback');
  const comment = find<HTMLFormElement>('.comment');
  const highlight = find('.highlight');
  const thread = find('.thread');
  const pinLayer = find('.pins');
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const fragment = /^#markzen-invite=([A-Za-z0-9_-]{16,180})$/.exec(
    location.hash,
  );
  if (fragment?.[1]) {
    find<HTMLInputElement>('[name=invite]').value = fragment[1];
    history.replaceState(
      history.state,
      '',
      location.pathname + location.search,
    );
  }

  function say(message: string) {
    status.textContent = message;
  }

  function errorLabel(error: unknown, response: Response) {
    if (response.status === 401) {
      token = '';
      pins = [];
      paintPins();
      thread.hidden = true;
      form.hidden = true;
      start.hidden = true;
      guest.hidden = false;
    }
    return apiError(error);
  }

  function submit(
    elementForm: HTMLFormElement,
    action: (data: FormData) => Promise<void>,
  ) {
    elementForm.addEventListener(
      'submit',
      (event) => {
        event.preventDefault();
        if (!event.isTrusted) return;
        const button = elementForm.querySelector<HTMLButtonElement>(
          'button:not([type=button])',
        );
        if (!button || button.disabled) return;
        button.disabled = true;
        say('');
        void action(new FormData(elementForm))
          .catch((error: unknown) => {
            say(
              error instanceof Error
                ? error.message
                : 'The request failed. Try again.',
            );
          })
          .finally(() => {
            button.disabled = false;
          });
      },
      { signal },
    );
  }

  async function refreshPins() {
    const page_url = sanitizePageUrl(location.href);
    if (!token || !page_url) return;
    const result = await client().GET('/api/v1/widget/pins', {
      params: { query: { project, page_url } },
    });
    if (result.data && page_url === sanitizePageUrl(location.href)) {
      pins = result.data;
      paintPins();
    }
  }

  function paintPins() {
    const signature = JSON.stringify(
      pins.map((pin) => [pin.task_id, relocate(pin.context)]),
    );
    if (signature === pinLayer.dataset.position) return;
    pinLayer.dataset.position = signature;
    pinLayer.replaceChildren();
    for (const pin of pins) {
      const position = relocate(pin.context);
      const marker = document.createElement('button');
      marker.type = 'button';
      marker.className = position ? 'pin' : 'pin detached';
      marker.textContent = String(pin.task_number);
      marker.setAttribute(
        'aria-label',
        `${pin.title}${position ? '' : ' (detached pin)'}`,
      );
      if (position) {
        if (
          position.x < 0 ||
          position.y < 0 ||
          position.x > innerWidth ||
          position.y > innerHeight
        )
          continue;
        marker.style.left = `${position.x}px`;
        marker.style.top = `${position.y}px`;
      }
      marker.onclick = () => {
        panel.hidden = false;
        void openThread(pin.task_id);
      };
      pinLayer.append(marker);
    }
  }

  async function openThread(taskId: string) {
    threadId = taskId;
    const result = await client().GET(
      '/api/v1/widget/tasks/{task_id}/comments',
      {
        params: { path: { task_id: taskId }, query: { project } },
      },
    );
    if (threadId !== taskId) return;
    if (!result.data) {
      say(errorLabel(result.error, result.response));
      return;
    }
    const list = find('ul');
    list.replaceChildren();
    for (const entry of result.data) {
      const item = document.createElement('li');
      item.textContent = entry.content;
      list.append(item);
    }
    thread.hidden = false;
  }

  function selection(target: Element, x: number, y: number) {
    selecting = false;
    highlight.hidden = true;
    context = captureContext(target, { x, y });
    feedbackId = Array.from(
      crypto.getRandomValues(new Uint8Array(16)),
      (value) => value.toString(16).padStart(2, '0'),
    ).join('');
    form.reset();
    form.hidden = false;
    say('');
    find<HTMLTextAreaElement>('.feedback textarea').focus();
  }

  launcher.onclick = () => {
    panel.hidden = !panel.hidden;
  };
  find<HTMLButtonElement>('.close').onclick = () => {
    panel.hidden = true;
    highlight.hidden = true;
    selecting = false;
    form.hidden = true;
    launcher.focus();
  };
  find<HTMLButtonElement>('.cancel').onclick = () => {
    form.hidden = true;
    start.hidden = false;
    start.focus();
    say('');
  };
  start.onclick = () => {
    selecting = true;
    start.hidden = true;
    thread.hidden = true;
    say('Select a page element. Press Escape to cancel.');
  };

  window.addEventListener(
    'pointermove',
    (event) => {
      if (!selecting) return;
      if (
        !(event.target instanceof Element) ||
        event.target === element ||
        event.target instanceof HTMLIFrameElement
      ) {
        highlight.hidden = true;
        return;
      }
      const rect = event.target.getBoundingClientRect();
      Object.assign(highlight.style, {
        left: `${rect.x}px`,
        top: `${rect.y}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      });
      highlight.hidden = false;
    },
    { signal, passive: true },
  );
  window.addEventListener(
    'click',
    (event) => {
      if (
        !event.isTrusted ||
        !selecting ||
        event.button !== 0 ||
        !(event.target instanceof Element) ||
        event.target === element ||
        event.target instanceof HTMLIFrameElement
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      selection(event.target, event.clientX, event.clientY);
    },
    { signal, capture: true },
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (!event.isTrusted || (!selecting && form.hidden)) return;
      if (event.key === 'Escape') {
        selecting = false;
        highlight.hidden = true;
        form.hidden = true;
        start.hidden = false;
        say('');
        start.focus();
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (
        selecting &&
        event.key === 'Enter' &&
        event.target instanceof Element &&
        event.target !== document.body &&
        event.target !== element &&
        !event.target.closest('input,textarea,select,[contenteditable]')
      ) {
        const bounds = event.target.getBoundingClientRect();
        event.preventDefault();
        event.stopImmediatePropagation();
        selection(
          event.target,
          bounds.x + bounds.width / 2,
          bounds.y + bounds.height / 2,
        );
      }
    },
    { signal, capture: true },
  );
  window.addEventListener(
    'pagehide',
    () => {
      selecting = false;
      highlight.hidden = true;
      form.hidden = true;
      panel.hidden = true;
      start.hidden = !token;
    },
    { signal },
  );

  submit(guest, async (data) => {
    const result = await client().POST('/api/v1/widget/session', {
      params,
      body: {
        name: String(data.get('name')),
        token: String(data.get('invite')),
      },
    });
    if (!result.data)
      throw new Error(errorLabel(result.error, result.response));
    token = result.data.access_token;
    guest.hidden = true;
    start.hidden = false;
    await refreshPins();
  });
  submit(form, async (data) => {
    const result = await client().POST('/api/v1/widget/feedback', {
      params,
      body: {
        client_id: feedbackId,
        title: String(data.get('title')),
        description: String(data.get('description')),
        context: data.has('context') ? context : null,
        priority: 'Medium',
        category: 'General feedback',
      },
    });
    if (!result.data)
      throw new Error(errorLabel(result.error, result.response));
    form.hidden = true;
    start.hidden = false;
    say('Feedback sent.');
    await openThread(result.data.id);
    await refreshPins();
  });
  submit(comment, async (data) => {
    const task_id = threadId;
    if (!task_id) return;
    const result = await client().POST(
      '/api/v1/widget/tasks/{task_id}/comments',
      {
        params: { query: { project }, path: { task_id } },
        body: { content: String(data.get('content')), visibility: 'public' },
      },
    );
    if (!result.data)
      throw new Error(errorLabel(result.error, result.response));
    comment.reset();
    await openThread(task_id);
  });

  watchPage((changed) => {
    if (changed) {
      pins = [];
      void refreshPins().catch(() => say('Could not load pins.'));
    }
    paintPins();
  }, signal);

  void client()
    .GET('/api/v1/widget/config', { params })
    .then((result) => {
      if (!result.data) {
        launcher.hidden = true;
        return;
      }
      if (result.data.button_label)
        launcher.textContent = result.data.button_label;
      if (result.data.color)
        element.style.setProperty('--markzen-color', result.data.color);
    })
    .catch(() => {
      launcher.hidden = true;
    });
}
