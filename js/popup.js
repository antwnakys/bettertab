// The popup: the list of modes, switching, and renaming, recolouring, adding and deleting modes.
// Text from the person (mode names) is only ever set with textContent / value, never as HTML.
import * as core from './core.js';

const $ = (id) => document.getElementById(id);
const list = $('modes'), message = $('message');
let state = null, editing = null;

function el(tag, props = {}, ...children) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children.filter((c) => c != null));
  return n;
}

function say(text, isError = false) {
  message.textContent = text || '';
  message.hidden = !text;
  message.classList.toggle('error', isError);
}

async function send(msg) {
  const r = await chrome.runtime.sendMessage(msg);
  if (!r?.ok) throw new Error(r?.error || 'Something went wrong.');
  return r;
}
const change = (c) => send({ type: 'edit', change: c }).catch((e) => say(e.message, true));

const count = (n) => (n === 1 ? '1 tab' : `${n} tabs`);

function row(mode) {
  const active = mode.id === state.active;
  const dot = el('span', { className: 'dot' });
  dot.style.background = core.COLORS[mode.color] || core.COLORS.grey;

  if (editing === mode.id) {
    const name = el('input', { value: mode.name, maxLength: core.MAX_NAME, ariaLabel: 'Mode name' });
    const done = () => { editing = null; change({ op: 'rename', id: mode.id, name: name.value }); };
    name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done();
      if (e.key === 'Escape') { editing = null; render(); }
    });
    const swatches = el('div', { className: 'swatches' }, ...Object.entries(core.COLORS).map(([c, hex]) => {
      const b = el('button', { type: 'button', className: 'swatch' + (c === mode.color ? ' on' : ''), title: c, ariaLabel: c });
      b.style.background = hex;
      b.addEventListener('click', () => change({ op: 'color', id: mode.id, color: c }));
      return b;
    }));
    const del = active ? null : el('button', { type: 'button', className: 'link danger', textContent: 'Delete' });
    del?.addEventListener('click', () => {
      const n = mode.tabs.length;
      if (n && !confirm(`Delete "${mode.name}" and its ${count(n)}?`)) return;
      editing = null;
      change({ op: 'delete', id: mode.id });
    });
    const ok = el('button', { type: 'button', className: 'link', textContent: 'Done' });
    ok.addEventListener('click', done);
    setTimeout(() => name.focus(), 0);
    return el('li', { className: 'mode editing' }, el('div', { className: 'line' }, dot, name), swatches, el('div', { className: 'line end' }, del, ok));
  }

  const go = el('button', { type: 'button', className: 'go', disabled: active },
    dot,
    el('span', { className: 'name', textContent: mode.name }),
    el('span', { className: 'meta', textContent: active ? 'open now' : count(mode.tabs.length) }));
  go.addEventListener('click', () => switchTo(mode));
  const more = el('button', { type: 'button', className: 'more', textContent: '⋯', title: 'Edit', ariaLabel: `Edit ${mode.name}` });
  more.addEventListener('click', () => { editing = mode.id; render(); });
  return el('li', { className: 'mode' + (active ? ' active' : '') }, go, more);
}

function render() {
  list.replaceChildren(...state.modes.map(row));
  $('keepPinned').checked = !!state.keepPinned;
  $('add').disabled = state.modes.length >= core.MAX_MODES;
  if (state.lastSkipped) say(`${count(state.lastSkipped)} couldn't be opened in the last switch.`);
}

async function switchTo(mode) {
  say(`Switching to ${mode.name}…`);
  const win = await chrome.windows.getCurrent();
  try {
    await send({ type: 'switch', windowId: win.id, to: mode.id });
    window.close(); // usually closed already, once the tabs change
  } catch (e) {
    say(e.message, true);
  }
}

$('add').addEventListener('click', async () => {
  await change({ op: 'add' });
  state = await core.load(chrome);
  editing = state.modes.at(-1)?.id ?? null; // name the new mode straight away
  render();
});
$('keepPinned').addEventListener('change', (e) => change({ op: 'keepPinned', value: e.target.checked }));
$('shortcuts').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === 'local' && changes.tabModes) { state = await core.load(chrome); render(); }
});

chrome.commands.getAll().then((cmds) => {
  const key = cmds.find((c) => c.name === 'next-mode')?.shortcut;
  $('shortcut').textContent = key || 'not set';
});

state = await core.load(chrome);
render();
