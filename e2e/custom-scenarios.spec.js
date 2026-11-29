import { test, expect } from './fixtures.js';
import { addDevices, assignIps, link, selectTool } from './helpers.js';

// Custom scenarios (Patch 2.1): build one, have it refused when it contradicts itself, save, edit, duplicate,
// export, import, delete, and play one from start to a saved result.

const SEED_KEY = 'secusim:v2:scenarios';
const seeded = (over = {}) => ({
  id: 'cseed1', title: 'Seeded lab', story: 'A small lab.', goal: '', timeLimit: 300,
  devices: { pc: 2, router: 1 }, layout: { kind: 'star', center: 'router' },
  requireIps: true, ipClass: 'any', sameNetwork: false, requireCabling: false, rules: [],
  createdAt: 1, updatedAt: 2, ...over,
});

/** Puts scenarios in storage once, before the page loads. A later change (a delete, say) is not undone by a reload. */
async function seed(page, specs) {
  await page.addInitScript(([key, list]) => {
    try { if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, JSON.stringify(list)); } catch { /* blocked */ }
  }, [SEED_KEY, specs]);
}

const card = (page, title) => page.getByRole('article').filter({ hasText: title });
const stepper = (page, plural) => page.getByRole('group', { name: plural, exact: true });

test.describe('building a scenario', () => {
  test('an empty form is refused with every reason, and a valid one is saved to the list', async ({ page }) => {
    await page.goto('/simulator/new');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const problems = page.getByRole('alert').filter({ hasText: 'Fix this before saving' });
    await expect(problems).toContainText('Give the scenario a title of at least 3 characters.');
    await expect(problems).toContainText('Add at least two devices.');

    await page.getByLabel('Title').fill('Two-PC lab');
    await stepper(page, 'PCs').getByRole('button', { name: 'Increase PCs' }).click();
    await stepper(page, 'PCs').getByRole('button', { name: 'Increase PCs' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'A network exists that meets every requirement.' })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    await expect(page).toHaveURL(/\/simulator$/);
    await expect(card(page, 'Two-PC lab')).toContainText('Custom');
    await expect(card(page, 'Two-PC lab')).toContainText('2 devices');
  });

  test('a scenario that contradicts itself cannot be saved', async ({ page }) => {
    await page.goto('/simulator/new');
    await page.getByLabel('Title').fill('Impossible lab');
    await stepper(page, 'PCs').getByRole('button', { name: 'Increase PCs' }).click();
    await stepper(page, 'PCs').getByRole('button', { name: 'Increase PCs' }).click();

    const addRule = page.getByRole('button', { name: 'Add a rule' });
    await addRule.click();
    await addRule.click();
    const rules = page.getByRole('list').filter({ has: page.getByLabel('Applies to') }).getByRole('listitem');
    const wants = [['Every device of a type'], ['Keep it off']];
    for (const [i, [kind]] of wants.entries()) {
      const rule = rules.nth(i);
      // The rule's first two drop-downs are always "Policy" and "Applies to", in that order.
      await rule.locator('select').nth(0).selectOption({ label: 'SSH access' });
      await rule.locator('select').nth(1).selectOption({ label: kind });
      // Choosing a kind that names device types ticks the first type for you, so only tick PCs if it isn't already.
      const types = rule.getByRole('group', { name: 'Device types' });
      const pcs = types.getByRole('checkbox', { name: 'PCs' });
      if (!(await pcs.isChecked())) await types.getByText('PCs').click();
      await expect(pcs).toBeChecked();
    }
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Fix this before saving' })).toContainText('can’t be completed');
    await expect(page).toHaveURL(/\/simulator\/new$/);
  });

  test('Save and try it opens the new scenario at its brief', async ({ page }) => {
    await page.goto('/simulator/new');
    await page.getByLabel('Title').fill('Try me now');
    await stepper(page, 'PCs').getByRole('button', { name: 'Increase PCs' }).click();
    await stepper(page, 'PCs').getByRole('button', { name: 'Increase PCs' }).click();
    await page.getByRole('button', { name: 'Save and try it' }).click();
    await expect(page).toHaveURL(/\/simulator\/c[a-z0-9]+$/);
    await expect(page.getByRole('dialog', { name: 'Try me now' })).toBeVisible();
  });
});

