'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const element = attrs => ({
  attrs,
  hasAttribute(key) { return key in attrs; },
  getAttribute(key) { return attrs[key]; },
  setAttribute(key, value) { attrs[key] = value; },
  set src(value) { attrs.src = value; }
});
const icon = element({href:'icon-32.png', sizes:'32x32'});
const touch = element({href:'icon-512.png', sizes:'512x512'});
const manifest = element({href:'site.webmanifest'});
const logo = element({src:'icon-512.png'});
const opening = element({});
const listeners = {};
const listen = (event, fn) => { listeners[event] = fn; };
let timer, mode;
let now = Date.parse('2026-12-27T23:59:59+09:00');
vm.runInNewContext(fs.readFileSync('branding.js', 'utf8'), {
  Date: {now: () => now, parse:Date.parse}, location:{pathname:'/'},
  window: {addEventListener:listen},
  document: {
    documentElement:{classList:{toggle:(_, on) => { mode = on; }}},
    addEventListener:listen,
    querySelectorAll: selector => selector.startsWith('link') ? [icon] : [logo],
    querySelector: selector => selector.includes('apple-touch') ? touch : selector.includes('manifest') ? manifest : opening
  },
  setTimeout: (fn, delay) => { timer = {fn, delay}; return 1; },
  clearTimeout() {}
});
assert.equal(icon.attrs.href, 'DSL_Christmas.gif');
now += 1000;
timer.fn();
assert.equal(mode, false);
now = Date.parse('2026-12-31T14:59:59Z');
listeners.pageshow();
assert.equal(timer.delay, 1000);
assert.equal(icon.attrs.href, 'icon-32.png');
assert.equal(manifest.attrs.href, 'site.webmanifest');
now += 1000;
timer.fn();
for (const event of ['DOMContentLoaded','pageshow','visibilitychange']) {
  listeners[event]();
  assert.equal(mode, true);
  assert.equal(icon.attrs.href, 'dsl-2027-32.png');
  assert.equal(touch.attrs.href, 'dsl-2027-180.png');
  assert.equal(touch.attrs.sizes, '180x180');
  assert.equal(logo.attrs.src, 'dsl-2027-192.png');
  assert.equal(opening.attrs.src, 'dsl-2027-1024.png');
  assert.equal(manifest.attrs.href, 'site-2027.webmanifest');
}
const pwa = JSON.parse(fs.readFileSync(manifest.attrs.href));
const original = JSON.parse(fs.readFileSync('site.webmanifest'));
for (const key of ['id','scope','start_url','display']) assert.equal(pwa[key], original[key]);
for (const size of [32,180,192,512,1024]) {
  const png = fs.readFileSync('dsl-2027-' + size + '.png');
  assert.equal(png.readUInt32BE(16), size);
  assert.equal(png.readUInt32BE(20), size);
}
console.log('JST rollover, resume, icon sizes and PWA identity passed.');
