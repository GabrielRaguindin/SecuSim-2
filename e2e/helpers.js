import { expect } from '@playwright/test';

/** Opens the sandbox and waits until React has hydrated, so the first click is never lost. */
export async function openSandbox(page) {
  await page.goto('/sandbox');
  await expect(page.locator('[data-ready="true"]')).toBeVisible();
}

/** A device on the canvas, found by its name ("PC 1"). Its accessible label also carries the address and policy count. */
export const device = (page, name) => page.getByRole('button', { name: new RegExp(`^${name}(,|$)`) });

/** Taps a dock tile: "PC", "Router", "Switch", "Hub", "Server" or "Modem". */
export async function addDevice(page, type) {
  await page.getByRole('button', { name: `Add ${type}`, exact: true }).click();
}

/** Adds devices in order, and waits for each name to appear: ['Router', 'PC', 'PC'] gives Router 1, PC 1, PC 2. */
export async function addDevices(page, types) {
  const seen = {};
  for (const type of types) {
    seen[type] = (seen[type] ?? 0) + 1;
    await addDevice(page, type);
    await expect(device(page, `${type} ${seen[type]}`)).toBeVisible();
  }
}

export async function chooseCable(page, cable) {
  const name = cable === 'crossover' ? 'Crossover' : 'Straight';
  const button = page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name, exact: true });
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

/**
 * Links devices with the Link tool, from the keyboard: Enter on the first device, then Enter on the second.
 * (Clicking would work on a desktop, but on a phone-sized canvas the zoom buttons can sit on top of a device.)
 * Leaves the Link tool selected. Pass a cable to choose it first.
 */
export async function link(page, from, to, cable) {
  const tool = page.getByRole('button', { name: 'Link devices', exact: true });
  if ((await tool.getAttribute('aria-pressed')) !== 'true') await tool.click();
  if (cable) await chooseCable(page, cable);
  await device(page, from).focus();
  await page.keyboard.press('Enter');
  await device(page, to).focus();
  await page.keyboard.press('Enter');
}

export async function selectTool(page) {
  await page.getByRole('button', { name: 'Select and move', exact: true }).click();
}

/** Gives every device an address from a class, through the lightning menu. */
export async function assignIps(page, cls) {
  await page.getByRole('button', { name: 'Assign IP addresses' }).click();
  await page.getByRole('menuitem', { name: new RegExp(`^Class ${cls}`) }).click();
}

/** Selects devices from the keyboard (Space, and Shift+Space to add), which never depends on what floats over the canvas. */
export async function selectDevices(page, names) {
  for (const [i, name] of names.entries()) {
    await device(page, name).focus();
    await page.keyboard.press(i === 0 ? 'Space' : 'Shift+Space');
  }
}

/** Opens the device editor on the current selection (the E shortcut). */
export async function openEditorOnSelection(page) {
  await page.keyboard.press('e');
  await expect(page.getByRole('dialog')).toBeVisible();
}

/** Opens one policy category in the editor, then turns a policy on (or checks it is already in that state). */
export async function setPolicy(page, category, policy, on = true) {
  const head = page.getByRole('button', { name: new RegExp(`^${category}`) });
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  const toggle = page.getByRole('switch', { name: policy, exact: true });
  const wanted = on ? 'true' : 'false';
  if ((await toggle.getAttribute('aria-checked')) !== wanted) await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', wanted);
}

export async function closeEditor(page) {
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

/** Turns policies on for whatever is selected, in one editor session. `by` maps a category to its policies. */
export async function enablePoliciesOnSelection(page, by) {
  await openEditorOnSelection(page);
  for (const [category, policies] of Object.entries(by)) {
    for (const policy of policies) await setPolicy(page, category, policy);
  }
  await closeEditor(page);
}

/** Selects the named devices from the keyboard, then turns the policies on for all of them at once. */
export async function enablePolicies(page, names, by) {
  await selectDevices(page, names);
  await enablePoliciesOnSelection(page, by);
}

/** The centre of an element on the page, for mouse gestures. */
export async function centreOf(locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('element has no box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A click on the empty background, which lets go of the selection (and hides the floating Edit bar). */
export async function deselect(page) {
  const box = await page.getByRole('group', { name: 'Network canvas' }).boundingBox();
  await page.mouse.click(box.x + 60, box.y + box.height * 0.45);
}

/** Opens a device's editor from the keyboard: focus it, press Enter. */
export async function editDevice(page, name) {
  await device(page, name).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: `Edit ${name}` })).toBeVisible();
}

/** Configures a PC's physical adapter before building a multi-link topology. */
export async function configurePcHardware(page, name, hardware, ports = 3) {
  await editDevice(page, name);
  const dialog = page.getByRole('dialog', { name: `Edit ${name}` });
  await dialog.getByRole('combobox', { name: 'Network adapter' }).selectOption(hardware);
  if (hardware === 'nic') await dialog.getByRole('combobox', { name: 'NIC port count' }).selectOption(String(ports));
  await closeEditor(page);
}

/**
 * The links on the canvas. A link has no accessible role, so this one CSS selector is the only place a spec
 * depends on the canvas's markup. If a link ever gets a role or a test id, change it here.
 */
export const links = (page) => page.locator('line.sx-edge-hit');

/** The middle of the only link on the canvas, in page coordinates. Scrolls it into view first (on a phone the page may be scrolled down to the side panel). */
export async function middleOfLink(page) {
  const line = links(page);
  await line.scrollIntoViewIfNeeded();
  const box = await line.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
