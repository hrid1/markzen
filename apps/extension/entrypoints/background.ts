import { browser, type Browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import {
  failure,
  isTabCommand,
  success,
  type FeedbackReply,
  type RemoteTarget,
  type TabCommand,
} from '../src/feedback/messages';
import {
  isObject,
  parseFeedback,
  sanitizePageUrl,
} from '../src/feedback/model';
import {
  chooseProject,
  currentTarget,
  flushOutbox,
  linkAccount,
  queueFeedback,
  remotePins,
  remoteStatus,
  unlinkAccount,
} from '../src/feedback/remote';
import { createFeedbackStore } from '../src/feedback/storage';

const unsupportedPage =
  'Feedback can only start on ordinary HTTP or HTTPS pages.';
const startRequests = new Map<number, Promise<FeedbackReply<boolean>>>();

function sendSessionCommand(
  tabId: number,
  command: TabCommand,
  documentId?: string,
  target?: RemoteTarget | null,
) {
  return browser.tabs.sendMessage(
    tabId,
    { type: 'markzen:session', command, target },
    documentId ? { documentId } : { frameId: 0 },
  ) as Promise<FeedbackReply<boolean>>;
}

async function startSession(tabId: number, originalUrl: string) {
  try {
    const [current] = await browser.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });
    if (current?.id !== tabId || current.url !== originalUrl) {
      return failure(
        'The active page changed. Open Markzen on the page and try again.',
      );
    }

    // Reuse the controller after Stop to avoid replacing its message listener.
    let resident = false;
    try {
      resident = (await sendSessionCommand(tabId, 'status')).ok;
    } catch {
      // Inject only when there is no controller in this document.
    }
    const results = resident
      ? []
      : await browser.scripting.executeScript({
          target: { tabId, frameIds: [0] },
          world: 'ISOLATED',
          files: ['/content-scripts/feedback.js'],
        });

    const [active] = await browser.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });
    if (active?.id !== tabId || active.url !== originalUrl) {
      return failure(
        'The active page changed. Open Markzen on the page and try again.',
      );
    }

    return await sendSessionCommand(
      tabId,
      'start',
      results[0]?.documentId,
      await currentTarget(),
    );
  } catch {
    return failure(
      'Chrome did not allow feedback on this page. Open an ordinary website and try again.',
    );
  }
}

async function handleTabCommand(
  command: TabCommand,
): Promise<FeedbackReply<boolean>> {
  const [tab] = await browser.tabs.query({
    active: true,
    lastFocusedWindow: true,
  });
  if (tab?.id === undefined || !tab.url || !/^https?:\/\//.test(tab.url)) {
    return command === 'start' ? failure(unsupportedPage) : success(false);
  }

  const tabId = tab.id;
  if (command !== 'start') {
    try {
      return await sendSessionCommand(tabId, command);
    } catch {
      return success(false);
    }
  }

  const pending = startRequests.get(tabId);
  if (pending) return pending;

  const request = startSession(tabId, tab.url);
  startRequests.set(tabId, request);
  try {
    return await request;
  } finally {
    startRequests.delete(tabId);
  }
}

