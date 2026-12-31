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

require('node:test')('active day label leaves literal song and artist names intact', () => {
  const song = {dataset:{songTitle:'1000日間',songArtist:'乃紫'}};
  const nodes = ['1000日間','乃紫','1日間'].map((nodeValue,i)=>({
    nodeValue,parentElement:{closest:s=>s==='[data-song-title]'?song:i===2}
  }));
  let i=-1;
  const ctx={document:{createTreeWalker:()=>({nextNode:()=>++i<nodes.length,get currentNode(){return nodes[i]}})},NodeFilter:{SHOW_TEXT:4}};
  vm.runInNewContext(html.slice(html.indexOf('function replaceDayTerm('),html.indexOf('function normalizeDurationTerms(')),ctx);
  ctx.replaceDayTerm({},'日間','日目');
  assert.deepEqual(nodes.map(n=>n.nodeValue),['1000日間','乃紫','1日目']);
});

require('node:test')('2027 data falls back only for missing API year, retaining row and column identity', async () => {
  const source = fs.readFileSync(__dirname+'/streaming-services.js','utf8');
  const start = source.indexOf('function rowsToCsv(');
  const stop = source.indexOf('window.DSL_INVALIDATE_PUBLIC_DATA');
  let requests = 0, body;
  const sandbox = vm.createContext({...context, URL, URLSearchParams, window:{}, SHEET_ID:'example', getText(){},
    DSL_YEAR_RESET:{started:()=>true,endDate:reset.endDate},
    fetch:async url=>{
      requests++;
      assert.equal(url.searchParams.get('gid'),'1317897959');
      assert.equal(url.searchParams.get('tq'),'select A,B,C,D,E,F,G,H,I,J,K,L,M,N,O,P,S,T,U');
      return {ok:true,text:async()=>body};
    }
  });
  vm.runInContext(html.match(/^function csv\(.*$/m)[0]+'\n'+parser+'\n'+source.slice(start,stop),sandbox);
  const read = sandbox.window.DSL_PUBLIC_2027_CSV;
  vm.runInContext('publicDataPromise = {tracks2027:[]}',sandbox);
  assert.equal(await read(),'');
  vm.runInContext('publicDataPromise = {tracks2027:[["2027"]]}',sandbox);
  assert.equal(await read(),'2027');
  assert.equal(requests,0);
  vm.runInContext('publicDataPromise = {}',sandbox);
  const track = Array(19).fill('');
  Object.assign(track,{0:'1000日間',1:'乃紫',6:'01/01',16:'ISRC',17:'Album',18:'12345'});
  body=sandbox.rowsToCsv([['2027'],['Title','Artist'],['※sample'],Array(19).fill(''),track]);
  const value=await read();
  assert.equal(requests,1);
  assert.deepEqual(Array.from(sandbox.csv(value,true)[4].slice(16)),['','','ISRC','Album','12345']);
  sandbox.buildTracks('','',value);
  assert.equal(sandbox.tracks.length,1);
  assert.equal(sandbox.tracks[0].sourceIndex,5);
  assert.equal(sandbox.tracks[0].removedDate,'Active');
  body='<html>sign in</html>';
  await assert.rejects(read(),/シート形式/);
});
