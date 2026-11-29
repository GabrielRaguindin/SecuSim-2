# End-to-end testing (Playwright)

> **Evidence tags:** **[V]** verified by running it · **[R]** verified by reading the code · **[U]** unverified.
> The smoke tests pass against the production build on the project owner's machine, and the GitHub Actions workflow ran green on its first push [V, reported by the owner]. Where this page describes a file, the file in the repository is the source of truth.

Unit tests check the logic in `lib/`. End-to-end (e2e) tests open the real built app in a browser and do what a user does. Both are needed: a unit test cannot tell you that a button is covered by a hint, and an e2e test is a slow way to check an IP rule.

## What lives where

```
playwright.config.js        Root. Browsers, base URL, retries, and how the server starts
e2e/                        Playwright specs, named *.spec.js
  fixtures.js               The `test` every spec uses: hints off, and a spec fails on any page error
  helpers.js                Shared steps: open the sandbox, add and link devices, edit policies, and so on
  smoke.spec.js             Three smoke tests
  toolbar.spec.js           Toolbar captions and layout at four widths (Patch 2.5.3)
  canvas.spec.js            Pan, zoom, fit, pinch, and the side panel preference
  editor.spec.js            The device editor and the link popover
  packets.spec.js           Sending packets: delivered, answered, blocked, and the fixes
  scenarios.spec.js         The three built-in scenarios, built through the UI and saved
  custom-scenarios.spec.js  Building, refusing, saving, managing and playing custom scenarios
  results.spec.js           The Results page, and the PDF download
tests/                      Unit tests, named *.test.js, run by `node --test`
.github/workflows/e2e.yml   CI: unit tests, then e2e tests, on push and pull request
playwright-report/          Generated HTML report (git-ignored)
test-results/               Generated traces and failure screenshots (git-ignored)
```

The two suites never pick up each other's files. `node --test` matches `*.test.js`, and Playwright's `testDir` is `./e2e` with `*.spec.js` files.

## Commands

| Command | What it does |
|---|---|
| `npm test` | Unit tests only. Unchanged by Playwright |
| `npm run test:e2e` | Builds the app, starts it on port 3100, runs every spec, writes the HTML report |
| `npm run test:e2e:ui` | Opens Playwright's interactive UI for picking and watching tests |
| `npm run test:e2e:headed` | Runs with a visible browser window |
| `npm run test:e2e:report` | Opens the last HTML report. It needs a finished run first |

Useful flags, passed after `--`:

```sh
npm run test:e2e -- --project=chromium        # one browser project only
npm run test:e2e -- e2e/smoke.spec.js         # one file
npm run test:e2e -- -g "device can be added"  # tests whose name matches
npm run test:e2e -- --debug                   # step through with the inspector
```

## How the config works

- **Production server, not dev.** The config builds the app and runs `next start` on **port 3100**, so tests run against what users get and never collide with `npm run dev` on 3000. `next dev` compiles routes on first visit, which makes tests slow and flaky.
- **`baseURL`** is `http://localhost:3100`, so specs use `page.goto('/sandbox')`.
- **Reusing a server.** Locally, a server already running on 3100 is reused. On CI a fresh one is always started.
- **CI behaviour.** One worker, two retries, and `forbidOnly` so a stray `test.only` fails the build.
- **Reports.** The terminal gets the `list` output and an HTML report is always written without auto-opening. On CI the GitHub reporter is used as well.
- **Failures** keep a screenshot, and a trace on the first retry. Open a trace with `npx playwright show-trace test-results/<folder>/trace.zip`.
- **Projects.** `chromium` (desktop) and, if kept in your config, a phone project. Check `playwright.config.js` for the exact list [U].

Do not run `npm run dev` while the e2e build runs. Both write to `.next`.

## The specs

| Spec | Tests | What it protects |
|---|---|---|
| `smoke.spec.js` | 3 | The build starts, the home, sandbox and scenario routes render, a device can be added, a brief opens |
| `toolbar.spec.js` | 7 | Captions on the toolbar buttons, no toolbar button cut off at 1280, 412, 390 and 360px, Undo and Redo on a phone |
| `canvas.spec.js` | 11 | Zoom buttons, keys and wheel, the 25% and 250% limits, panning by dragging, deselecting by clicking, Fit, a real two-finger pinch and one-finger pan (through the Chrome DevTools protocol), and the hidden side panel surviving a reload |
| `editor.spec.js` | 17 | Opening the editor (double-click, Enter, the Edit bar), renaming and its refusals, IP validation and the class chips, the four policy categories, undo, hubs having no address or policies, several devices at once, clean state on every opening, Remove with Undo, and the link popover (cable verdict, Remove link, Escape, no duplicate links) |
| `packets.spec.js` | 10 | A ping answered across a hub, no address, wrong cable and its fix, Allow web traffic on every device, different networks with no router, a ping that arrives but gets no reply, Block ping requests, a broadcast storm, swapping ends, too few devices |
| `scenarios.spec.js` | 3 | Scenario 1 (a ring of 8 PCs), Scenario 2 (a star) and Scenario 3 (a mesh), each built through the UI, checked, finished, saved and found on the Results page |
| `custom-scenarios.spec.js` | 11 | An empty form refused with reasons, a valid scenario saved, a contradictory one refused, Save and try, Edit, Duplicate, Delete, Export then Import, a bad import file, playing a custom scenario to a saved result, an unknown id |
| `results.spec.js` | 7 (one is a known issue) | The empty page, a saved attempt and its requirements, Passed and time-ran-out labels, newest first with 30-day expiry, Delete with Undo, and a real PDF download |

That is 69 tests per browser project, 138 with the two projects. One test is marked `test.fixme` (see Known issues), so 136 run.