export default defineBackground(() => {
  const storage = browser.storage.local;
  const store = createFeedbackStore(storage);
  const storageReady = storage
    .setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
    .then(
      () => true,
      () => false,
    );
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'markzen-outbox') void flushOutbox().catch(() => {});
  });
  void browser.alarms.create('markzen-outbox', { periodInMinutes: 1 });

  function projectTarget(value: unknown): RemoteTarget | null {
    if (
      !isObject(value) ||
      typeof value.projectId !== 'string' ||
      typeof value.accountId !== 'string'
    )
      return null;
    if (
      !/^[0-9a-f-]{36}$/.test(value.projectId) ||
      !/^[0-9a-f-]{36}$/.test(value.accountId)
    )
      return null;
    return { projectId: value.projectId, accountId: value.accountId };
  }

  async function capture(sender: Browser.runtime.MessageSender) {
    if (!sender.tab || sender.tab.id === undefined)
      return failure('Open feedback on the target tab.');
    const windowId = sender.tab.windowId;
    const matches = async () => {
      const [active] = await browser.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });
      return (
        active?.id === sender.tab?.id &&
        active?.windowId === windowId &&
        active?.url === sender.url
      );
    };
    if (!(await matches()))
      return failure('The active tab changed before capture.');
    const image = await browser.tabs.captureVisibleTab(windowId, {
      format: 'png',
    });
    if (!(await matches()))
      return failure('The active tab changed during capture.');
    if (!image || image.length > 11_185_000)
      return failure('The screenshot exceeds the size limit.');
    return success(image);
  }

  async function handleMessage(
    message: Record<string, unknown>,
    sender: Browser.runtime.MessageSender,
  ): Promise<FeedbackReply<unknown>> {
    const fromPopup = sender.url === browser.runtime.getURL('/popup.html');
    if (
      message.type === 'markzen:tab' &&
      fromPopup &&
      isTabCommand(message.command)
    ) {
      if (message.command === 'start' && !(await storageReady)) {
        return failure('Local feedback storage is unavailable.');
      }
      return handleTabCommand(message.command).catch(() =>
        failure('The active tab is unavailable. Try again.'),
      );
    }

    const fromPage =
      sender.tab?.id !== undefined &&
      sender.frameId === 0 &&
      sender.url !== undefined &&
      /^https?:\/\//.test(sender.url);
    if (fromPopup && message.type === 'markzen:workspace') {
      if (!(await storageReady))
        return failure('Local feedback storage is unavailable.');
      if (message.command === 'link') await linkAccount();
      if (message.command === 'unlink') await unlinkAccount();
      if (message.command === 'select') await chooseProject(message.project);
      if (message.command === 'retry' || message.command === 'link')
        await flushOutbox();
      return success(await remoteStatus());
    }
    if (fromPage && message.type === 'markzen:capture') return capture(sender);
    if (fromPage && message.type === 'markzen:pins') {
      const target = projectTarget(message.target);
      const pageUrl =
        typeof message.pageUrl === 'string'
          ? sanitizePageUrl(message.pageUrl)
          : null;
      if (
        !target ||
        !pageUrl ||
        !sender.url ||
        new URL(pageUrl).origin !== new URL(sender.url).origin
      )
        return failure('Pin request is unavailable.');
      return success(await remotePins(target, pageUrl));
    }
    if (message.type === 'markzen:save' && fromPage) {
      if (!(await storageReady))
        return failure('Local feedback storage is unavailable.');
      const target = projectTarget(message.target);
      if (target) {
        const record = parseFeedback(message.record);
        if (!record) return failure('Feedback contains invalid fields.');
        return success(await queueFeedback(record, target, message.screenshot));
      }
      const saved = await store.save(message.record);
      return saved
        ? success('local')
        : failure('Feedback contains invalid fields.');
    }
    if (fromPopup && message.type === 'markzen:list') {
      if (!(await storageReady))
        return failure('Local feedback storage is unavailable.');
      return success(await store.list());
    }
    if (fromPopup && message.type === 'markzen:delete') {
      if (!(await storageReady))
        return failure('Local feedback storage is unavailable.');
      const deleted = await store.remove(message.id);
      return deleted
        ? success(null)
        : failure('The selected feedback entry is invalid.');
    }
    return failure('Feedback request is unavailable.');
  }

  browser.runtime.onMessage.addListener((message: unknown, sender, reply) => {
    if (
      sender.id !== browser.runtime.id ||
      !isObject(message) ||
      typeof message.type !== 'string' ||
      !message.type.startsWith('markzen:') ||
      message.type === 'markzen:session'
    ) {
      return;
    }

    void handleMessage(message, sender)
      .then(reply)
      .catch((error: unknown) =>
        reply(
          failure(
            error instanceof Error
              ? error.message
              : 'Could not access feedback. Try again.',
          ),
        ),
      );
    return true;
  });
});
