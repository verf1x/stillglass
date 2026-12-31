// Run from the repository root with node tests/check.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const theme = require('../manifest.json');
const plugin = require('../companion/manifest.json');
assert.equal(theme.version, plugin.version);
assert.equal(plugin.isDesktopOnly, true);
assert.match(theme.version, /^\d+\.\d+\.\d+$/);
const png = fs.readFileSync('screenshot.png');
assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [512, 288]);
for (const path of ['theme.css', 'companion/styles.css', 'companion/main.js']) {
  const source = fs.readFileSync(path, 'utf8');
  assert.doesNotMatch(
    source.replaceAll('http://www.w3.org/2000/svg', ''),
    /studio-fox|studio black|@import|https?:\/\/|\bfetch\(|\bsetInterval\(/i,
  );
}
const context = {
  module: {},
  performance: { now: () => now },
  require(id) {
    assert.equal(id, 'obsidian');
    return { Plugin: class {}, PluginSettingTab: class {} };
  },
};
let now = 0;
vm.runInNewContext(fs.readFileSync('companion/main.js', 'utf8'), context);
assert.equal(plugin.id, 'stillglass-companion');
assert.match(fs.readFileSync('theme.css', 'utf8'), /plugin-tasks-toolbar > label > input/);
const overlay = new context.module.exports();
const classes = new Set();
const root = {
  querySelectorAll: () => [],
  classList: { add: name => classes.add(name) },
  append(canvas) { assert.notEqual(canvas.parentNode, this); canvas.parentNode = this; },
};
context.document = { querySelector: () => root, body: { classList: { contains: () => false } } };
Object.assign(overlay, {
  root, canvas: {}, gl: { isContextLost: () => false }, rgbWindows: [], explorers: new Map(),
  options: { enabled: true, follow: true }, app: { customCss: { theme: theme.name } },
  reduce: { matches: false }, windowOpacity() {}, syncFormatting() {}, queue() {},
});
overlay.sync();
assert.equal(overlay.canvas.parentNode, root);
assert.ok(classes.has('lt-optics'));
overlay.sync();
delete context.document;
// Offsets in CodeMirror are UTF-16, including for two-unit emoji.
const fields = text => context.taskFields({
  visibleRanges: [{from: 0, to: text.length}],
  state: {doc: {lineAt: () => ({text, from: 0, to: text.length})}},
}, {
  mark: () => ({range: (a, b) => text.slice(a, b)}),
  set: ranges => Array.from(ranges),
});
assert.deepEqual(fields('- [ ] Тест 🔺 ➕ 2026-01-02 📅 2026-02-01'), ['🔺', '➕ 2026-01-02', '📅 2026-02-01']);
assert.deepEqual(fields('> 1. [x] Done ✅ 2026-12-01'), ['✅ 2026-12-01']);
assert.deepEqual(fields('Plain text 📅 2026-12-01'), []);
assert.deepEqual(fields('- [ ] No date 📅'), []);
const length = text => Array.from(text).length;
assert.equal(context.middleLabel('Learning Studio — устройство и развёртывание', 25, length), 'Learning…развёртывание');
assert.equal(context.middleLabel('readme', 6, length), '');
assert.equal(context.middleLabel('abcdefghij', 6, length), 'abc…ij');
assert.equal(context.middleLabel('abcdef', 2, length), '');
assert.equal(context.middleLabel('а́бвгдеёж', 4, length), 'а́…ж');
const pluginInstance = new context.module.exports();
let frames = 0,
  box;
Object.assign(pluginInstance, {
  motion: { matches: false },
  u: {},
  queue() {
    frames++;
  },
  gl: {
    uniform1f() {},
    uniform1i() {},
    uniform2f() {},
    uniform4f(_, ...values) {
      box = values;
    },
    drawArrays() {},
  },
});
const state = {};
function move(item, x) {
  pluginInstance.flow(state, item, x, 0, 100, 28, 14, [0, 0, 600, 28]);
  assert.ok(box.every(Number.isFinite));
  assert.ok(box[0] >= 0 && box[0] + box[2] <= 600);
  return box[0];
}
assert.equal(move('a', 0), 0);
assert.equal(move('b', 400), 0);
now = 130;
const middle = move('b', 400);
assert.ok(middle > 0 && middle < 400);
const stretched = box[2];
assert.ok(stretched > 125 && stretched <= 138);
const velocities = state.flow.edges;
assert.equal(move('c', 200), middle);
assert.deepEqual(state.flow.edges, velocities);
assert.equal(box[2], stretched);
now = 990;
assert.equal(move('c', 200), 200);
assert.equal(box[2], 100);
assert.ok(frames > 0);
frames = 0;
// A click on a hovered tab must glide even when the pointer is over its edge.
pluginInstance.pointer = [399, 12];
pluginInstance.options = { follow: true };
assert.equal(move('e', 300), 200);
now += 80;
const inFlight = move('e', 300);
assert.ok(inFlight > 200 && inFlight < 300);
pluginInstance.pointer = [302, 12];
assert.equal(move('e', 300), inFlight);
assert.ok(box[3] < 26);
now += 160;
move('e', 300);
// The trailing edge catches up as the centre overshoots by less than 2px.
assert.ok(box[2] < 99 && box[2] >= 90);
const rebound = box[0] + box[2] / 2;
assert.ok(rebound > 350 && rebound < 352);
now += 200;
assert.equal(move('e', 300), 300);
assert.ok(frames > 0);
frames = 0;
pluginInstance.motion.matches = true;
move('next', 100);
assert.deepEqual(box, [100, 0, 100, 28]);
assert.equal(move('d', 599), 500);
assert.equal(frames, 0);
function mockDocument() {
  const props = new Map();
  return {
    body: {
      classList: { toggle: (key, value) => props.set(key, value) },
      style: { setProperty: props.set.bind(props), removeProperty: props.delete.bind(props) },
    },
    props,
  };
}
// Menu items share the reflection on their parent. Leaving clears the style.
const menu = mockDocument();
menu.body.getBoundingClientRect = () => ({ left: 20, width: 200 });
const child = { closest: selector => selector.includes('.menu,') ? menu.body : null };
pluginInstance.canvas = {};
pluginInstance.motion.matches = false;
pluginInstance.move(120, 10, child);
assert.equal(menu.props.get('--lt-light-x'), '50%');
pluginInstance.move(170, 10, child);
assert.equal(menu.props.get('--lt-light-x'), '69%');
pluginInstance.move(-1000, -1000);
assert.equal(menu.props.size, 0);
pluginInstance.motion.matches = true;
pluginInstance.move(120, 10, child);
assert.equal(menu.props.size, 0);
pluginInstance.canvas = null;
const docs = [mockDocument(), mockDocument()];
Object.assign(pluginInstance, {
  app: { customCss: { theme: 'Stillglass' } },
  options: { enabled: false, rgbSpeed: 6, rgbBrightness: 75, rgbWidth: 1 },
  rgbWindows: new Set(docs),
  saveData(options) { this.saved = { ...options }; },
});
pluginInstance.change('rgb', true);
pluginInstance.change('rgbSpeed', 12);
assert.equal(pluginInstance.saved.rgbSpeed, 12);
for (const { props } of docs) {
  assert.equal(props.get('lt-glass-rgb'), true);
  assert.equal(props.get('--lt-glass-rgb-speed'), 12);
  assert.equal(props.get('--lt-glass-rgb-brightness'), 75);
  assert.equal(props.get('--lt-glass-rgb-width'), 1);
}
pluginInstance.change('rgb', false);
for (const { props } of docs) {
  assert.equal(props.get('lt-glass-rgb'), false);
  assert.equal(props.size, 1);
}
console.log('Release files, tab motion, retargeting, bounds, shared reflections, reduced motion and RGB settings passed.');
