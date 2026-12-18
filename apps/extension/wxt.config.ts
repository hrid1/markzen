import { defineConfig } from 'wxt';

const api = new URL(
  process.env.MARKZEN_EXTENSION_API_ORIGIN ?? 'http://127.0.0.1:8000',
);
const dashboard = new URL(
  process.env.MARKZEN_EXTENSION_DASHBOARD_ORIGIN ?? 'http://127.0.0.1:3100',
);
const attachmentOrigin = process.env.MARKZEN_EXTENSION_ATTACHMENT_ORIGIN;

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifestVersion: 3,
  manifest: {
    name: 'Markzen',
    description: 'Mark. Resolve. Ship.',
    permissions: ['activeTab', 'identity', 'scripting', 'storage', 'alarms'],
    host_permissions: [
      `${api.protocol}//${api.hostname}/*`,
      ...(attachmentOrigin ? [`${new URL(attachmentOrigin).origin}/*`] : []),
    ],
  },
  vite: () => ({
    define: {
      __MARKZEN_API_ORIGIN__: JSON.stringify(api.origin),
      __MARKZEN_DASHBOARD_ORIGIN__: JSON.stringify(dashboard.origin),
    },
  }),
});