## Writing a spec for SecuSim

Start every spec (except the older smoke and toolbar ones) with `import { test, expect } from './fixtures.js'`. It turns the first-use hints off, and it fails a spec if the page throws an uncaught error or logs `console.error`, which also catches hydration mismatches. A spec about the hints themselves sets `test.use({ showHints: true })`. Shared steps live in `e2e/helpers.js`.

Find elements the way a user or screen reader would. The app already exposes the names you need:

| To reach | Use |
|---|---|
| A dock button | `getByRole('button', { name: 'Add PC' })` |
| A device on the canvas | `getByRole('button', { name: /^PC 1/ })`. Its label also carries the IP, policy count and selection state |
| A sheet or modal | `getByRole('dialog')` |
| A toggle | `getByRole('switch', { name: 'Allow web traffic' })` |

SecuSim-specific points to remember:

- **Storage starts empty.** Every test gets a fresh browser context, so `localStorage` (`secusim:v2:*`) is clean. To test persistence, reload within the same test.
- **Wait for hydration before clicking.** The page is server-rendered, so buttons are visible before React has attached their handlers, and an early click is silently lost. `Workbench` sets `data-ready="true"` on its root (class `sx-bench`) once it has hydrated. In any spec that clicks straight after `page.goto`, first `await expect(page.locator('[data-ready="true"]')).toBeVisible()`. The marker is on sandbox and simulator pages; other pages need no wait for navigation links. [V, applied and working, reported by the owner]
- **First-use hints** appear in fresh contexts and can cover controls. Dismiss them in the test, or seed `secusim:v2:hints` before load with `page.addInitScript` (check the stored shape in `lib/hints.js` first [U]).
- **Sheets ignore backdrop clicks for 450 ms** after opening. Click buttons inside them.
- **Exact drags.** Use `test.use({ reducedMotion: 'reduce' })` to switch off the glide after a drag, and allow a short settle after zoom keys before measuring positions.
- **Canvas gestures** (drag, pan, link, pinch) are pointer events. Use `page.mouse.move/down/up`. Devices and the dock are ordinary buttons, so `locator.click()` works for them.
- **Touch.** A real pinch needs CDP touch events in Chromium. It cannot be done with `page.mouse`.
- **Link from the keyboard.** The `link` helper uses Enter on each device, not clicks. On a phone-sized canvas the zoom buttons can sit on top of a device and swallow the click.
- **A finger on a device drags it.** A pinch must start on the empty background, and a device's invisible selection ring counts as the device. The touch specs therefore pinch on a canvas with no devices.
- **The page may be scrolled on a phone.** The side panel sits below the canvas, so clicking Send packet scrolls the page. Scroll a canvas element into view before using its coordinates (`middleOfLink` does).
- **Seeding storage.** To start a spec with saved scenarios or results, set the key in `page.addInitScript`, but only if it is empty, so a later delete is not undone by a reload.
- **Prefer state over pixels.** Assert on names, counts and visible text rather than coordinates where possible.

## Working rule

A patch that changes what a user sees or does adds or updates an `e2e/` spec for it. Before a patch is called delivered, these all pass:

1. `npm run lint`
2. `npm run build`
3. `npm test` (unit tests)
4. `npm run test:e2e`

## What is and is not protected today

**Protected by tests in the repository** [V in the development environment: every spec passed, and was repeated three times; not yet run on the owner's machine or on GitHub]:

- the build starts and the routes render
- pan, zoom, fit and the pinch, and the side panel preference
- the device editor and the link popover
- sending packets and reading the results
- custom scenarios, and all three built-in scenarios built through the UI
- the Results page and the PDF download

**Not protected** [U]:

- the PDF's look: the test checks the file and its text, not how the page looks
- Firefox and WebKit (only Chromium and a Chromium-based phone project run)
- a real phone, a screen reader, large networks (50 or more devices)
- the Library (saving and reopening a topology in the sandbox)
- the simulator's timeout, and keyboard-only use of the whole app
- the Learn pages beyond what the scenario specs pass through

**Checked that the tests can fail.** Three behaviours were deliberately broken (the zoom step, Scenario 1's file-sharing count, the wording of an answered ping), and the matching specs failed each time.

## Known issues the tests found

1. **Deleting the only saved result offers no Undo.** The page switches to the "No results yet" view, which has no toast area, so the Undo button never appears. The test is marked `test.fixme` in `results.spec.js`. Fix: render `<ToastRegion>` in that view too (`components/results/ResultsList.jsx`), then remove `.fixme`.
2. **On a phone-sized canvas, a new device can be placed under the zoom buttons.** The test works around it by linking from the keyboard. A fix would keep auto-placement clear of the zoom controls.

## Adding a browser project

In `playwright.config.js`, add to `projects`:

```js
{ name: 'firefox', use: { ...devices['Desktop Firefox'] } },
{ name: 'webkit', use: { ...devices['Desktop Safari'] } },
```

Then install the binaries (`npx playwright install --with-deps firefox webkit`) and update the install step in the CI workflow to match. Expect some failures at first. Spring curves, `backdrop-filter` and touch dragging are the likeliest to differ.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `No report found at ...playwright-report` | No run has finished yet, or the config only writes the HTML report on CI. Run `npm run test:e2e` first |
| `webServer` timeout | The build took longer than the timeout, or port 3100 is in use. Build once, then point the config command at `next start` |
| `Total: 0 tests` | The file is outside `e2e/` or is not named `*.spec.js` |
| A control cannot be clicked on the phone project | A hint or the toolbar is covering it. Check the failure screenshot |
| Errors mentioning `e2e/` from `npm test` | A spec was named `*.test.js`. Rename it to `*.spec.js` |
