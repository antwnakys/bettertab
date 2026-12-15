# BetterTab Tab Modes

**Switch between Work and Chill, and your whole set of open tabs switches with you.**

A small Chrome extension, made to go with [BetterTab](https://github.com/rahul-codes-insta/better-tab). When you switch mode, the tabs you have open are saved into the mode you're leaving, and the tabs of the mode you're going to come back, tab groups included. Monday-morning work tabs don't follow you into Sunday evening.

It works on its own too: you don't need BetterTab installed.

## Install

1. Download this repository (**Code → Download ZIP**) and unzip it somewhere it can stay, or `git clone` it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the folder that has `manifest.json` directly inside it.
4. Pin the extension: click the puzzle-piece icon in the toolbar, then the pin next to **BetterTab Tab Modes**.

Works the same in Brave (`brave://extensions`), Edge (`edge://extensions`) and other Chromium browsers.

## Using it

- **Switch mode:** click the icon and pick a mode, or press **Alt+Shift+M** to go to the next one. The badge on the icon shows the first letter of the mode you're in.
- **Add, rename, recolour or delete a mode:** click **⋯** next to it. You can have up to 8. To delete the mode you're in, switch away from it first.
- **Pinned tabs:** with **Keep pinned tabs in every mode** on (the default), pinned tabs such as music or mail stay open whatever the mode. Turn it off to make pinned tabs belong to a mode like the others.
- **Change the shortcut:** click **change** in the popup, or go to `chrome://extensions/shortcuts`.

A switch acts on the window you're in. New tab pages and blank tabs aren't saved.

## Safe by design

A switch never throws tabs away. It saves the tabs you're leaving **before** it opens or closes anything, then opens the new mode's tabs, and only then closes the old ones. If the browser stops part way, the worst case is both sets of tabs open at once.

Some pages can't be reopened by an extension, such as local files (`file://`). Those are skipped, and the popup tells you how many.

## Privacy

Everything stays in your browser (`chrome.storage.local`). There's no server, account or tracking, and the extension makes no network requests.

| Permission | Why |
| --- | --- |
| `tabs` | Read the address of each open tab so it can be saved and reopened |
| `tabGroups` | Save and restore tab groups' names, colours and whether they're collapsed |
| `storage` | Keep your modes and their tabs |

## Working on it

Plain JavaScript modules, no framework and no build step.

```
manifest.json      Chrome extension manifest (MV3)
popup.html/.css    The popup
js/core.js         Modes, saving and the switch itself (no DOM; tested)
js/background.js   Runs switches and the shortcut, updates the badge
js/popup.js        The popup's list and editing
tests/             node:test tests with a stand-in chrome API
```

Edit a file, press **↻ reload** on the extension card, and try it. Run the tests with Node 18 or newer (nothing to install):

```bash
npm test
```

## Ideas for later

- Link to BetterTab's own Chill / Work pills, so one click switches both the new tab and the tabs
- A mode per window, for people who keep work and personal windows side by side
- Switch mode automatically at set times (for example Work on weekdays 9–17)
- Undo the last switch
