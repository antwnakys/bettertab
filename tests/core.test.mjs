import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../js/core.js';

/** A small stand-in for the parts of the chrome API that Tab Modes uses: one window, tabs, groups, storage. */
function fakeChrome({ tabs = [], groups = {}, refuse = () => false, failRemove = false } = {}) {
  let nextId = 100, nextGroup = 900;
  const store = {};
  const w = {
    tabs: tabs.map((t, i) => ({ id: i + 1, windowId: 1, groupId: -1, pinned: false, active: false, title: '', ...t })),
    groups: { ...groups },
    removed: [],
  };
  w.chrome = {
    storage: { local: {
      async get(k) { return k in store ? { [k]: structuredClone(store[k]) } : {}; },
      async set(o) { for (const [k, v] of Object.entries(o)) store[k] = structuredClone(v); },
    } },
    tabs: {
      async query({ windowId }) { return w.tabs.filter((t) => t.windowId === windowId).map((t) => ({ ...t })); },
      async create({ windowId, url = 'chrome://newtab/', pinned = false, active = true }) {
        if (refuse(url)) throw new Error('Cannot open ' + url);
        const t = { id: nextId++, windowId, url, pinned, active, groupId: -1, title: '' };
        w.tabs.push(t);
        return { ...t };
      },
      async update(id, { active }) {
        if (active) for (const t of w.tabs) t.active = t.id === id;
      },
      async remove(ids) {
        if (failRemove) throw new Error('browser stopped');
        w.removed.push(...ids);
        w.tabs = w.tabs.filter((t) => !ids.includes(t.id));
      },
      async group({ tabIds }) {
        const id = nextGroup++;
        w.groups[id] = { title: '', color: 'grey', collapsed: false };
        for (const t of w.tabs) if (tabIds.includes(t.id)) t.groupId = id;
        return id;
      },
    },
    tabGroups: {
      async get(id) { if (!w.groups[id]) throw new Error('no group'); return { id, ...w.groups[id] }; },
      async update(id, props) { Object.assign(w.groups[id], props); },
    },
  };
  w.urls = () => w.tabs.map((t) => t.url);
  w.state = () => core.load(w.chrome);
  return w;
}

test('switching saves the open tabs, opens the other mode and closes the old tabs', async () => {
  const w = fakeChrome({ tabs: [{ url: 'https://mail.example/' }, { url: 'https://docs.example/', active: true }] });
  const r = await core.switchMode(w.chrome, 1, 'chill');
  assert.equal(r.changed, true);
  assert.deepEqual(w.urls(), ['chrome://newtab/'], 'an empty mode gets one new tab');

  let s = await w.state();
  assert.equal(s.active, 'chill');
  assert.deepEqual(s.modes[0].tabs.map((t) => t.url), ['https://mail.example/', 'https://docs.example/']);

  // and back again: the work tabs return, the active one is focused, the blank tab isn't saved
  await core.switchMode(w.chrome, 1, 'work');
  assert.deepEqual(w.urls(), ['https://mail.example/', 'https://docs.example/']);
  assert.equal(w.tabs.find((t) => t.active).url, 'https://docs.example/');
  s = await w.state();
  assert.deepEqual(s.modes[1].tabs, []);
});

test('switching to the mode that is already open changes nothing', async () => {
  const w = fakeChrome({ tabs: [{ url: 'https://a.example/' }] });
  const r = await core.switchMode(w.chrome, 1, 'work');
  assert.equal(r.changed, false);
  assert.deepEqual(w.urls(), ['https://a.example/']);
});

test('pinned tabs stay open in every mode when that is turned on', async () => {
  const w = fakeChrome({ tabs: [{ url: 'https://music.example/', pinned: true }, { url: 'https://work.example/' }] });
  await core.switchMode(w.chrome, 1, 'chill');
  assert.deepEqual(w.urls(), ['https://music.example/', 'chrome://newtab/']);
  const s = await w.state();
  assert.deepEqual(s.modes[0].tabs.map((t) => t.url), ['https://work.example/']);
});

test('pinned tabs belong to the mode when that is turned off', async () => {
  const w = fakeChrome({ tabs: [{ url: 'https://music.example/', pinned: true }, { url: 'https://work.example/' }] });
  const s0 = core.edit(await w.state(), { op: 'keepPinned', value: false });
  await core.save(w.chrome, s0);
  await core.switchMode(w.chrome, 1, 'chill');
  assert.deepEqual(w.urls(), ['chrome://newtab/']);
  await core.switchMode(w.chrome, 1, 'work');
  assert.deepEqual(w.tabs.map((t) => [t.url, t.pinned]), [['https://music.example/', true], ['https://work.example/', false]]);
});

