const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const reset = require('./year-reset');
const midnight = Date.parse('2027-01-01T00:00:00+09:00');
assert.equal(reset.endDate('2026', 'Active', midnight - 1), 'Active');
assert.equal(reset.endDate('2026', '', midnight), '2026/12/31');
assert.equal(reset.endDate('2025', '0', midnight), '2026/12/31');
assert.equal(reset.endDate('2026', '12/15', midnight), '12/15');
assert.equal(reset.endDate('2027', '', midnight), '');

// Exercise the actual public row parser, including the first refresh before the Sheet trigger runs.
const html = fs.readFileSync(__dirname + '/index.html','utf8');
const parser = html.slice(html.indexOf('function buildTracks('), html.indexOf('function rebuildMasters('));
const context = {
  DSL_YEAR_RESET:{endDate:(y,e)=>reset.endDate(y,e,midnight)},
  csv:s=>s?JSON.parse(s):[], mmdd:s=>s?s.split('/').slice(-2).join('/'):'',
  parseDate:s=>new Date(s+' 00:00:00'), daysBetween:(a,b)=>Math.round((b-a)/86400000)+1,
  tracks:[], rebuildMasters(){}
};
vm.createContext(context);
vm.runInContext(parser,context);
const csv = (title,start,end,days) => JSON.stringify([[],[title,'A','','','','',start,end,days]]);
for (const storedEnd of ['', '2026/12/31']) {
  context.buildTracks(csv('older','12/31',storedEnd,storedEnd?366:999),csv('ended','12/01','12/05',5),csv('new','01/01','',0));
  const [older, ended, fresh] = context.tracks;
  assert.equal(older.removedDate,'2026/12/31');
  assert.equal(older.days,366);
  assert.equal(ended.days,5);
  assert.equal(ended.removedDate,'2026/12/05');
  assert.equal(fresh.removedDate,'Active');
  assert.equal(fresh.year,'2027');
}
console.log('Year reset boundary and public history tests passed');
