# Tab Suite

Chrome extension for managing open tabs from one popup or side panel.

## Features

### Manager

- Shows open tabs grouped by root domain.
- Filters tabs by domain and optional URL path text.
- Closes individual tabs, whole domain groups, or the current filtered set.
- Moves a domain group or filtered set into a new window.
- Filters tabs by window. **Merge windows…** lets you choose a destination and preview how many tabs will move from each selected window, including pinned tabs and New Tab pages. Moved tabs keep their pinned status and leave their Chrome tab groups.
- Host-only mode shows only tabs at a domain root.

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
- Closes duplicate tabs while keeping either the newest or oldest tab.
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