test('tab groups come back with their name, colour and collapsed state', async () => {
  const w = fakeChrome({
    tabs: [{ url: 'https://a.example/', groupId: 7 }, { url: 'https://b.example/', groupId: 7 }, { url: 'https://c.example/' }],
    groups: { 7: { title: 'Research', color: 'green', collapsed: true } },
  });
  await core.switchMode(w.chrome, 1, 'chill');
  await core.switchMode(w.chrome, 1, 'work');
  const grouped = w.tabs.filter((t) => t.groupId >= 0);
  assert.deepEqual(grouped.map((t) => t.url), ['https://a.example/', 'https://b.example/']);
  assert.equal(new Set(grouped.map((t) => t.groupId)).size, 1);
  assert.deepEqual(w.groups[grouped[0].groupId], { title: 'Research', color: 'green', collapsed: true });
});

test('a tab the browser refuses to open is counted, and the rest still open', async () => {
  const w = fakeChrome({ tabs: [{ url: 'file:///notes.txt' }, { url: 'https://ok.example/' }], refuse: (u) => u.startsWith('file:') });
  await core.switchMode(w.chrome, 1, 'chill');
  const r = await core.switchMode(w.chrome, 1, 'work');
  assert.deepEqual([r.opened, r.skipped], [1, 1]);
  assert.deepEqual(w.urls(), ['https://ok.example/']);
  assert.equal((await w.state()).lastSkipped, 1);
});

test('nothing is lost if closing the old tabs fails part way', async () => {
  const w = fakeChrome({ tabs: [{ url: 'https://keep.example/' }], failRemove: true });
  await assert.rejects(core.switchMode(w.chrome, 1, 'chill'));
  const s = await w.state();
  assert.deepEqual(s.modes[0].tabs.map((t) => t.url), ['https://keep.example/'], 'saved before anything closed');
  assert.ok(w.urls().includes('https://keep.example/'), 'and still open');
});

test('the shortcut goes to the next mode and wraps round', async () => {
  const w = fakeChrome({ tabs: [{ url: 'https://a.example/' }] });
  await core.switchToNext(w.chrome, 1);
  assert.equal((await w.state()).active, 'chill');
  await core.switchToNext(w.chrome, 1);
  assert.equal((await w.state()).active, 'work');
});

test('new tab pages and blank tabs are not saved', () => {
  for (const u of ['', 'about:blank', 'chrome://newtab/', 'edge://newtab', 'brave://newtab/']) assert.ok(core.isBlank(u), u);
  for (const u of ['https://a.example/', 'chrome://settings/', 'chrome-extension://abc/newtab.html']) assert.ok(!core.isBlank(u), u);
});

test('editing modes: add, rename, colour, delete', async () => {
  const w = fakeChrome();
  let s = await w.state();
  s = core.edit(s, { op: 'add', name: '   Deep   focus  ' });
  const added = s.modes.at(-1);
  assert.equal(added.name, 'Deep focus');
  assert.equal(added.color, 'grey', 'first colour not already used');

  s = core.edit(s, { op: 'rename', id: added.id, name: '   ' });
  assert.equal(s.modes.at(-1).name, 'Deep focus', 'an empty name keeps the old one');
  s = core.edit(s, { op: 'rename', id: added.id, name: 'x'.repeat(50) });
  assert.equal(s.modes.at(-1).name.length, core.MAX_NAME);

  s = core.edit(s, { op: 'color', id: added.id, color: 'not-a-colour' });
  assert.equal(s.modes.at(-1).color, 'grey');
  s = core.edit(s, { op: 'color', id: added.id, color: 'purple' });
  assert.equal(s.modes.at(-1).color, 'purple');

  assert.throws(() => core.edit(s, { op: 'delete', id: 'work' }), /Switch to another mode/);
  s = core.edit(s, { op: 'delete', id: added.id });
  assert.deepEqual(s.modes.map((m) => m.id), ['work', 'chill']);
});

test('there is a limit on how many modes you can add', async () => {
  let s = await fakeChrome().state();
  while (s.modes.length < core.MAX_MODES) s = core.edit(s, { op: 'add' });
  assert.throws(() => core.edit(s, { op: 'add' }), /up to 8/);
});

test('edit does not change the state it was given', async () => {
  const s = await fakeChrome().state();
  const before = structuredClone(s);
  core.edit(s, { op: 'add', name: 'Gym' });
  assert.deepEqual(s, before);
});
