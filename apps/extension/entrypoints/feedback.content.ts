import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { isTabCommand, success } from '../src/feedback/messages';
import { isObject } from '../src/feedback/model';
import { startFeedbackSession } from '../src/feedback/session';

export default defineContentScript({
  registration: 'runtime',
  main(ctx) {
    let session: ReturnType<typeof startFeedbackSession> | null = null;
    const stopOnDeparture = () => session?.stop(false);

    const onMessage: Parameters<
      typeof browser.runtime.onMessage.addListener
    >[0] = (message: unknown, sender, reply) => {
      if (
        sender.id !== browser.runtime.id ||
        !isObject(message) ||
        message.type !== 'markzen:session' ||
        !isTabCommand(message.command)
      ) {
        return;
      }
      if (message.command === 'start' && !session) {
        const value = message.target;
        const target =
          isObject(value) &&
          typeof value.projectId === 'string' &&
          typeof value.accountId === 'string'
            ? { projectId: value.projectId, accountId: value.accountId }
            : null;
        session = startFeedbackSession(target, () => {
          window.clearInterval(lifecycleCheck);
          session = null;
        });
        // Chrome can invalidate the extension while leaving the document open.
        const lifecycleCheck = window.setInterval(() => {
          if (ctx.isInvalid) stopOnDeparture();
        }, 1000);
      }
      if (message.command === 'stop') session?.stop();
      reply(success(session !== null));
    };

    browser.runtime.onMessage.addListener(onMessage);
    ctx.addEventListener(window, 'pagehide', stopOnDeparture);
    ctx.onInvalidated(() => {
      stopOnDeparture();
      if (browser.runtime?.id)
        browser.runtime.onMessage.removeListener(onMessage);
    });
  },
});
