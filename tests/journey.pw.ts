import { fixtureIds } from './fixture-ids.js';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const project = 'seedext-test-' + randomUUID();
function compose(...args: string[]) {
  return execFileSync('docker', ['compose', '-p', project, '-f', 'compose.yaml', ...args], {
    env: {
      ...process.env,
      SEED_EXT_WEB_PORT: '0',
      SEED_EXT_API_PORT: '0',
      SIMULATOR_MODE: 'success',
    },
    encoding: 'utf8',
    timeout: 600000,
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();
}

let base: string;
test.beforeAll(() => {
  test.setTimeout(660000);
  compose('up', '--build', '--wait', '--wait-timeout', '160');
  const init = compose('logs', '--no-log-prefix', 'init');
  expect(init).toContain('Database migrations applied');
  const report = init.split(/\r?\n/).find((line) => line.startsWith('{'));
  expect(JSON.parse(report ?? 'null')).toEqual({
    organizations: 2,
    users: 22,
    meetings: 12,
    createdMeetings: 12,
    turns: 1435,
    validGrants: 10,
    rejected: [{ meetingId: 'm-010', recipientId: 'u-103', reason: 'cross-organization' }],
  });
  const worker = compose('logs', '--no-log-prefix', 'worker');
  expect(
    worker
      .split(/\r?\n/)
      .some(
        (line) => line.includes('"event":"worker.ready"') && line.includes('"mode":"simulated"'),
      ),
  ).toBe(true);
  const host = compose('port', 'web', '4173');
  expect(host).toMatch(/^127\.0\.0\.1:\d+$/);
  base = 'http://' + host;
});
test.afterAll(() => {
  compose('down', '--volumes', '--rmi', 'local');
});

test('owner correction, conflict, approval, restricted sharing and revocation', async ({
  page,
  context,
}) => {
  const uuid = fixtureIds(compose, 'seedext');
  const choose = async (tab: Page, id: string) => {
    await tab.getByLabel('Demo user').selectOption(id);
    await expect(tab.getByLabel('Demo user')).toHaveValue(id);
  };
  const openWeek = async (tab: Page) => tab.getByRole('link', { name: /semaine 1/i }).click();
  const button = (tab: Page, name: string) => tab.getByRole('button', { name, exact: true });
  const action = (tab: Page) =>
    tab.locator('[data-slot=card]').filter({ has: button(tab, 'Mark complete') });
  await page.goto(base);
  await choose(page, uuid('u-102'));
  await openWeek(page);
  await expect(page).toHaveURL(base + '/reunions/' + uuid('m-001'));
  await expect(page.getByText('Simulator', { exact: true })).toBeVisible();
  await expect(page.getByText(/No external calls or charges/)).toBeVisible();
  const firstTurn = page.locator('.turn').first();
  await firstTurn.getByText('Use as source').click();
  await firstTurn.getByRole('button', { name: 'Add decision' }).click();
  await firstTurn.getByLabel('Title', { exact: true }).fill('Manual choice');
  await button(page, 'Save draft').click();
  const choice = page.locator('[data-slot=card]').filter({ hasText: 'Manual choice' });
  await expect(choice).toContainText('Added manually');
  await button(page, 'Start extraction').click();
  await expect(page.getByText('Extraction complete', { exact: true })).toBeVisible({
    timeout: 45000,
  });
  await page.getByText('Extraction details', { exact: true }).click();
  const panel = page.locator('details').filter({ hasText: 'Extraction details' });
  await expect(panel.getByText('Total tokens').locator('..').locator('dd')).toHaveText(/^[1-9]/);
  for (const label of ['Validated chunks', 'Actions extracted', 'Decisions extracted'])
    await expect(panel.getByText(label).locator('..').locator('dd')).toHaveText('1');
  await expect(panel.getByText(/No billable usage/)).toBeVisible();
  await expect(page.locator('[data-slot=card]').getByText(/Draft/)).toHaveCount(3);
  await choice.getByRole('button', { name: 'Source evidence' }).click();
  await expect(choice.getByRole('blockquote')).toContainText('s1');
  await choice.getByRole('button', { name: 'Source evidence' }).click();
  await action(page).getByRole('button', { name: 'Source evidence' }).click();
  await expect(page.getByRole('blockquote').first()).toBeVisible();

  const other = await context.newPage();
  await other.goto(base);
  await choose(other, uuid('u-103'));
  await openWeek(other);
  await expect(button(other, 'Share')).toHaveCount(0);
  await action(other).getByRole('button', { name: 'Edit' }).click();
  await other.getByLabel('Title', { exact: true }).fill('Stale edit');

  await action(page).getByRole('button', { name: 'Edit' }).click();
  const title = page.getByLabel('Title', { exact: true });
  await title.fill('  ');
  await button(page, 'Save changes').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await title.fill('Confirm the agenda');
  await page.getByRole('combobox', { name: 'Assignee', exact: true }).selectOption(uuid('u-102'));
  await button(page, 'Save changes').click();
  await expect(page.getByRole('heading', { name: 'Confirm the agenda' })).toBeVisible();

  await button(other, 'Save changes').click();
  await expect(other.getByRole('alert')).toContainText('Someone changed');
  await expect(other.getByLabel('Title', { exact: true })).toHaveValue('Stale edit');
  await button(other, 'Discard and reload').click();
  await expect(other.getByRole('heading', { name: 'Confirm the agenda' })).toBeVisible();
  await other.close();

  await action(page).getByRole('button', { name: 'Approve' }).click();
  await expect(action(page)).toContainText('Approved');
  await button(page, 'Mark complete').click();
  await expect(button(page, 'Reopen')).toBeVisible();
  await page.getByRole('link', { name: 'My actions' }).click();
  await page.getByRole('link', { name: /Confirm the agenda/ }).click();
  await button(page, 'Add action').first().click();
  await page.getByLabel('Title', { exact: true }).fill('Manual follow-up');
  await button(page, 'Save draft').click();
  await expect(page.getByRole('heading', { name: 'Manual follow-up' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Manual follow-up' })).toBeVisible();
  await expect(choice).toContainText('Draft');
  await button(page, 'Share').click();
  await page.getByLabel('Choose a colleague').selectOption(uuid('u-106'));
  await button(page, 'Grant access').click();
  await expect(button(page, 'Revoke access')).toHaveCount(2);
  await button(page, 'Activity').click();
  await expect(page.getByText('Access granted', { exact: true })).toBeVisible();
  await expect(page.getByText('Item approved', { exact: true })).toBeVisible();

  await choose(page, uuid('u-106'));
  await openWeek(page);
  await expect(page.getByRole('heading', { name: 'Confirm the agenda' })).toBeVisible();
  await expect(page.locator('[data-slot=card]')).toHaveCount(1);
  await expect(page.getByText('Read-only')).toBeVisible();
  await expect(panel).toHaveCount(0);
  await expect(page.getByText('Simulator', { exact: true })).toHaveCount(0);
  await expect(page.locator('blockquote, .turn')).toHaveCount(0);
  for (const label of [
    'Add action',
    'Add decision',
    'Activity',
    'Share',
    'Edit',
    'Source evidence',
    'Start extraction',
  ])
    await expect(button(page, label)).toHaveCount(0);
  await page.getByRole('link', { name: 'Search' }).click();
  await page.getByRole('combobox', { name: 'Meeting', exact: true }).selectOption(uuid('m-001'));
  await page.getByRole('combobox', { name: 'Action status', exact: true }).selectOption('DONE');
  await page.getByRole('searchbox').fill('agenda');
  await expect(page.locator('mark').first()).toHaveText('agenda');
  await expect(page.getByText('Matches · 1')).toBeVisible();
  await page.getByRole('combobox', { name: 'Search in', exact: true }).selectOption('transcripts');
  await page.getByRole('searchbox').fill('le');
  await expect(page.getByText('No matches')).toBeVisible();
  await choose(page, uuid('u-102'));
  await openWeek(page);
  await button(page, 'Share').click();
  await page
    .locator('span')
    .filter({ hasText: /^Antoine Perrin$/ })
    .locator('..')
    .getByRole('button', { name: 'Revoke access' })
    .click();
  await expect(button(page, 'Revoke access')).toHaveCount(1);
  await choose(page, uuid('u-106'));
  await page.getByRole('link', { name: 'Search' }).click();
  await page.getByRole('searchbox').fill('agenda');
  await expect(page.getByText('No matches')).toBeVisible();
  await page.goto(base + '/reunions/' + uuid('m-001'));
  await expect(page.getByText('Meeting unavailable')).toBeVisible();
  await choose(page, uuid('u-103'));
  await page.goto(base + '/reunions/' + uuid('m-010'));
  await expect(page.getByText('Meeting unavailable')).toBeVisible();
  const denied = await page.request.get(base + '/trpc/meetings.get', {
    params: { input: JSON.stringify({ meetingId: uuid('m-010') }) },
    headers: { 'x-demo-user-id': uuid('u-103') },
  });
  expect(denied.status()).toBe(404);
});
