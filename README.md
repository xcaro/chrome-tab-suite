# Tab Suite

Manage open tabs on Chrome and Firefox Desktop from a popup, the Chrome side panel or the Firefox sidebar.

Chrome targets version 114 and later. The Firefox package requires 153.9.0 or later, the oldest version tested. See [installation](#independent-packages) and [browser checks](#checks).

## Features

### Manager

- Switch between **List** (default) and **Tree** above the tab list or in **Settings → Manager → View**. Both controls share the same saved preference.
- List groups web tabs by root domain. It groups Chrome pages by address and keeps Firefox `about:preferences` and `about:addons` separate. New Tab pages, `about:home`, `about:blank` and tabs without a URL appear under **Blank tabs**.
- Tree follows opener links within the same window, privacy mode and Firefox Container. Internal pages and blank tabs appear as separate rows. Domain and host-only filters only match web tabs.
- **Open tabs** and window totals count every tab. **3 of 5** means Manager shows 3 of the 5 tabs in the selected windows.
- Filters tabs by domain and optional URL path text.
- Closes individual tabs, whole domain groups, or the current filtered set. With a window filter, closing a group skips tabs that have left the selected windows.
- Moves a domain group or filtered set into a new window.
- Filters tabs by window. **Merge windows…** lets you choose a destination and review the source windows. Only windows with the same privacy mode can merge. Tabs that have closed or left their original window are skipped. Moved tabs keep their pinned status and leave their tab groups.
- Sort preserves pinned tabs, groups and split views. Undo checks that the tab strip still matches the sorted result. On Firefox, Move and Merge skip split-view tabs to avoid moving an unselected partner. Separate the pair first to move either tab.
- Select **Host-only tabs** for domain roots or **Blank tabs** for empty tabs and supported internal pages. Select both to see both types.

### Vault

- Saves public web tabs in a folder on the bookmarks toolbar. Private tabs are excluded.
- Uses a default folder name like `Tabs - YYYY/MM/DD`.
- Auto-fills the folder name when exactly one domain filter is active.
- Saves unfiltered tabs as `Root domain -> Subdomain -> bookmark`.
- Saves filtered tabs as a flat bookmark list.
- Cleans noisy tab titles for common sites like GitHub, LinkedIn, Instagram, X/Twitter, and YouTube.
- Options include skipping duplicate URLs, closing tabs after saving and skipping pinned tabs. Close after saving requires a successful bookmark and a fresh check that the tab is still eligible.

### Dedup

- Finds duplicates by normalized full URL and privacy mode. Firefox also checks the Container ID. The badge and both manual and automatic cleanup use the same groups.
- On Firefox, group titles include the store ID. A missing ID or a page still loading keeps the tab out of Dedup. Tab Suite does not request access to Container names, colors or cookies.
- Shows duplicate groups with expandable tab rows.
- **Close all duplicates** and Auto Dedup keep active and pinned copies. Otherwise, Newest and Oldest use the opening order recorded in the current browser session. Moving or revisiting a tab does not change its age.
- If Dedup needs the opening order but cannot determine it, for example for tabs open before installation, it leaves the group open. You can still close individual copies. The group’s **✕** closes the entire group, including active and pinned tabs.
- Filters duplicate groups by domain.
- Auto Dedup is off on first install. Enable it in Settings to check new tabs and completed page loads.
- Shows duplicate count on the extension badge.

### Recommendations

- Groups inactive tabs by last access into Review (7+ days), Stale (30+ days) and Very stale (90+ days). Active and pinned tabs are excluded.
- Choose **Priority** (default) or **Domain** above the recommended tabs or in **Settings → Recommendations → View**. Both controls share the same saved preference. Switching views keeps your selection.
- Domain combines subdomains under the same root domain as Manager. The oldest tab in each group determines the group's order and dot color.
- Can save selected tabs to Vault before closing.
- A ribbon marks public tab URLs that already have a matching bookmark.
- Inactive Google (.com, .com.vn, .co.uk), Bing, and DuckDuckGo search pages can show the tabs they opened when at least one was active more recently. Expand the list to jump to a child tab. Selection and closure apply to the parent row.
- Inactivity recommendations require a valid last-access timestamp, available on supported Firefox versions and Chrome 121 or later.

### Settings

- Choose a popup or the browser's side panel or sidebar. The toolbar button opens the selected view.
- Supports system, dark, and light themes.
- Persists auto-detect and keep-mode preferences.
- **Excluded domains** hides a domain and its subdomains from Recommendations. Add a case-sensitive path to narrow the rule. For example, `google.com/search` hides `www.google.com/search?q=tabs` and `google.com/search/images` while keeping `google.com/maps` and `google.com/searching` visible.

## Permissions

| Permission | Purpose |
|---|---|
| `tabs` | Query, focus, move, and close browser tabs |
| `bookmarks` | Save Vault folders and bookmarks |
| `storage` | Persist preferences |
| `sidePanel` | Open the Chrome side panel (Chrome only) |

Firefox uses its built-in sidebar action. Neither package requests host permissions. To include private windows, explicitly allow private browsing in the browser's extension settings. Each browser manages its own storage and sync account.

## Development

Use Node 24.14.0 and Yarn 4.19.0 for local development. The extension, tests and tools use TypeScript 6 and ES modules. Run `yarn install` to install the local tools, then `yarn check` for the full development check. All-files coverage requires Node 26.

### Independent packages

Build either target or both after installing dependencies.

| Command | Output | How to load it |
|---|---|---|
| `yarn build:chrome` | `build/chrome/` | In `chrome://extensions`, enable **Developer mode** and choose **Load unpacked**. Select `build/chrome/`. |
| `yarn build:firefox` | `build/firefox/` | In `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select `build/firefox/manifest.json`. |
| `yarn build:all` | Both directories | Load each directory in its own browser. |

Each package contains a manifest, icons, two HTML pages, one bundled stylesheet and three bundled ES modules. Both pages load `dist/popup/styles/app.css`. The package includes only the adapter for its target and omits source maps. Packaging replaces the selected output directory. Firefox removes a temporary add-on when the session ends. These packages are unsigned.

### Chrome development from the project root

Keep the same unpacked directory when updating an existing Chrome installation so it keeps its extension ID and settings. The development build writes source maps alongside the three scripts and stylesheet.

```sh
yarn install
yarn build
```

In `chrome://extensions`, enable **Developer mode** and choose **Load unpacked**. Select the project root containing `manifest.json`. If it is already loaded, keep the same directory and click **Reload**.

- `popup/app.ts` builds to `dist/popup/app.js` for both the popup and side panel.
- `popup/inactive.ts` builds to `dist/popup/inactive.js` for a displaced side panel.
- `background/index.ts` builds to `dist/background/index.js` for the Manifest V3 service worker.
- [popup/styles/app.css](popup/styles/app.css) imports styles in cascade order and builds to `dist/popup/styles/app.css`. Shared controls and Manager rules appear in several sections to keep their original precedence.

`yarn watch` rebuilds scripts and CSS, including changes to imported stylesheets. Reopen the popup or side panel to see UI changes. Reload the extension in `chrome://extensions` after changing the worker or a shared dependency. Run `yarn typecheck` separately while using watch mode.

### Architecture

```text
core/                       Pure tab, URL, window and recommendation rules
application/                Browser workflows and bookmark cache
platform/
  shared/                   Contracts, commands and preferences
  chrome/  firefox/         Target-specific adapters
background/                 Worker entry, feature handlers and reservations
popup/
  app.ts  app.html          Panel navigation and shared state
  inactive.ts  inactive.html
  commands.ts               Typed requests to the worker
  features/
    manager/                List, Tree, window filter, Sort, Merge and branches
    recommendations/        Scan, selection, list, rows and confirmation
    dedup/                  Keep mode, filters and duplicate groups
    vault/                  Save workflow and preview
    settings/               Views, theme and exclusions
  state/live-tab-refresh.ts
  ui/                       Shared DOM controls
    lists/                  Keyed rows, expandable groups and window sections
  styles/                   CSS entry and ordered imports
scripts/                    Build, package, benchmark and smoke checks
tests/                      Layer tests, integration flows and reusable helpers
```

| Directory | Responsibility |
|---|---|
| `core/` | Domain rules, filters and action plans independent of browser APIs and the DOM |
| `application/` | Shared workflows that check the live tabs and use the browser adapters |
| `platform/index.ts` | 12 public exports for both browsers |
| `platform/shared/` | Driver and command types, command protocol, preferences, session opening order and view coordination |
| `platform/chrome/` | Native Chrome API access, event subscriptions and message sender validation |
| `platform/firefox/` | Firefox API access, Container and loading state, sidebar, bookmarks and event subscriptions |
| `background/` | Service worker (Chrome) or event page (Firefox), window reservations and the Dedup queue |
| `popup/state/` | Coalesce live events, discard stale reads, invalidate bookmarks and publish snapshots |
| `popup/features/` | Each panel owns its state, rendering and dialogs |
| `popup/ui/` | Reusable controls and generic list rendering with callbacks supplied by features |

[app.ts](popup/app.ts) creates one live snapshot per view and shares a domain filter between Manager and Recommendations. Global Stats counts the duplicate groups on each published snapshot. Dedup filters those same groups with one compiled matcher per pass. The [Manager model](core/manager-model.ts) groups and sorts the visible tabs and supplies one set of window choices to Sort and Merge. A refresh of an open Merge dialog drops selections that would move unreviewed tabs.

### Adding a feature

1. Put deterministic decisions in `core/`. Keep browser calls and live target validation in `application/`. Application code must remain independent of the popup and background.
2. Create `popup/features/<name>/panel.ts` and register its initializer and render callback in [app.ts](popup/app.ts). Keep feature state and dialog code in that directory. Pass shared inputs through the app. Features cannot import one another, and shared UI cannot import features, even for types.
3. Add markup to [app.html](popup/app.html), update the typed element map and import the feature stylesheet in cascade order. For long lists, provide stable keys and a render callback. Reused buttons must act on the latest reviewed data.
4. For work that must finish after the view closes, define a typed command and register a background handler. Use the existing queue or window reservations for conflicting actions. Keep browser-specific code in the adapters.
5. Add tests under the matching layer and exercise the full flow in `tests/integration/`. Run `yarn check` and `yarn build:all` and verify the change in isolated browser profiles.

### TypeScript and imports

Use `.ts` for executable source and `.d.ts` for shared declarations. Use `import type` and `export type` for types. Keep local types beside their implementation. Check unknown input before using it and distinguish missing properties from explicit `undefined` or `null`. The [shared compiler settings](tsconfig.json) enable strict mode, checked indexed access, exact optional properties, override, switch fallthrough and unused code checks. Use erasable syntax compatible with Node and esbuild.

`tsconfig.json` defines `@application`, `@background`, `@core`, `@platform` and `@popup`. Use extensionless aliases across layers. Include the full `.ts` or `.d.ts` extension on relative imports.

```ts
import { createFilterState } from '@core/filters';
import { runCommand } from '@platform';
import type { SortUndo } from '@platform/command-types';
import { renderKeyedList } from './keyed-list.ts';
```

Import runtime services and functions from `@platform`. Use `@platform/contracts` and `@platform/command-types` only for types. Only `platform/index.ts` and the runtime modules in `platform/shared/` use `@platform/driver`.

Tab and window types live in [core/types.d.ts](core/types.d.ts). Adapters implement [contracts.d.ts](platform/shared/contracts.d.ts). Update the payload and result in [command-types.d.ts](platform/shared/command-types.d.ts) when changing a worker command. Keep the element IDs and tags in [element-types.d.ts](popup/ui/element-types.d.ts) in sync with [app.html](popup/app.html). A Node test compares both files.

Each driver reads browser APIs when a service is called or a listener is registered. The [recommendation state](popup/features/recommendations/state.ts) handles grouping, selection and confirmation without the DOM. Manager and Recommendations share [view controls](popup/ui/view-controls.ts) that synchronize their switches with Settings.

### Action boundaries

- The view captures filters or reviewed targets when the user acts. The worker rechecks live tabs before applying the action. Manager group closure uses the selected windows. Merge follows tab IDs in the original windows, while moving a selection also checks its URLs.
- Sort, Undo, Merge and Manager moves reserve the windows they change. Manual and automatic Dedup passes share a queue and read live tabs after the previous pass completes.
- Closing a popup during a Vault save or window move leaves the worker in charge of finishing it. Progress belongs to the initiating view. Pending work is held in memory and does not survive a browser restart or extension reload.
- Manager and Recommendations share a cache per view. It issues at most 64 simultaneous bookmark searches, skips private pages and drops queued URLs when they leave the snapshot. Vault limits concurrent bookmark writes to eight.

### Checks

Run `yarn check` to typecheck all six projects, lint, check formatting, build Chrome and run the Node tests. All checks run locally. `yarn typecheck` runs the compiler checks without emitting files.

| Command | TypeScript project | Scope |
|---|---|---|
| `yarn typecheck:shared` | [tsconfig.json](tsconfig.json) | Shared extension code and the [driver declarations](platform/shared/driver.d.ts), without browser globals |
| `yarn typecheck:chrome` | [tsconfig.chrome.json](tsconfig.chrome.json) | Chrome adapter and Chrome API types, plus the tools check |
| `yarn typecheck:firefox` | [tsconfig.firefox.json](tsconfig.firefox.json) | Firefox adapter and WebExtensions types, plus the tools check |
| `yarn typecheck:tools` | [scripts/tsconfig.json](scripts/tsconfig.json) | Node, build configuration, packaging and loader registration |
| `yarn typecheck:tests` | [tsconfig.tests.json](tsconfig.tests.json) | Node tests and benchmark with DOM, ES2024 and the shared driver contract |
| `yarn typecheck:smoke` | [tsconfig.smoke.json](tsconfig.smoke.json) | Chrome smoke test with Node, Chrome API types and Playwright Core |

`yarn lint` uses [type-aware ESLint rules](eslint.config.ts) for unsafe values, promises and type imports. `yarn lint:fix` applies available fixes. `yarn format:check` checks TypeScript and configuration files. `yarn format` applies [Prettier](.prettierrc) with two spaces, single quotes, semicolons, trailing commas and a print width of 110. Generated files, dependencies and the vendored [Public Suffix List](core/data/public-suffix-rules.ts) are excluded from formatting.

`yarn test` checks all six projects, builds Chrome and runs the Node test runner with `tsx`. Tests are discovered recursively under `tests/{core,application,background,platform,popup,integration}/`. Shared fixtures live in `tests/helpers/`. The [boundary tests](tests/platform/platform-boundaries.test.ts) check the 12 public exports, 11 worker commands, aliases, dependency direction, browser globals and bundle inputs. They resolve imports for all three extension configurations and reject cycles with and without type edges. A [separate check](tests/core/no-dom.test.ts) compiles core without DOM or extension declarations. [A1–A5](tests/helpers/adapter-contracts.ts) exercise both adapters with mocks. The Firefox suite registers its own target before loading the platform in its isolated test process.

To run one file after a build, use `yarn node --import ./scripts/register-chrome.ts --test tests/core/filters.test.ts`. For all-files coverage, use Node 26 with `yarn test:coverage`. This includes executable TypeScript under `application/`, `background/`, `core/`, `platform/` and `popup/`, including unvisited files, and excludes `.d.ts`. Check the patterns in [package.json](package.json) when adding a new source directory.

```sh
yarn check
yarn benchmark
```

The optional browser checks launch Chrome for Testing in a fresh temporary profile. `yarn install` provides Playwright Core 1.58.2. Install its matching browser once with the first command below. The [smoke test](scripts/chrome-smoke.ts) exercises two-window side panel handoff, popup mode, Sort and Undo with a changed strip, Dedup, Vault, tab moves and Merge with a pin and a departing tab. It pauses real bookmark and move requests, closes the popup and checks that the worker finishes. A second Vault save checks that progress stays with the initiating popup.

```sh
yarn playwright-core install chromium
yarn test:chrome
yarn test:chrome --headed
yarn build:chrome
yarn test:chrome --headed build/chrome
yarn benchmark:chrome
```

Use `--headed` to check that a displaced panel waits for its window to regain focus. Headless Chrome can report both windows as focused at once. The smoke test opens the configured popup through `chrome.action.openPopup()`. Also switch to popup in Settings and click the pinned toolbar icon. Confirm that Manager and Settings respond.

For Firefox, use disposable tabs and bookmarks in separate temporary ESR and Stable profiles. Check the sidebar and popup, switch panels, change the theme, reload and verify the saved preferences. Check that private tabs and different Containers stay separate. Use the temporary installation above or point `web-ext` at each executable.

```sh
yarn build:firefox
yarn dlx web-ext@10.10.0 lint --source-dir build/firefox
yarn dlx web-ext@10.10.0 run --source-dir build/firefox --firefox /path/to/firefox
```

For a before-and-after comparison, run `yarn node scripts/chrome-smoke.ts /path/to/checkout` for each unpacked extension after building it. This runs the same flows with the popup left open.

`yarn benchmark:chrome` also builds the bookmark cache as a standalone module for the benchmark. For a separate checkout, run `yarn build --benchmark` there before passing `--benchmark` to the smoke script. It measures Chrome bookmark lookups with 100, 500 and 1,000 synthetic URLs and a 10% hit rate. Each size reports the median of seven runs after a warm-up and checks that a second pass performs no additional searches.

`yarn benchmark` measures cold and warm Manager rendering in a simulated DOM and checks bookmark concurrency and reuse. It also compares Dedup and Manager model results on 100, 1,000 and 5,000 tabs. The comparison reproduces the previous repeated grouping, filter compilation and window scans using the same inputs as the optimized path. It asserts equal outputs, alternates execution order and reports median milliseconds over 15 measured runs after three warm-ups. Compare runs on the same machine under similar load.
