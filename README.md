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
- Can save selected tabs to Vault before closing.
- A ribbon marks public tab URLs that already have a matching bookmark.
- Inactive Google (.com, .com.vn, .co.uk), Bing, and DuckDuckGo search pages can show the tabs they opened when at least one was active more recently. Expand the list to jump to a child tab. Selection and closure apply to the parent row.
- Inactivity recommendations use the last-access timestamp available in Chrome 121 and later.

### Settings

- Opens either as a side panel or popup.
- Supports system, dark, and light themes.
- Persists auto-detect and keep-mode preferences.

## Permissions

| Permission | Purpose |
|---|---|
| `tabs` | Query, focus, move, and close browser tabs |
| `bookmarks` | Save Vault folders and bookmarks |
| `storage` | Persist preferences |
| `sidePanel` | Open the extension as a Chrome side panel |

## Development

```sh
npm test
```
