import { test, expect } from './fixtures.js';
import {
  addDevices, assignIps, closeEditor, deselect, editDevice, enablePolicies, link, middleOfLink, openSandbox, selectTool,
} from './helpers.js';

// Sending a packet in the sandbox: delivered, answered, blocked with a reason and a fix, and the fix working.

const panel = (page) => page.getByRole('region', { name: 'Send a packet' });
const editor = (page) => page.getByRole('dialog');
const result = (page, text) => panel(page).getByRole('status').filter({ hasText: text });

async function send(page, kind = 'ping') {
  if (kind !== 'ping') await panel(page).getByRole('tab', { name: kind === 'web' ? 'Web' : 'File', exact: true }).click();
  await panel(page).getByRole('button', { name: 'Send packet' }).click();
}

/** Chooses the sender and receiver. A router can be an endpoint too, so the defaults are not always the two PCs. */
async function pickEnds(page, fromName, toName) {
  for (const [label, name] of [['From', fromName], ['To', toName]]) {
    const select = panel(page).getByRole('combobox', { name: label });
    const options = await select.locator('option').allTextContents();
    const match = options.find((text) => text === name || text.startsWith(`${name} (`));
    if (!match) throw new Error(`${name} is not in the ${label} list: ${options.join(', ')}`);
    await select.selectOption({ label: match });
  }
}

