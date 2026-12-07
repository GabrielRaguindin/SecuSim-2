import { test, expect } from './fixtures.js';
import {
  addDevices, closeEditor, deselect, device, editDevice, link, links, middleOfLink, openSandbox, selectDevices, selectTool, setPolicy,
} from './helpers.js';

// The device editor (Patch 2.5.1): name, address, policies, several devices at once, and the link popover.

const editor = (page) => page.getByRole('dialog');
const nameField = (page) => editor(page).getByRole('textbox', { name: 'Device name' });
const addressField = (page) => editor(page).getByRole('textbox', { name: 'IP address' });

test.beforeEach(async ({ page }) => {
  await openSandbox(page);
});

test.describe('device editor', () => {
  test('double-clicking a device opens its editor, and Done closes it', async ({ page }) => {
    await addDevices(page, ['PC']);
    await device(page, 'PC 1').dblclick();
    await expect(page.getByRole('dialog', { name: 'Edit PC 1' })).toBeVisible();
    await expect(nameField(page)).toHaveValue('PC 1');
    await closeEditor(page);
  });

  test('a device can be renamed, and the new name shows on the canvas', async ({ page }) => {
    await addDevices(page, ['PC']);
    await editDevice(page, 'PC 1');
    await nameField(page).fill('Front desk');
    await nameField(page).press('Enter');
    await expect(editor(page).getByRole('alert')).toHaveCount(0);
    await closeEditor(page);
    await expect(device(page, 'Front desk')).toBeVisible();
    await expect(device(page, 'PC 1')).toHaveCount(0);
  });

  test('a name that another device already has is refused with a reason, and Escape puts the old name back', async ({ page }) => {
    await addDevices(page, ['PC', 'PC']);
    await editDevice(page, 'PC 1');
    await nameField(page).fill('pc 2');
    await nameField(page).press('Enter');
    await expect(editor(page).getByRole('alert')).toContainText('PC 2 is already the name of another device.');
    await expect(nameField(page)).toHaveAttribute('aria-invalid', 'true');

    await nameField(page).press('Escape');
    await expect(nameField(page)).toHaveValue('PC 1');
    await expect(editor(page).getByRole('alert')).toHaveCount(0);
    await expect(editor(page)).toBeVisible(); // the first Escape only undoes the typing
    await editor(page).press('Escape');
    await expect(editor(page)).toBeHidden(); // with nothing to undo, Escape closes the editor
  });

  test('an empty name is refused', async ({ page }) => {
    await addDevices(page, ['PC']);
    await editDevice(page, 'PC 1');
    await nameField(page).fill('   ');
    await nameField(page).press('Enter');
    await expect(editor(page).getByRole('alert')).toContainText('Give the device a name.');
  });

  test('an IP address is checked, with a reason for every refusal', async ({ page }) => {
    await addDevices(page, ['PC', 'PC']);
    await editDevice(page, 'PC 1');

    await addressField(page).fill('not an address');
    await addressField(page).press('Enter');
    await expect(editor(page).getByRole('alert')).toContainText('Use four numbers from 0 to 255');

    await addressField(page).fill('192.168.1.0');
    await addressField(page).press('Enter');
    await expect(editor(page).getByRole('alert')).toContainText('network address');

    await addressField(page).fill('192.168.1.255');
    await addressField(page).press('Enter');
    await expect(editor(page).getByRole('alert')).toContainText('broadcast address');

    await addressField(page).fill('127.0.0.1');
    await addressField(page).press('Enter');
    await expect(editor(page).getByRole('alert')).toContainText('loopback');

    await addressField(page).fill('192.168.1.10');
    await addressField(page).press('Enter');
    await expect(editor(page).getByRole('alert')).toHaveCount(0);
    await expect(editor(page)).toContainText('Class C, private, 192.168.1.0/24');
    await closeEditor(page);
    await expect(device(page, 'PC 1')).toHaveAttribute('aria-label', /192\.168\.1\.10/);

    await editDevice(page, 'PC 2');
    await addressField(page).fill('192.168.1.10');
    await addressField(page).press('Enter');
    await expect(editor(page).getByRole('alert')).toContainText('192.168.1.10 is already used by PC 1.');
  });

  test('the class chips give the next free address in that class', async ({ page }) => {
    await addDevices(page, ['PC', 'PC']);
    await editDevice(page, 'PC 1');
    await editor(page).getByRole('button', { name: /^Class A/ }).click();
    await expect(addressField(page)).toHaveValue('10.0.0.1');
    await expect(editor(page).getByRole('button', { name: /^Class A/ })).toHaveAttribute('aria-pressed', 'true');
    await editor(page).getByRole('button', { name: /^Class B/ }).click();
    await expect(addressField(page)).toHaveValue('172.16.0.1');
    await closeEditor(page);

    await editDevice(page, 'PC 2');
    await editor(page).getByRole('button', { name: /^Class B/ }).click();
    await expect(addressField(page)).toHaveValue('172.16.0.2');
  });

  test('policies are grouped in four categories, one open at a time, each with a count', async ({ page }) => {
    await addDevices(page, ['PC']);
    await editDevice(page, 'PC 1');
    for (const category of ['Access control', 'Quality of service', 'Firewall', 'Encryption']) {
      await expect(editor(page).getByRole('button', { name: new RegExp(`^${category} 0 of 4 on`) })).toBeVisible();
    }
    await setPolicy(page, 'Firewall', 'Block ping requests');
    await expect(editor(page).getByRole('button', { name: /^Firewall 1 of 4 on/ })).toBeVisible();

    await editor(page).getByRole('button', { name: /^Encryption/ }).click();
    await expect(editor(page).getByRole('button', { name: /^Firewall/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(editor(page).getByRole('switch', { name: 'Enable data encryption' })).toBeVisible();
    await closeEditor(page);
    await expect(device(page, 'PC 1')).toHaveAttribute('aria-label', /1 policies/);
  });

  test('every change is one undo step, even after the editor is closed', async ({ page }) => {
    await addDevices(page, ['PC']);
    await editDevice(page, 'PC 1');
    await setPolicy(page, 'Access control', 'SSH access');
    await closeEditor(page);
    await expect(device(page, 'PC 1')).toHaveAttribute('aria-label', /1 policies/);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(device(page, 'PC 1')).not.toHaveAttribute('aria-label', /policies/);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(device(page, 'PC 1')).toHaveAttribute('aria-label', /1 policies/);
  });

  test('PC-only hardware controls expand ports and are absent from non-PC editors', async ({ page }) => {
    await addDevices(page, ['PC', 'Router']);
    await editDevice(page, 'PC 1');
    const hardware = editor(page).getByRole('combobox', { name: 'Network adapter' });
    await expect(hardware).toHaveValue('default');
    await expect(editor(page).getByRole('switch', { name: 'IP Forwarding' })).toHaveAttribute('aria-checked', 'false');
    await hardware.selectOption('ethernet-usb');
    await expect(editor(page)).toContainText('0 of 2 physical ports are in use.');
    await editor(page).getByRole('switch', { name: 'IP Forwarding' }).click();
    await expect(editor(page).getByRole('switch', { name: 'IP Forwarding' })).toHaveAttribute('aria-checked', 'true');
    await editor(page).getByRole('combobox', { name: 'Network adapter' }).selectOption('nic');
    const nicPorts = editor(page).getByRole('combobox', { name: 'NIC port count' });
    await expect(nicPorts.locator('option')).toHaveCount(4);
    await nicPorts.selectOption('4');
    await closeEditor(page);
    await expect(device(page, 'PC 1')).toHaveAttribute('aria-label', /4 physical ports/);

    await editDevice(page, 'Router 1');
    await expect(editor(page).getByRole('combobox', { name: 'Network adapter' })).toHaveCount(0);
    await expect(editor(page).getByRole('switch', { name: 'IP Forwarding' })).toHaveCount(0);
    await closeEditor(page);
  });

  test('PC links respect the selected physical port count and prevent unsafe reductions', async ({ page }) => {
    await addDevices(page, ['PC', 'PC', 'PC']);

    // A default PC has one physical port, so its second link is rejected.
    await link(page, 'PC 1', 'PC 2', 'crossover');
    await link(page, 'PC 1', 'PC 3', 'crossover');
    await expect(page.getByRole('status').filter({ hasText: 'used all 1 physical port' })).toBeVisible();
    await selectTool(page);

    // Upgrade the adapter, then establish the second physical connection.
    await editDevice(page, 'PC 1');
    await editor(page).getByRole('combobox', { name: 'Network adapter' }).selectOption('ethernet-usb');
    await closeEditor(page);
    await link(page, 'PC 1', 'PC 3', 'crossover');
    await selectTool(page);

    // With both ports occupied, reducing to the one-port adapter must be unavailable.
    await editDevice(page, 'PC 1');
    const hardware = editor(page).getByRole('combobox', { name: 'Network adapter' });
    await expect(hardware.locator('option[value="default"]')).toBeDisabled();
    await closeEditor(page);
    await expect(device(page, 'PC 1')).toHaveAttribute('aria-label', /2 physical ports/);
  });

  test('a hub is a Layer 1 device: no address and no policies', async ({ page }) => {
    await addDevices(page, ['Hub']);
    await editDevice(page, 'Hub 1');
    await expect(editor(page)).toContainText('Layer 1 Device');
    await expect(addressField(page)).toHaveCount(0);
    await expect(editor(page).getByRole('button', { name: /^Firewall/ })).toHaveCount(0);
    await closeEditor(page);
    await expect(device(page, 'Hub 1')).toHaveAttribute('aria-label', /no IP address or policies \(Layer 1\)/);
  });

  test('several devices open one editor, and a toggle applies to all of them', async ({ page }) => {
    await addDevices(page, ['PC', 'PC', 'Hub']);
    await selectDevices(page, ['PC 1', 'PC 2', 'Hub 1']);
    await page.keyboard.press('e');
    await expect(page.getByRole('dialog', { name: 'Edit 3 devices' })).toBeVisible();
    await expect(editor(page)).toContainText('Hubs are skipped');
    await expect(addressField(page)).toHaveCount(0);
    await setPolicy(page, 'Firewall', 'Allow web traffic');
    await closeEditor(page);
    await expect(device(page, 'PC 1')).toHaveAttribute('aria-label', /1 policies/);
    await expect(device(page, 'PC 2')).toHaveAttribute('aria-label', /1 policies/);
    await expect(device(page, 'Hub 1')).not.toHaveAttribute('aria-label', /\d+ policies/); // the hub is skipped
  });

  test('every opening starts clean: an error on one device never follows you to the next', async ({ page }) => {
    await addDevices(page, ['PC', 'PC']);
    await editDevice(page, 'PC 1');
    await nameField(page).fill('PC 2');
    await nameField(page).press('Enter');
    await expect(editor(page).getByRole('alert')).toBeVisible();
    await editor(page).getByRole('button', { name: 'Close' }).click();
    await expect(editor(page)).toBeHidden();

    await editDevice(page, 'PC 2');
    await expect(nameField(page)).toHaveValue('PC 2');
    await expect(editor(page).getByRole('alert')).toHaveCount(0);
    await closeEditor(page);
    await expect(device(page, 'PC 1')).toBeVisible();
  });

  test('Remove device deletes it, and the toast offers Undo', async ({ page }) => {
    await addDevices(page, ['PC', 'PC']);
    await editDevice(page, 'PC 2');
    await editor(page).getByRole('button', { name: 'Remove device' }).click();
    await expect(editor(page)).toBeHidden();
    await expect(device(page, 'PC 2')).toHaveCount(0);
    await page.getByRole('status').filter({ hasText: 'Removed 1 device' }).getByRole('button', { name: 'Undo' }).click();
    await expect(device(page, 'PC 2')).toBeVisible();
  });

  test('the Edit bar beside a selected device opens the editor', async ({ page }) => {
    await addDevices(page, ['PC']);
    await page.getByRole('toolbar', { name: 'Selected device' }).getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('dialog', { name: 'Edit PC 1' })).toBeVisible();
  });
});

test.describe('link popover', () => {
  /** PC 1 and PC 2 joined with the wrong cable (straight-through), with nothing left selected. */
  async function wrongCableLink(page) {
    await addDevices(page, ['PC', 'PC']);
    await link(page, 'PC 1', 'PC 2', 'straight');
    await selectTool(page);
    await deselect(page);
    await expect(links(page)).toHaveCount(1);
  }
  const popover = (page) => page.getByRole('dialog', { name: 'Link between PC 1 and PC 2' });

  test('double-clicking a link says who it joins and whether its cable is right', async ({ page }) => {
    await wrongCableLink(page);
    const mid = await middleOfLink(page);
    await page.mouse.dblclick(mid.x, mid.y);
    await expect(popover(page)).toBeVisible();
    await expect(popover(page)).toContainText('PC 1 to PC 2');
    await expect(popover(page)).toContainText('Wrong cable. This link needs crossover.');

    await popover(page).getByRole('tab', { name: 'Crossover' }).click();
    await expect(popover(page)).toContainText('Right cable.');
    await expect(popover(page)).not.toContainText('Wrong cable');
  });

  test('selecting a link and pressing E opens the same popover, and Escape closes it', async ({ page }) => {
    await wrongCableLink(page);
    const mid = await middleOfLink(page);
    await page.mouse.click(mid.x, mid.y);
    await expect(page.getByRole('toolbar', { name: 'Selected link' })).toBeVisible();
    await page.keyboard.press('e');
    await expect(popover(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popover(page)).toBeHidden();
  });

  test('Remove link deletes the link, and the toast offers Undo', async ({ page }) => {
    await wrongCableLink(page);
    const mid = await middleOfLink(page);
    await page.mouse.dblclick(mid.x, mid.y);
    await popover(page).getByRole('button', { name: 'Remove link' }).click();
    await expect(popover(page)).toBeHidden();
    await expect(links(page)).toHaveCount(0);
    await page.getByRole('status').filter({ hasText: 'Link removed' }).getByRole('button', { name: 'Undo' }).click();
    await expect(links(page)).toHaveCount(1);
  });

  test('a link between the same two devices can only be made once', async ({ page }) => {
    await wrongCableLink(page);
    await link(page, 'PC 1', 'PC 2', 'crossover');
    await expect(page.getByRole('status').filter({ hasText: 'already linked' })).toBeVisible();
    await expect(links(page)).toHaveCount(1);
  });
});
