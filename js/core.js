// Tab Modes: the saved modes and the switch between them.
//
// Every function takes the `chrome` API as its first argument, so the tests can pass a stand-in.
//
// A switch never loses tabs. In order it:
//   1. saves the window's tabs into the mode you're leaving,
//   2. opens the tabs of the mode you're going to,
//   3. marks that mode as the active one,
//   4. closes the old tabs.
// If the browser stops it part way, the worst case is both sets of tabs open at once.

const KEY = 'tabModes';

/** Chrome's tab-group colours. Modes use the same names, so a mode's colour can be shown on its groups. */
export const COLORS = {
  grey: '#5f6368', blue: '#1a73e8', red: '#d93025', yellow: '#f9ab00', green: '#188038',
  pink: '#d01884', purple: '#a142f4', cyan: '#007b83', orange: '#fa903e',
};
export const MAX_MODES = 8;
export const MAX_NAME = 24;

const fresh = () => ({
  modes: [
    { id: 'work', name: 'Work', color: 'blue', tabs: [], groups: [] },
    { id: 'chill', name: 'Chill', color: 'pink', tabs: [], groups: [] },
  ],
  active: 'work',
  keepPinned: true,
});

export async function load(chrome) {
  const { [KEY]: s } = await chrome.storage.local.get(KEY);
  if (!s?.modes?.length) return fresh();
  if (!s.modes.some((m) => m.id === s.active)) s.active = s.modes[0].id;
  return s;
}
export const save = (chrome, state) => chrome.storage.local.set({ [KEY]: state });

/** New tab pages and blank tabs aren't worth saving: an empty mode gets a new tab anyway. */
export function isBlank(url) {
  return !url || url === 'about:blank' || /^(chrome|edge|brave):\/\/newtab\/?$/.test(url) || url.startsWith('chrome-search://');
}

/** What's open in a window, split into what stays (pinned tabs, if kept) and what the mode owns. */
export async function snapshot(chrome, windowId, keepPinned) {
  const tabs = await chrome.tabs.query({ windowId });
  const stays = (t) => keepPinned && t.pinned;
  const owned = tabs.filter((t) => !stays(t));

  const groups = [];
  for (const id of new Set(owned.map((t) => t.groupId).filter((g) => g >= 0))) {
    try {
      const g = await chrome.tabGroups.get(id);
      groups.push({ key: id, title: g.title || '', color: g.color, collapsed: !!g.collapsed });
    } catch { /* group closed meanwhile: its tabs are saved without it */ }
  }
  const saved = owned
    .map((t) => ({
      url: t.url || t.pendingUrl || '',
      title: t.title || '',
      pinned: !!t.pinned,
      active: !!t.active,
      group: t.groupId >= 0 ? t.groupId : null,
    }))
    .filter((t) => !isBlank(t.url));

  return { tabs: saved, groups, closeIds: owned.map((t) => t.id) };
}

/** Opens a mode's saved tabs in a window. Returns how many opened and how many couldn't be. */
export async function restore(chrome, windowId, mode) {
  let opened = 0, skipped = 0, focus = null;
  const byGroup = new Map();
  for (const t of mode.tabs || []) {
    try {
      const tab = await chrome.tabs.create({ windowId, url: t.url, pinned: t.pinned, active: false });
      opened++;
      if (t.active || focus == null) focus = tab.id;
      if (t.group != null && !t.pinned) {
        if (!byGroup.has(t.group)) byGroup.set(t.group, []);
        byGroup.get(t.group).push(tab.id);
      }
    } catch {
      skipped++; // a page the browser won't open from an extension, such as a local file
    }
  }
  for (const g of mode.groups || []) {
    const tabIds = byGroup.get(g.key);
    if (!tabIds?.length) continue;
    try {
      const id = await chrome.tabs.group({ tabIds, createProperties: { windowId } });
      await chrome.tabGroups.update(id, { title: g.title, color: g.color, collapsed: g.collapsed });
    } catch { /* the tabs are open, just not grouped */ }
  }
  if (!opened) {
    // An empty mode still needs a tab, or closing the old ones would close the window.
    focus = (await chrome.tabs.create({ windowId, active: true })).id;
  }
  try { await chrome.tabs.update(focus, { active: true }); } catch { /* closed meanwhile */ }
  return { opened, skipped };
}

/** Switches the window to another mode. */
export async function switchMode(chrome, windowId, toId) {
  const state = await load(chrome);
  const from = state.modes.find((m) => m.id === state.active);
  const to = state.modes.find((m) => m.id === toId);
  if (!to) throw new Error('That mode no longer exists.');
  if (to.id === from.id) return { changed: false, opened: 0, skipped: 0 };

  const snap = await snapshot(chrome, windowId, state.keepPinned);
  from.tabs = snap.tabs;
  from.groups = snap.groups;
  await save(chrome, state); // 1. what you're leaving is safe before anything else happens

  const result = await restore(chrome, windowId, to); // 2.

  state.active = to.id; // 3.
  state.lastSkipped = result.skipped;
  await save(chrome, state);

  if (snap.closeIds.length) await chrome.tabs.remove(snap.closeIds); // 4.
  return { changed: true, ...result };
}

/** The keyboard shortcut: the mode after the active one, round the list. */
export async function switchToNext(chrome, windowId) {
  const state = await load(chrome);
  const i = state.modes.findIndex((m) => m.id === state.active);
  return switchMode(chrome, windowId, state.modes[(i + 1) % state.modes.length].id);
}

const cleanName = (name, fallback) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) || fallback;

/** Changes to the list of modes from the popup. Pure: returns the new state, or throws a message for the person. */
export function edit(state, change) {
  const s = structuredClone(state);
  const mode = s.modes.find((m) => m.id === change.id);
  switch (change.op) {
    case 'add': {
      if (s.modes.length >= MAX_MODES) throw new Error(`You can have up to ${MAX_MODES} modes.`);
      const used = new Set(s.modes.map((m) => m.color));
      const color = COLORS[change.color] ? change.color : Object.keys(COLORS).find((c) => !used.has(c)) || 'grey';
      s.modes.push({
        id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name: cleanName(change.name, `Mode ${s.modes.length + 1}`),
        color, tabs: [], groups: [],
      });
      return s;
    }
    case 'rename':
      if (!mode) throw new Error('That mode no longer exists.');
      mode.name = cleanName(change.name, mode.name);
      return s;
    case 'color':
      if (!mode) throw new Error('That mode no longer exists.');
      if (COLORS[change.color]) mode.color = change.color;
      return s;
    case 'delete':
      if (!mode) return s;
      if (mode.id === s.active) throw new Error('Switch to another mode before deleting this one.');
      s.modes = s.modes.filter((m) => m.id !== mode.id);
      return s;
    case 'keepPinned':
      s.keepPinned = !!change.value;
      return s;
    default:
      throw new Error('Unknown change.');
  }
}
