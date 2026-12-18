# Tab Suite

Chrome extension for managing open tabs from one popup or side panel.

## Features

### Manager

- List groups web tabs by root domain and Chrome pages by address, such as `chrome://settings` or `chrome://history`. New Tab pages, `about:blank` and tabs without a URL appear under **Blank tabs**.
- Tree shows Chrome pages and blank tabs as separate rows in each window. Domain and host-only filters only match web tabs.
- **Open tabs** and window totals count every tab. **3 of 5** means Manager shows 3 of the 5 tabs in the selected windows.
- Filters tabs by domain and optional URL path text.
- Closes individual tabs, whole domain groups, or the current filtered set. With a window filter, closing a group skips tabs that have left the selected windows.
- Moves a domain group or filtered set into a new window.
- Filters tabs by window. **Merge windows…** lets you choose a destination and preview how many tabs will move from each selected window, including pinned tabs and New Tab pages. Each tab is checked again before moving. Tabs that have closed or left their original window are skipped. Moved tabs keep their pinned status and leave their Chrome tab groups.
- Select **Host-only tabs** for domain roots or **Blank tabs** for empty tabs and all `chrome://` pages. Select both to see both types.

### Vault

- Saves open tabs into a bookmarks folder.
- Uses a default folder name like `Tabs - YYYY/MM/DD`.
- Auto-fills the folder name when exactly one domain filter is active.
- Saves unfiltered tabs as `Root domain -> Subdomain -> bookmark`.
- Saves filtered tabs as a flat bookmark list.
- Cleans noisy tab titles for common sites like GitHub, LinkedIn, Instagram, X/Twitter, and YouTube.
- Options: skip duplicate URLs, close tabs after saving, and skip pinned tabs.

### Dedup

- Finds duplicate tabs by normalized full URL.
- Shows duplicate groups with expandable tab rows.
- **Close all duplicates** and Auto Dedup keep active and pinned copies. Otherwise, Newest and Oldest use the opening order recorded in the current browser session. Moving or revisiting a tab does not change its age.
- If Dedup needs the opening order but cannot determine it, for example for tabs open before installation, it leaves the group open. You can still close individual copies. The group’s **✕** closes the entire group, including active and pinned tabs.
- Filters duplicate groups by domain.
- Can auto-detect and close duplicates as new tabs finish loading.
- Shows duplicate count on the extension badge.

### Recommendations

- Reviews inactive tabs by last access: Review (7+ days), Stale (30+ days), and Very stale (90+ days). Active and pinned tabs are excluded.
- Choose **Settings → Recommendations → View** to group tabs by **Priority** (default) or **Domain**. Domain combines subdomains under the same root domain as Manager. The oldest tab in each group determines the group's order and dot color. Switching views keeps your selection.
- Can save selected tabs to Vault before closing.
- A ribbon marks public tab URLs that already have a matching bookmark.
- Inactive Google (.com, .com.vn, .co.uk), Bing, and DuckDuckGo search pages can show the tabs they opened when at least one was active more recently. Expand the list to jump to a child tab. Selection and closure apply to the parent row.
- Inactivity recommendations use the last-access timestamp available in Chrome 121 and later.

### Settings

- Opens either as a side panel or popup.
- Supports system, dark, and light themes.
- Persists auto-detect and keep-mode preferences.
- **Excluded domains** hides a domain and its subdomains from Recommendations. Add a case-sensitive path to narrow the rule. For example, `google.com/search` hides `www.google.com/search?q=tabs` and `google.com/search/images` while keeping `google.com/maps` and `google.com/searching` visible.

## Permissions

| Permission | Purpose |
|---|---|
| `tabs` | Query, focus, move, and close browser tabs |
| `bookmarks` | Save Vault folders and bookmarks |
| `storage` | Persist preferences |
| `sidePanel` | Open the extension as a Chrome side panel |

## Development

The extension runs directly from the project directory. It needs no build step.

| Directory | Responsibility |
|---|---|
| `core/` | Domain rules, filters and action plans independent of Chrome and the DOM |
| `application/` | Shared workflows that check the live tabs and use the browser adapters |
| `platform/chrome/` | Chrome API adapters and request, progress and reply handling |
| `background/` | Service worker listeners, window reservations and the Dedup queue |
| `popup/state/` | Live snapshots and Manager selection for each open view |
| `popup/panels/`, `popup/ui/` | Panel controllers and reusable DOM components |

### Action boundaries

- The view captures filters or reviewed targets when the user acts. The worker rechecks live tabs before applying the action. Manager group closure uses the selected windows. Merge follows tab IDs in the original windows, while moving a selection also checks its URLs.
- Sort, Undo, Merge and Manager moves reserve the windows they change. Manual and automatic Dedup passes share a queue and read live tabs after the previous pass completes.
- Closing a popup during a Vault save or window move leaves the worker in charge of finishing it. Progress belongs to the initiating view. Pending work is held in memory and does not survive a browser restart or extension reload.
- Manager and Recommendations share a cache per view. It issues at most 64 simultaneous bookmark searches, skips private pages and drops queued URLs when they leave the snapshot.

### Checks

Install the development dependencies to run TypeScript's strict checks on the extension JavaScript.

```sh
npm install
npm run typecheck
```

`tsconfig.json` enables `allowJs`, `checkJs` and `noEmit` for `core/`, `application/`, `platform/`, `background/` and `popup/`. Tests and Node scripts run separately. Chrome loads the JavaScript directly.

Use JSDoc for local types and `@import` for shared declarations. Tab and window types live in `core/types.d.ts`. When changing a worker command, update its payload and result in `platform/chrome/command-types.d.ts` so callers and handlers are checked together. Keep the IDs and tags in `popup/ui/element-types.d.ts` in sync with `popup/app.html`. A Node test compares both files.

The Node tests and Manager benchmark need no external packages. Coverage with all source files included was tested on Node 26.

```sh
npm test
npm run test:coverage
npm run benchmark
```

The optional browser checks launch Chrome for Testing in a fresh temporary profile. The smoke test exercises the native side panel and popup, Sort and Undo, Dedup, Vault, moving tabs and merging windows. It pauses real bookmark and move requests in the test worker, closes the popup, then resumes the requests.

```sh
npm install --no-save --no-package-lock playwright-core@1.58.2
npx playwright-core install chromium
npm run test:chrome
npm run benchmark:chrome
```

For a before-and-after comparison, run `node scripts/chrome-smoke.cjs /path/to/checkout` for each unpacked extension. This runs the same flows with the popup left open. Add `--benchmark` to measure bookmark lookups against Chrome using 100, 500 and 1,000 synthetic URLs with a 10% hit rate. Each size reports the median of seven runs after a warm-up and checks that a second pass performs no additional searches. The Node benchmark measures Manager rendering separately with a simulated DOM.
