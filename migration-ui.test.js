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
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__networkWrites = 0;
    window.__networkActions = [];
    const originalFetch = window.fetch.bind(window);
    if (location.search.includes('residual-80')) {
      localStorage.setItem('dslAdminDeviceSessionV1','residual-test-session');
      localStorage.setItem('dslAdminSpotifyV1',JSON.stringify({accessToken:'spotify-test-token',expiresAt:Date.now()+600000,refreshToken:'refresh'}));
      window.__residualActions = [];
    }
    window.fetch = (url, options = {}) => {
      if (location.search.includes('residual-80')) {
        const text=String(url);let body={};
        try { body=JSON.parse(options.body||'{}'); } catch (error) {}
        if (text.includes('script.google.com')) {
          window.__residualActions.push(body.action||'getData');
          if (body.action==='adminStatus') return Promise.resolve(new Response(JSON.stringify({status:'success',authenticated:true,sessions:[],sheets:[{connected:true}],currentSessionId:'test'}),{status:200}));
          if (body.action==='getAdminData') {
            const makeRows=(start,count)=>{const rows=[Array(21).fill(''),Array(21).fill(''),Array(21).fill('')];for(let i=0;i<count;i++){const index=start+i,row=Array(21).fill('');row[0]='Song '+index;row[1]='Artist';row[6]='01/01';if(index<300){row[14]='spotify-'+index;row[15]='https://open.spotify.com/track/spotify-'+index;}rows.push(row);}return rows;};
            return Promise.resolve(new Response(JSON.stringify({status:'success',fetchedAt:new Date().toISOString(),tracks2025:makeRows(0,190),tracks2026:makeRows(190,190)}),{status:200}));
          }
        }
        if (text.includes('api.spotify.com/v1/search')) {
          const query=new URL(text).searchParams.get('q')||'',match=query.match(/Song (\\d+)/),index=match?Number(match[1]):999,item={id:'searched-'+index,name:'Song '+index,duration_ms:200000,popularity:50,artists:[{name:'Artist'}],external_urls:{spotify:'https://open.spotify.com/track/searched-'+index},external_ids:{isrc:'JPSEARCH'+index},album:{name:'Album '+index}};
          return Promise.resolve(new Response(JSON.stringify({tracks:{items:[item]}}),{status:200}));
        }
      }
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

  await send('Page.navigate', { url: 'http://127.0.0.1:8767/admin.html?v=residual-80' });
  await new Promise(resolve => setTimeout(resolve, 1600));
  await evaluate(`(() => {const results=Array.from({length:38},(_,offset)=>{const index=300+offset,selected={id:'candidate-'+index,name:'Song '+index,artist:'Artist',url:'https://open.spotify.com/track/candidate-'+index,isrc:'JPTEST'+index};return {key:'song'+index+'|||artist',title:'Song '+index,artist:'Artist',status:'review',selected:null,candidates:[selected],approved:false};});localStorage.setItem('dslAdminMigrationV1',JSON.stringify({status:'complete',cursor:38,total:38,results,version:2,queryCache:{}}));})()`);
  const preparedResidual = JSON.parse((await evaluate(`JSON.stringify({session:localStorage.getItem('dslAdminDeviceSessionV1'),spotify:!!JSON.parse(localStorage.getItem('dslAdminSpotifyV1')||'{}').accessToken,mock:Array.isArray(window.__residualActions),total:(JSON.parse(localStorage.getItem('dslAdminMigrationV1'))||{}).total})`)).result.result.value);
  if (!preparedResidual.session || !preparedResidual.spotify || !preparedResidual.mock || preparedResidual.total !== 38) throw new Error('residual test setup failed: '+JSON.stringify(preparedResidual));
  await evaluate(`document.getElementById('migrationStart').click()`);
  for (let attempt=0;attempt<40;attempt++) {
    const status=(await evaluate(`(JSON.parse(localStorage.getItem('dslAdminMigrationV1'))||{}).status`)).result.result.value;
    if(status==='complete')break;
    await new Promise(resolve=>setTimeout(resolve,300));
  }
  const residual = JSON.parse((await evaluate(`JSON.stringify((() => {
    const migration=JSON.parse(localStorage.getItem('dslAdminMigrationV1'));
    return {total:migration.total,excluded:migration.excludedMatched,reused:migration.results.filter(row=>row.lookupSource==='reused').length,searched:migration.results.filter(row=>row.lookupSource==='searched').length,results:migration.results.length,writeActions:(window.__residualActions||[]).filter(action=>['applySpotifyMigration','updateSong','updateStreaming'].includes(action))};
  })())`)).result.result.value);
  if (residual.total !== 80 || residual.excluded !== 300 || residual.results !== 80 || residual.reused !== 38 || residual.searched !== 42) throw new Error('residual migration scope is incorrect: '+JSON.stringify(residual));
  if (residual.writeActions.length) throw new Error('residual preview wrote to DataBank: '+residual.writeActions.join(','));
  console.log('Migration UI preview tests passed');
  socket.close();
}

main().catch(error => { console.error(error); process.exitCode = 1; });
