'use strict';

async function main() {
  const port = process.env.DSL_DEBUG_PORT || '9241';
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
  const tab = tabs.find(item => item.type === 'page');
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let nextId = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    pending.get(message.id)(message);
    pending.delete(message.id);
  };
  const send = (method, params = {}) => new Promise(resolve => {
    const id = ++nextId;
    pending.set(id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = expression => send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });

  await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__networkWrites = 0;
    window.__networkActions = [];
    const originalFetch = window.fetch.bind(window);
    window.fetch = (url, options = {}) => {
      if (String(url).includes('script.google.com') && options.method === 'POST') {
        window.__networkWrites++;
        try { window.__networkActions.push(JSON.parse(options.body || '{}').action || ''); } catch (error) {}
      }
      return originalFetch(url, options);
    };
  ` });
  await send('Page.navigate', { url: 'http://127.0.0.1:8767/admin.html?v=migration-v2' });
  await new Promise(resolve => setTimeout(resolve, 1200));
  await evaluate(`localStorage.setItem('dslAdminMigrationV1', JSON.stringify({
    status:'complete', cursor:2, total:2, results:[
      {key:'song|||artist',title:'Song',artist:'Artist',status:'review',reason:'old',candidates:[
        {id:'a',name:'Song',artist:'Artist',isrc:'JPAAA2600100'},
        {id:'b',name:'Song',artist:'Artist',isrc:'JPAAA2600100'}
      ]},
      {key:'other|||artist',title:'Other',artist:'Artist',status:'review',reason:'old',candidates:[
        {id:'c',name:'Other',artist:'Artist',isrc:'JPAAA2600200'},
        {id:'d',name:'Other',artist:'Artist',isrc:'JPAAA2600201'}
      ]}
    ]
  }))`);
  const writesBefore = (await evaluate(`window.__networkWrites || 0`)).result.result.value;
  await evaluate(`document.getElementById('migrationReclassify').click()`);
  await evaluate(`document.getElementById('migrationApprove').click()`);
  await evaluate(`document.getElementById('migrationApproveConfirm').click()`);
  const state = JSON.parse((await evaluate(`JSON.stringify({
    buttons: ['migrationStart','migrationReclassify','migrationApprove','migrationExport'].every(id => !!document.getElementById(id)),
    migration: JSON.parse(localStorage.getItem('dslAdminMigrationV1')),
    writes: (window.__networkWrites || 0) - ${writesBefore},
    writeActions: (window.__networkActions || []).filter(action => ['addSong','updateSong','endTracks','updateStreaming'].includes(action))
  })`)).result.result.value);
  const confirmed = state.migration.results.find(item => item.key === 'song|||artist');
  const review = state.migration.results.find(item => item.key === 'other|||artist');
  if (!confirmed || !review) throw new Error('unexpected migration state: ' + JSON.stringify(state));
  if (!state.buttons || confirmed.status !== 'confirmed' || !confirmed.approved) throw new Error('same-ISRC candidate was not approved');
  if (confirmed.candidates.length !== 1 || review.status !== 'review') throw new Error('candidate grouping or cautious review failed');
  if (state.writeActions.length) throw new Error('preview controls sent a DataBank write: ' + state.writeActions.join(','));
  await evaluate(`(() => {
    const results = Array.from({length:336}, (_, index) => {
      const selected = index < 298 ? {id:'track-'+index,url:'https://open.spotify.com/track/track-'+index,name:'Song '+index,artist:'Artist'} : null;
      return {key:'song'+index+'|||artist',title:'Song '+index,artist:'Artist',status:index<227?'confirmed':'review',selected,candidates:selected?[selected]:[],approved:index<227};
    });
    const file = new File([JSON.stringify({status:'complete',cursor:336,total:336,results,version:2})], 'recommended.json', {type:'application/json'});
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const input = document.getElementById('migrationImportFile');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
  })()`);
  await new Promise(resolve => setTimeout(resolve, 300));
  const imported = JSON.parse((await evaluate(`JSON.stringify((() => {
    const rows = JSON.parse(localStorage.getItem('dslAdminMigrationV1')).results;
    return {
      approved: rows.filter(row => row.approved && row.selected).length,
      recommended: rows.filter(row => !row.approved && row.selected).length,
      manual: rows.filter(row => !row.selected).length,
      status: document.getElementById('migrationImportStatus').textContent
    };
  })())`)).result.result.value);
  if (imported.approved !== 227 || imported.recommended !== 71 || imported.manual !== 38) throw new Error('import counts changed: ' + JSON.stringify(imported));
  if (!imported.status.includes('227') || !imported.status.includes('71') || !imported.status.includes('38')) throw new Error('import summary is incomplete');
  await evaluate(`document.getElementById('migrationApprove').click()`);
  const reviewState = JSON.parse((await evaluate(`JSON.stringify({
    title: document.querySelector('#modalContent .modal-title h2').textContent,
    rows: document.querySelectorAll('#modalContent .migration-item').length,
    confirm: document.getElementById('migrationApproveConfirm').textContent
  })`)).result.result.value);
  if (reviewState.rows !== 71 || !reviewState.title.includes('71') || !reviewState.confirm.includes('71')) throw new Error('71-song approval review is incomplete: ' + JSON.stringify(reviewState));
  await evaluate(`document.getElementById('migrationApproveConfirm').click()`);
  const approvedAfterReview = JSON.parse((await evaluate(`JSON.stringify((() => {
    const rows = JSON.parse(localStorage.getItem('dslAdminMigrationV1')).results;
    return {approved:rows.filter(row=>row.approved&&row.selected).length,manual:rows.filter(row=>!row.selected).length};
  })())`)).result.result.value);
  if (approvedAfterReview.approved !== 298 || approvedAfterReview.manual !== 38) throw new Error('bulk approval changed unexpected rows: ' + JSON.stringify(approvedAfterReview));
  console.log('Migration UI preview tests passed');
  socket.close();
}

main().catch(error => { console.error(error); process.exitCode = 1; });
