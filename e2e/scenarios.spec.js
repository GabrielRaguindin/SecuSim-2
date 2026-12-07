import { test, expect } from './fixtures.js';
import {
  addDevices, assignIps, configurePcHardware, enablePolicies, enablePoliciesOnSelection, link, selectTool,
} from './helpers.js';

// The three built-in scenarios, each built through the interface the way a learner would, then checked, finished and saved.

async function startScenario(page, id) {
  await page.goto(`/simulator/${id}`);
  await expect(page.locator('[data-ready="true"]')).toBeVisible();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

/** Checks the work, expects every requirement met, finishes, saves, and finds the result on the Results page. */
async function checkFinishAndSave(page, { number, title }) {
  await page.getByRole('button', { name: 'Check my work' }).click();
  const check = page.getByRole('dialog');
  await expect(check.getByRole('heading', { name: 'Everything checks out' })).toBeVisible();
  await check.getByRole('button', { name: 'Finish attempt' }).click();
  const final = page.getByRole('dialog');
  await expect(final.getByRole('heading', { name: 'Network secured' })).toBeVisible();
  await final.getByRole('button', { name: 'Save result' }).click();
  await expect(final.getByRole('button', { name: 'Saved' })).toBeVisible();

  await page.goto('/results');
  const record = page.getByRole('listitem').filter({ hasText: title });
  await expect(record).toContainText(`Scenario ${number}`);
  await expect(record).toContainText('Passed');
}

const names = (label, count) => Array.from({ length: count }, (_, i) => `${label} ${i + 1}`);

test.describe('built-in scenarios, built through the UI', () => {
  test.slow();

  test('Scenario 1: a ring of eight PCs sharing files securely', async ({ page }) => {
    await startScenario(page, 'file-sharing');
    const pcs = names('PC', 8);
    await addDevices(page, Array(8).fill('PC'));
    for (const pc of pcs) await configurePcHardware(page, pc, 'ethernet-usb');
    for (const [i, pc] of pcs.entries()) await link(page, pc, pcs[(i + 1) % 8], 'crossover');
    await selectTool(page);
    await assignIps(page, 'B');

    await page.getByRole('button', { name: 'Select all devices' }).click();
    await enablePoliciesOnSelection(page, { Firewall: ['Allow web traffic'] });
    await enablePolicies(page, pcs.slice(0, 5), { 'Access control': ['File transfer access'], Firewall: ['Block untrusted IP'] });

    await checkFinishAndSave(page, { number: 1, title: 'File sharing in a secure ring network' });
  });

  test('Scenario 2: a streaming star around a router', async ({ page }) => {
    await startScenario(page, 'video-streaming');
    const pcs = names('PC', 6);
    await addDevices(page, ['Router', 'Server', 'Modem', ...Array(6).fill('PC')]);
    await link(page, 'Router 1', 'Modem 1', 'straight');
    await link(page, 'Router 1', 'Server 1', 'crossover');
    for (const pc of pcs) await link(page, 'Router 1', pc, 'crossover');
    await selectTool(page);
    await assignIps(page, 'C');

    await enablePolicies(page, ['Server 1', ...pcs], { 'Quality of service': ['Prioritize streaming'] });
    await enablePolicies(page, pcs.slice(0, 3), { 'Quality of service': ['Throttle bulk data'] });
    await enablePolicies(page, ['Router 1', 'Server 1', ...pcs], { Firewall: ['Allow web traffic'] });
    await enablePolicies(page, ['Router 1'], { Firewall: ['Block untrusted IP'] });

    await checkFinishAndSave(page, { number: 2, title: 'Optimized video streaming in a star network' });
  });

  test('Scenario 3: a VoIP mesh with a server and a modem', async ({ page }) => {
    await startScenario(page, 'voip-mesh');
    const pcs = names('PC', 3);
    const all = ['Router 1', 'Server 1', 'Modem 1', ...pcs];
    await addDevices(page, ['Router', 'Server', 'Modem', ...Array(3).fill('PC')]);
    for (const pc of pcs) await configurePcHardware(page, pc, 'nic', 5);
    for (let i = 0; i < all.length; i += 1) {
      for (let j = i + 1; j < all.length; j += 1) {
        const withModem = all[i] === 'Modem 1' || all[j] === 'Modem 1';
        await link(page, all[i], all[j], withModem ? 'straight' : 'crossover');
      }
    }
    await selectTool(page);
    await assignIps(page, 'C');

    await enablePolicies(page, ['Router 1', 'Server 1', ...pcs], { 'Quality of service': ['VoIP'] });
    await enablePolicies(page, ['Server 1', ...pcs], { Encryption: ['Encrypt VoIP'] });
    await enablePolicies(page, ['Router 1'], { 'Quality of service': ['Limit P2P'] });
    await enablePolicies(page, ['Router 1', 'Server 1'], { 'Access control': ['SSH access'] });

    await checkFinishAndSave(page, { number: 3, title: 'VoIP communication in a mesh network' });
  });
});
