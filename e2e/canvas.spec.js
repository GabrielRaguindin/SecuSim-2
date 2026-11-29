import { test, expect } from './fixtures.js';
import { addDevices, centreOf, device, openSandbox } from './helpers.js';

// Pan, zoom, fit and the two-finger pinch (Patch 2.5.2), and the side panel preference that goes with them.

const canvas = (page) => page.getByRole('group', { name: 'Network canvas' });
const zoomLevel = (page) => page.getByRole('button', { name: /^Zoom \d+ percent/ });
const zoomPercent = async (page) => Number((await zoomLevel(page).innerText()).replace('%', ''));

/** A spot on the empty background: left of the middle, clear of the toolbar, the dock and any new device. */
async function emptySpot(page) {
  const box = await canvas(page).boundingBox();
  return { x: box.x + 60, y: box.y + box.height * 0.45 };
}

test.beforeEach(async ({ page }) => {
  await openSandbox(page);
});

test('the zoom buttons and keys step the level, and the level button goes back to actual size', async ({ page }) => {
  await expect(zoomLevel(page)).toContainText('100%');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(zoomLevel(page)).toContainText('125%');
  await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
  await expect(zoomLevel(page)).toContainText('100%');

  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await zoomLevel(page).click();
  await expect(zoomLevel(page)).toContainText('100%');

  await page.keyboard.press('+');
  await expect(zoomLevel(page)).toContainText('125%');
  await page.keyboard.press('-');
  await expect(zoomLevel(page)).toContainText('100%');
  await page.keyboard.press('+');
  await page.keyboard.press('1');
  await expect(zoomLevel(page)).toContainText('100%');
});

test('zoom stops at 25% and 250%, and the buttons say so', async ({ page }) => {
  const zoomOut = page.getByRole('button', { name: 'Zoom out', exact: true });
  const zoomIn = page.getByRole('button', { name: 'Zoom in', exact: true });
  for (let i = 0; i < 8; i += 1) await page.keyboard.press('-');
  await expect(zoomLevel(page)).toContainText('25%');
  await expect(zoomOut).toBeDisabled();
  for (let i = 0; i < 14; i += 1) await page.keyboard.press('+');
  await expect(zoomLevel(page)).toContainText('250%');
  await expect(zoomIn).toBeDisabled();
});

test('the mouse wheel zooms in and out', async ({ page }) => {
  const spot = await emptySpot(page);
  await page.mouse.move(spot.x, spot.y);
  await page.mouse.wheel(0, -300);
  await expect.poll(() => zoomPercent(page)).toBeGreaterThan(100);
  // One wheel step changes the zoom by at most a quarter, so it takes two steps out to get below actual size.
  await page.mouse.wheel(0, 600);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => zoomPercent(page)).toBeLessThan(100);
});

test('zooming makes devices bigger on screen, around the middle of the canvas', async ({ page }) => {
  await addDevices(page, ['PC']);
  const before = await device(page, 'PC 1').boundingBox();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect.poll(async () => (await device(page, 'PC 1').boundingBox()).width).toBeGreaterThan(before.width * 1.2);
});

test('dragging the empty background pans every device with it', async ({ page }) => {
  await addDevices(page, ['PC', 'PC']);
  const before = await device(page, 'PC 1').boundingBox();
  const start = await emptySpot(page);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 90, start.y + 40, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => {
    const after = await device(page, 'PC 1').boundingBox();
    return [Math.round(after.x - before.x), Math.round(after.y - before.y)];
  }).toEqual([90, 40]);
});

test('a click on the empty background lets go of the selection', async ({ page }) => {
  await addDevices(page, ['PC']);
  await expect(device(page, 'PC 1')).toHaveAttribute('aria-label', /selected/);
  const spot = await emptySpot(page);
  await page.mouse.click(spot.x, spot.y);
  await expect(device(page, 'PC 1')).not.toHaveAttribute('aria-label', /selected/);
});

test('Fit brings every device back into view after wandering off', async ({ page }) => {
  await addDevices(page, ['PC', 'PC', 'PC']);
  const start = await emptySpot(page);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 260, start.y + 120, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press('0');

  const area = await canvas(page).boundingBox();
  for (const name of ['PC 1', 'PC 2', 'PC 3']) {
    await expect.poll(async () => {
      const box = await device(page, name).boundingBox();
      return box.x >= area.x && box.y >= area.y && box.x + box.width <= area.x + area.width && box.y + box.height <= area.y + area.height;
    }, { message: `${name} is inside the canvas` }).toBe(true);
  }
});

test('the Fit button does the same as the 0 key', async ({ page }) => {
  await addDevices(page, ['PC', 'PC']);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(zoomLevel(page)).toContainText('125%');
  await page.getByRole('group', { name: 'Zoom' }).getByRole('button', { name: /^(Fit|Show every device)/ }).click();
  await expect.poll(() => zoomPercent(page)).toBeLessThanOrEqual(100);
});

test('hiding the side panel is remembered across a reload', async ({ page }) => {
  await page.getByRole('button', { name: 'Hide panel', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Show panel', exact: true })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Details' })).toBeHidden();
  await page.reload();
  await expect(page.locator('[data-ready="true"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show panel', exact: true })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Details' })).toBeHidden();
  await page.keyboard.press('p');
  await expect(page.getByRole('button', { name: 'Hide panel', exact: true })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Details' })).toBeVisible();
});

test.describe('touch gestures', () => {
  test.use({ hasTouch: true });

  /** Sends real touch events through the Chrome DevTools protocol. */
  async function touchPad(page) {
    const client = await page.context().newCDPSession(page);
    return (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
  }

  test('a two-finger pinch zooms in', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Real touch events are sent through the Chrome DevTools protocol.');
    // No devices on the canvas, so no finger can land on one: a finger on a device would drag it instead.
    const touch = await touchPad(page);
    const spot = await emptySpot(page);
    const c = { x: spot.x + 70, y: spot.y };
    await touch('touchStart', [{ x: c.x - 30, y: c.y, id: 1 }, { x: c.x + 30, y: c.y, id: 2 }]);
    for (let step = 1; step <= 8; step += 1) {
      await touch('touchMove', [{ x: c.x - 30 - step * 8, y: c.y, id: 1 }, { x: c.x + 30 + step * 8, y: c.y, id: 2 }]);
    }
    await touch('touchEnd', []);
    await expect.poll(() => zoomPercent(page)).toBeGreaterThan(150);
  });

  test('one finger on the background pans', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Real touch events are sent through the Chrome DevTools protocol.');
    await addDevices(page, ['PC']);
    const spot = await emptySpot(page);
    // A click on the background lets go of the new device, so its floating Edit bar can't be under the finger.
    await page.mouse.click(spot.x, spot.y);
    await expect(device(page, 'PC 1')).not.toHaveAttribute('aria-label', /selected/);
    const before = await device(page, 'PC 1').boundingBox();
    const touch = await touchPad(page);
    await touch('touchStart', [{ x: spot.x, y: spot.y, id: 1 }]);
    for (let step = 1; step <= 6; step += 1) await touch('touchMove', [{ x: spot.x + step * 10, y: spot.y + step * 5, id: 1 }]);
    await touch('touchEnd', []);
    await expect.poll(async () => {
      const after = await device(page, 'PC 1').boundingBox();
      return [Math.round(after.x - before.x), Math.round(after.y - before.y)];
    }).toEqual([60, 30]);
  });
});