test.describe('managing saved scenarios', () => {
  test.beforeEach(async ({ page }) => {
    await seed(page, [seeded()]);
    await page.goto('/simulator');
  });

  test('a saved scenario is listed with its time, size and layout', async ({ page }) => {
    const seededCard = card(page, 'Seeded lab');
    await expect(seededCard).toContainText('5:00');
    await expect(seededCard).toContainText('3 devices');
    await expect(seededCard).toContainText('Star');
  });

  test('Edit opens the builder with the scenario filled in, and a change is saved', async ({ page }) => {
    await card(page, 'Seeded lab').getByRole('link', { name: 'Edit' }).click();
    await expect(page.getByRole('heading', { name: 'Edit scenario' })).toBeVisible();
    await expect(page.getByLabel('Title')).toHaveValue('Seeded lab');
    await page.getByLabel('Title').fill('Seeded lab, renamed');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).toHaveURL(/\/simulator$/);
    await expect(card(page, 'Seeded lab, renamed')).toBeVisible();
    await expect(page.getByRole('article')).toHaveCount(1);
  });

  test('Duplicate makes a copy', async ({ page }) => {
    await card(page, 'Seeded lab').getByRole('button', { name: 'Duplicate' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Duplicated as “Seeded lab copy”.' })).toBeVisible();
    await expect(page.getByRole('article')).toHaveCount(2);
    await expect(card(page, 'Seeded lab copy')).toBeVisible();
  });

  test('Delete asks first, then removes the scenario', async ({ page }) => {
    await card(page, 'Seeded lab').getByRole('button', { name: 'Delete Seeded lab' }).click();
    await card(page, 'Seeded lab').getByRole('button', { name: 'Keep' }).click();
    await expect(card(page, 'Seeded lab')).toBeVisible();
    await card(page, 'Seeded lab').getByRole('button', { name: 'Delete Seeded lab' }).click();
    await card(page, 'Seeded lab').getByRole('button', { name: 'Delete for good' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Deleted “Seeded lab”.' })).toBeVisible();
    await expect(page.getByRole('article')).toHaveCount(0);
    await expect(page.getByText('Nothing here yet')).toBeVisible();
  });

  test('Export downloads a file that Import reads back as a new scenario', async ({ page }) => {
    const downloading = page.waitForEvent('download');
    await card(page, 'Seeded lab').getByRole('button', { name: 'Export' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe('secusim-seeded-lab.json');
    const path = await download.path();
    const { readFileSync } = await import('node:fs');
    const file = JSON.parse(readFileSync(path, 'utf8'));
    expect(file.format).toBe('secusim-scenario');
    expect(file.scenario.title).toBe('Seeded lab');
    expect(file.scenario.id).toBeUndefined();

    await page.getByLabel('Import a scenario file').setInputFiles(path);
    await expect(page.getByRole('status').filter({ hasText: 'Imported “Seeded lab”.' })).toBeVisible();
    await expect(page.getByRole('article')).toHaveCount(2);
  });

  test('a file that is not a scenario is refused with a reason', async ({ page }) => {
    await page.getByLabel('Import a scenario file').setInputFiles({ name: 'nope.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":"world"}') });
    await expect(page.getByRole('status').filter({ hasText: 'doesn’t look like a SecuSim scenario file' })).toBeVisible();
    await expect(page.getByRole('article')).toHaveCount(1);
  });
});

test.describe('playing a custom scenario', () => {
  test.slow();

  test('build it, check it, finish, save, and see "Custom scenario" in the results', async ({ page }) => {
    await seed(page, [seeded({ id: 'cplay1', title: 'Two linked PCs', devices: { pc: 2 }, layout: { kind: 'connected', center: 'router' } })]);
    await page.goto('/simulator/cplay1');
    await expect(page.locator('[data-ready="true"]')).toBeVisible();
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await addDevices(page, ['PC', 'PC']);
    await link(page, 'PC 1', 'PC 2', 'crossover');
    await selectTool(page);
    await assignIps(page, 'C');

    await page.getByRole('button', { name: 'Check my work' }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Everything checks out' })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Finish attempt' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Save result' }).click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Saved' })).toBeVisible();

    await page.goto('/results');
    const record = page.getByRole('listitem').filter({ hasText: 'Two linked PCs' });
    await expect(record).toContainText('Custom scenario');
    await expect(record).toContainText('Passed');
  });
});

test('a scenario id that does not exist says so, and links back', async ({ page }) => {
  await page.goto('/simulator/nope');
  await expect(page.getByRole('heading', { name: 'That scenario isn’t here' })).toBeVisible();
  await page.getByRole('link', { name: 'All scenarios' }).click();
  await expect(page).toHaveURL(/\/simulator$/);
});
