// Tab Modes' background service worker. Switches run here, not in the popup, because the popup
// closes as soon as the tabs change. One change runs at a time, in the order asked.
import * as core from './core.js';

let queue = Promise.resolve();
function one(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}

async function showMode() {
  const state = await core.load(chrome);
  const mode = state.modes.find((m) => m.id === state.active);
  await chrome.action.setBadgeText({ text: mode.name.slice(0, 1).toUpperCase() });
  await chrome.action.setBadgeBackgroundColor({ color: core.COLORS[mode.color] || core.COLORS.grey });
  await chrome.action.setTitle({ title: `Tab Modes: ${mode.name}` });
}

chrome.runtime.onInstalled.addListener(() => showMode());
chrome.runtime.onStartup.addListener(() => showMode());

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  // Only this extension's own pages (the popup) send these.
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(''))) return false;
  let job;
  if (msg?.type === 'switch') job = () => core.switchMode(chrome, msg.windowId, msg.to);
  else if (msg?.type === 'edit') job = async () => core.save(chrome, core.edit(await core.load(chrome), msg.change));
  else return false;
  one(job)
    .then((result) => showMode().then(() => reply({ ok: true, ...result })))
    .catch((e) => reply({ ok: false, error: e?.message || String(e) }));
  return true; // the reply comes later
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'next-mode') return;
  const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  one(() => core.switchToNext(chrome, win.id)).then(showMode).catch(() => {});
});
