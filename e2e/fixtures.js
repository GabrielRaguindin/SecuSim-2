import { test as base, expect } from '@playwright/test';

/** Every first-use hint, so none of them floats over a control while a spec is working. */
export const ALL_HINTS = ['edit', 'link', 'cable', 'move', 'multi'];

/**
 * The test every spec in this folder uses (smoke.spec.js and toolbar.spec.js use the plain one).
 * It adds two guards, both on by default:
 *  - the first-use hints are switched off (specs about the hints turn them back on with `showHints`)
 *  - a spec fails if the page throws an uncaught error or logs console.error, which also catches hydration mismatches
 */
export const test = base.extend({
  showHints: [false, { option: true }],
  page: async ({ page, showHints }, use) => {
    const problems = [];
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(`console.error: ${message.text()}`);
    });
    if (!showHints) {
      await page.addInitScript((ids) => {
        try { window.localStorage.setItem('secusim:v2:hints', JSON.stringify(ids)); } catch { /* storage blocked */ }
      }, ALL_HINTS);
    }
    await use(page);
    expect(problems, 'the page should not throw or log errors').toEqual([]);
  },
});

export { expect };