/** Gives a device an address on a class (A, B or C), through its editor. */
async function setClass(page, name, cls) {
  await editDevice(page, name);
  await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^Class ${cls}`) }).click();
  await closeEditor(page);
}

test.beforeEach(async ({ page }) => {
  await openSandbox(page);
});

test('a ping across a hub is answered, hop by hop each way', async ({ page }) => {
  await addDevices(page, ['PC', 'Hub', 'PC']);
  await link(page, 'PC 1', 'Hub 1', 'straight');
  await link(page, 'Hub 1', 'PC 2', 'straight');
  await selectTool(page);
  await assignIps(page, 'C');
  await send(page);

  const answered = result(page, 'Answered in 2 hops each way');
  await expect(answered).toBeVisible();
  await expect(answered).toContainText('Answered');
  await expect(answered).toContainText('Hub 1 repeats it out of every other port');
  await expect(answered).toContainText('PC 2 sends a ping reply');
  await expect(answered).toContainText('PC 1 receives the reply.');
});

test('with no addresses the packet is refused, and giving them fixes it', async ({ page }) => {
  await addDevices(page, ['PC', 'PC']);
  await link(page, 'PC 1', 'PC 2', 'crossover');
  await selectTool(page);
  await send(page);
  const blocked = result(page, 'PC 1 and PC 2 have no IP address');
  await expect(blocked).toContainText('Blocked');
  await expect(blocked).toContainText('To fix it:');

  await assignIps(page, 'C');
  await expect(panel(page)).toContainText('The network changed, so the last packet was cleared.');
  await send(page);
  await expect(result(page, 'Answered in 1 hop each way')).toBeVisible();
});

test('a link with the wrong cable stops the packet, and changing the cable lets it through', async ({ page }) => {
  await addDevices(page, ['PC', 'PC']);
  await link(page, 'PC 1', 'PC 2', 'straight');
  await selectTool(page);
  await assignIps(page, 'C');
  await deselect(page);
  await send(page);
  const blocked = result(page, 'A link isn’t working: PC 1 to PC 2');
  await expect(blocked).toContainText('Blocked');
  await expect(blocked).toContainText('Double-click the link and change its cable.');

  const mid = await middleOfLink(page);
  await page.mouse.dblclick(mid.x, mid.y);
  await page.getByRole('dialog', { name: 'Link between PC 1 and PC 2' }).getByRole('tab', { name: 'Crossover' }).click();
  await page.keyboard.press('Escape');
  await send(page);
  await expect(result(page, 'Answered in 1 hop each way')).toBeVisible();
});

test('an intermediate PC blocks transit until IP Forwarding is enabled', async ({ page }) => {
  await addDevices(page, ['PC', 'PC', 'PC']);
  await editDevice(page, 'PC 2');
  await editor(page).getByRole('combobox', { name: 'Network adapter' }).selectOption('ethernet-usb');
  await closeEditor(page);
  await link(page, 'PC 1', 'PC 2', 'crossover');
  await link(page, 'PC 2', 'PC 3', 'crossover');
  await selectTool(page);
  await assignIps(page, 'C');
  await pickEnds(page, 'PC 1', 'PC 3');

  await send(page);
  const blocked = result(page, 'PC 2 dropped the transit packet');
  await expect(blocked).toContainText('IP Forwarding is off');
  await expect(blocked).toContainText('Turn on IP Forwarding for PC 2');

  await editDevice(page, 'PC 2');
  await editor(page).getByRole('switch', { name: 'IP Forwarding' }).click();
  await closeEditor(page);
  await send(page);
  await expect(result(page, 'Answered in 2 hops each way')).toBeVisible();
});

test('a web request needs Allow web traffic on every device it crosses, and says which one is missing', async ({ page }) => {
  await addDevices(page, ['PC', 'Router', 'PC']);
  await link(page, 'PC 1', 'Router 1', 'crossover');
  await link(page, 'Router 1', 'PC 2', 'crossover');
  await selectTool(page);
  await assignIps(page, 'C');
  await pickEnds(page, 'PC 1', 'PC 2');

  await send(page, 'web');
  await expect(result(page, 'PC 1 isn’t set up for it')).toBeVisible();

  await enablePolicies(page, ['PC 1'], { Firewall: ['Allow web traffic'] });
  await send(page, 'web');
  await expect(result(page, 'Router 1 didn’t let it through')).toContainText('Turn on Allow web traffic for Router 1.');

  await enablePolicies(page, ['Router 1'], { Firewall: ['Allow web traffic'] });
  await send(page, 'web');
  await expect(result(page, 'PC 2 didn’t accept it')).toBeVisible();

  await enablePolicies(page, ['PC 2'], { Firewall: ['Allow web traffic'] });
  await send(page, 'web');
  const delivered = result(page, 'Delivered in 2 hops');
  await expect(delivered).toContainText('Delivered');
  await expect(delivered).toContainText('Router 1 routes it');
});

test('devices on different networks need a router between them', async ({ page }) => {
  await addDevices(page, ['PC', 'Hub', 'PC']);
  await link(page, 'PC 1', 'Hub 1', 'straight');
  await link(page, 'Hub 1', 'PC 2', 'straight');
  await selectTool(page);
  await setClass(page, 'PC 1', 'C');
  await setClass(page, 'PC 2', 'A');
  await send(page);
  const blocked = result(page, 'Different networks, and no router between them');
  await expect(blocked).toContainText('Blocked');
  await expect(blocked).toContainText('192.168.1.0');
  await expect(blocked).toContainText('10.0.0.0');
});

test('a ping can arrive and still get no reply when the receiver cannot answer', async ({ page }) => {
  await addDevices(page, ['PC', 'Router', 'PC']);
  await link(page, 'PC 1', 'Router 1', 'crossover');
  await link(page, 'Router 1', 'PC 2', 'crossover');
  await selectTool(page);
  await setClass(page, 'PC 1', 'C');
  await setClass(page, 'PC 2', 'A');
  await enablePolicies(page, ['PC 2'], { Firewall: ['Restrict outbound traffic'] });
  await pickEnds(page, 'PC 1', 'PC 2');
  await send(page);
  const noReply = result(page, 'PC 2’s firewall blocked the reply');
  await expect(noReply).toContainText('No reply');
  await expect(noReply).toContainText('The ping reached PC 2, but the reply didn’t make it back.');
  await expect(noReply).toContainText('Turn Restrict outbound traffic off for PC 2.');
});

test('Block ping requests on the receiver drops the ping, and only the ping', async ({ page }) => {
  await addDevices(page, ['PC', 'PC']);
  await link(page, 'PC 1', 'PC 2', 'crossover');
  await selectTool(page);
  await assignIps(page, 'C');
  await enablePolicies(page, ['PC 2'], { Firewall: ['Block ping requests'] });
  await send(page);
  await expect(result(page, 'PC 2 ignored the ping')).toContainText('Blocked');
});

test('three hubs in a loop are a broadcast storm, and the result names them', async ({ page }) => {
  await addDevices(page, ['PC', 'PC', 'Hub', 'Hub', 'Hub']);
  await link(page, 'PC 1', 'Hub 1', 'straight');
  await link(page, 'PC 2', 'Hub 2', 'straight');
  await link(page, 'Hub 1', 'Hub 2', 'crossover');
  await link(page, 'Hub 2', 'Hub 3', 'crossover');
  await link(page, 'Hub 3', 'Hub 1', 'crossover');
  await selectTool(page);
  await assignIps(page, 'C');
  await send(page);
  const storm = result(page, 'Broadcast storm');
  await expect(storm).toContainText('Blocked');
  await expect(storm).toContainText('form a loop');
  await expect(storm).toContainText('Remove one link in the loop');
});

test('the sender and receiver can be swapped', async ({ page }) => {
  await addDevices(page, ['PC', 'PC']);
  const from = panel(page).getByRole('combobox', { name: 'From' });
  const to = panel(page).getByRole('combobox', { name: 'To' });
  await expect(from.locator('option:checked')).toHaveText(/PC 1/);
  await expect(to.locator('option:checked')).toHaveText(/PC 2/);
  await panel(page).getByRole('button', { name: 'Swap sender and receiver' }).click();
  await expect(from.locator('option:checked')).toHaveText(/PC 2/);
  await expect(to.locator('option:checked')).toHaveText(/PC 1/);
});

test('with fewer than two devices that can send, the panel says what to add', async ({ page }) => {
  await addDevices(page, ['Hub']);
  await expect(panel(page)).toContainText('Add at least two devices that can send and receive');
  await expect(panel(page).getByRole('button', { name: 'Send packet' })).toHaveCount(0);
});
