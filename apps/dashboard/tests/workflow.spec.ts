import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { env } from 'node:process';

test('owner verifies email, creates a project, and resolves a task', async ({
  page,
}) => {
  const email = `dashboard-${Date.now()}@example.test`;
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await page.getByLabel('Name', { exact: true }).fill('Dashboard Tester');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page
    .getByLabel('Password', { exact: true })
    .fill('markzen-example-password');
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await expect(page.getByRole('status')).toContainText('Check your email');

  const outbox = resolve(env.MARKZEN_E2E_MAIL_DIR ?? '../api/.state/mail');
  let verification = '';
  await expect
    .poll(async () => {
      for (const entry of await readdir(outbox)) {
        const body = (await readFile(resolve(outbox, entry), 'utf8'))
          .replace(/=\r?\n/g, '')
          .replaceAll('=3D', '=');
        if (!body.includes(email)) continue;
        const found =
          /https?:\/\/[^\s]+\?action=verify&token=[A-Za-z0-9_-]+/.exec(body);
        if (found) {
          verification = found[0];
          break;
        }
      }
      return verification;
    })
    .not.toBe('');
  await page.goto(verification);
  await page.getByRole('button', { name: 'Verify email', exact: true }).click();
  await page.getByRole('link', { name: 'Back to sign in' }).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page
    .getByLabel('Password', { exact: true })
    .fill('markzen-example-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  await page
    .getByRole('button', { name: 'Create workspace', exact: true })
    .click();
  await page.getByLabel('Name', { exact: true }).fill('E2E Workspace');
  await page
    .getByRole('button', { name: 'Create workspace', exact: true })
    .first()
    .click();
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('E2E Website');
  await page.getByLabel('Website URL').fill('http://127.0.0.1:4173/');
  await page.getByLabel('Task prefix').fill('E2E');
  await page
    .getByRole('button', { name: 'Create project', exact: true })
    .first()
    .click();
  await expect(
    page.getByRole('heading', { name: 'E2E Website' }),
  ).toBeVisible();
  const boardAudit = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    boardAudit.violations.map(({ id, nodes }) => ({
      id,
      targets: nodes.map(({ target }) => target),
    })),
  ).toEqual([]);
  await page.getByRole('button', { name: 'New task', exact: true }).click();
  await page.getByLabel('Task title').fill('Review the contact page');
  await page.getByRole('button', { name: 'Create task' }).click();
  const details = page.getByRole('dialog', { name: 'Task details' });
  const title = details.getByRole('textbox', { name: 'Title', exact: true });
  await title.fill('Unsaved title');
  const workspaces = await (
    await page.request.get('/api/v1/workspaces')
  ).json();
  const projects = await (
    await page.request.get(`/api/v1/workspaces/${workspaces[0].id}/projects`)
  ).json();
  const tasks = await (
    await page.request.get(`/api/v1/projects/${projects[0].id}/tasks`)
  ).json();
  const changed = await page.request.patch(`/api/v1/tasks/${tasks[0].id}`, {
    headers: { Origin: new URL(page.url()).origin },
    data: {
      expected_updated_at: tasks[0].updated_at,
      description: 'Saved in a second request',
    },
  });
  expect(changed.ok()).toBeTruthy();
  await details.getByRole('button', { name: 'Save task' }).click();
  await expect(details.getByRole('alert')).toContainText('This task changed');
  await expect(title).toHaveValue('Unsaved title');
  await details.getByRole('button', { name: 'Reload task fields' }).click();
  await expect(title).toHaveValue('Review the contact page');
  await expect(
    details.getByRole('textbox', { name: 'Description', exact: true }),
  ).toHaveValue('Saved in a second request');
  await expect(details.getByRole('alert')).toHaveCount(0);
  await details
    .getByRole('combobox', { name: 'Status', exact: true })
    .selectOption('Done');
  await details.getByRole('button', { name: 'Save task' }).click();
  await details.getByLabel('Write a comment').fill('Checked in Chrome.');
  await details.getByRole('button', { name: 'Post comment' }).click();
  await expect(details.getByText('Checked in Chrome.')).toBeVisible();
  await details.getByRole('button', { name: 'Close task' }).click();
  await expect(
    page
      .getByRole('region', { name: 'Done', exact: true })
      .getByRole('button', { name: 'Review the contact page', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page
      .getByRole('region', { name: 'Done', exact: true })
      .getByRole('button', { name: 'Review the contact page', exact: true }),
  ).toBeVisible();
});
