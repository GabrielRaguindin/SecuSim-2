import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures.js';

// The Results page: saved attempts, newest first, expiring after 30 days, deletable with Undo, and a PDF for each.

const RESULTS_KEY = 'secusim:v2:results';
const DAY = 24 * 60 * 60 * 1000;

const record = (over = {}) => ({
  id: 'r1', scenarioId: 'file-sharing', scenarioTitle: 'File sharing in a secure ring network', scenarioNumber: 1,
  passed: false, met: 1, total: 2, secondsUsed: 100, timeLimit: 480, finishedBy: 'manual', createdAt: Date.now() - 1000,
  checks: [
    { id: 'devices', label: 'Place 8 PCs.', ok: true, detail: 'Placed 8 PCs.' },
    { id: 'ips', label: 'Give every device its own IP address.', ok: false, detail: 'PC 1 still needs an IP address.' },
  ],
  ...over,
});

/** Puts results in storage once, before the page loads. A later change (a delete) is not undone by a reload. */
async function seed(page, list) {
  await page.addInitScript(([key, value]) => {
    try { if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* blocked */ }
  }, [RESULTS_KEY, list]);
}

const row = (page, title) => page.getByRole('listitem').filter({ hasText: title });

test('with nothing saved, the page says so and points to the scenarios', async ({ page }) => {
  await page.goto('/results');
  await expect(page.getByRole('heading', { name: 'No results yet' })).toBeVisible();
  await page.getByRole('link', { name: 'Choose a scenario' }).click();
  await expect(page).toHaveURL(/\/simulator$/);
});

test('a saved attempt shows its scenario, score and time, and opens to its requirements', async ({ page }) => {
  await seed(page, [record()]);
  await page.goto('/results');
  const item = row(page, 'File sharing in a secure ring network');
  await expect(item).toContainText('Scenario 1');
  await expect(item).toContainText('1 of 2 met');
  await expect(item).toContainText('1 min 40 sec of 8 min');

  await expect(item.getByText('PC 1 still needs an IP address.')).toBeHidden();
  await item.getByRole('heading', { name: 'File sharing in a secure ring network' }).click();
  await expect(item.getByText('PC 1 still needs an IP address.')).toBeVisible();
  await expect(item).toContainText('Met: Place 8 PCs.');
  await expect(item).toContainText('Not met: Give every device its own IP address.');
});

test('a passed attempt, and one that ran out of time, are labelled', async ({ page }) => {
  await seed(page, [
    record({ id: 'a', scenarioTitle: 'Passed one', passed: true, met: 2, total: 2, checks: [], createdAt: Date.now() - 1000 }),
    record({ id: 'b', scenarioTitle: 'Slow one', finishedBy: 'timeout', secondsUsed: 480, createdAt: Date.now() - 2000 }),
  ]);
  await page.goto('/results');
  await expect(row(page, 'Passed one')).toContainText('Passed');
  await expect(row(page, 'Slow one')).toContainText('time ran out');
});

test('results are listed newest first, and anything older than 30 days is gone', async ({ page }) => {
  const now = Date.now();
  await seed(page, [
    record({ id: 'old', scenarioTitle: 'Oldest kept', createdAt: now - 5 * DAY }),
    record({ id: 'new', scenarioTitle: 'Newest', createdAt: now - 1000 }),
    record({ id: 'gone', scenarioTitle: 'Expired', createdAt: now - 31 * DAY }),
  ]);
  await page.goto('/results');
  await expect(page.getByRole('listitem').filter({ has: page.getByRole('heading') })).toHaveCount(2);
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('Newest');
  await expect(page.getByRole('heading', { level: 2 }).nth(1)).toHaveText('Oldest kept');
  await expect(page.getByText('Expired')).toHaveCount(0);
});

test('Delete removes a result, and Undo in the toast brings it back', async ({ page }) => {
  await seed(page, [
    record({ id: 'a', scenarioTitle: 'Keep me', createdAt: Date.now() - 1000 }),
    record({ id: 'b', scenarioTitle: 'Delete me', createdAt: Date.now() - 2000 }),
  ]);
  await page.goto('/results');
  const item = row(page, 'Delete me');
  await item.getByRole('heading', { name: 'Delete me' }).click();
  await item.getByRole('button', { name: 'Delete' }).click();
  await expect(row(page, 'Delete me')).toHaveCount(0);
  await expect(row(page, 'Keep me')).toBeVisible();

  await page.getByRole('status').filter({ hasText: 'Result deleted.' }).getByRole('button', { name: 'Undo' }).click();
  await expect(row(page, 'Delete me')).toBeVisible();
});

// Known issue, found while writing these tests: deleting the ONLY saved result switches the page to the
// "No results yet" view, which does not include the toast area, so the Undo button never appears.
// Fix: render <ToastRegion> in that view too (components/results/ResultsList.jsx). Remove `.fixme` once it is fixed.
test.fixme('deleting the only saved result still offers Undo', async ({ page }) => {
  await seed(page, [record()]);
  await page.goto('/results');
  const item = row(page, 'File sharing in a secure ring network');
  await item.getByRole('heading', { name: 'File sharing in a secure ring network' }).click();
  await item.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'No results yet' })).toBeVisible();
  await page.getByRole('status').filter({ hasText: 'Result deleted.' }).getByRole('button', { name: 'Undo' }).click();
  await expect(row(page, 'File sharing in a secure ring network')).toBeVisible();
});

test('Download PDF saves a real one-page report of the attempt', async ({ page }) => {
  const created = new Date('2026-11-20T10:00:00Z').getTime();
  await seed(page, [record({ createdAt: created })]);
  // Seeded results are older than the page's clock otherwise allows for, so keep "now" close to when they were made.
  await page.clock.install({ time: new Date('2026-11-21T10:00:00Z') });
  await page.goto('/results');
  const item = row(page, 'File sharing in a secure ring network');
  await item.getByRole('heading', { name: 'File sharing in a secure ring network' }).click();

  const downloading = page.waitForEvent('download');
  await item.getByRole('button', { name: 'Download PDF' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('secusim-scenario-1-2026-11-20.pdf');

  const bytes = readFileSync(await download.path());
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(1500);
  const text = bytes.toString('latin1');
  expect(text).toContain('SecuSim');
  expect(text).toContain('Not passed');
  expect(text).toContain('1 of 2 requirements met');
  expect(text).toContain('NOT MET');
});
