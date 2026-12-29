'use strict';

let activeSocket = null;

async function main() {
  const port = process.env.DSL_DEBUG_PORT || '9254';
  const siteUrl = process.env.DSL_SITE_URL || 'http://127.0.0.1:8767';
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
  const tab = tabs.find(item => item.type === 'page');
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  activeSocket = socket;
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
    if (location.search.includes('ui-auth')) localStorage.setItem('dslAdminDeviceSessionV1','ui-test-session');
    const originalFetch=window.fetch.bind(window);
    window.fetch=(url,options={})=>{
      const text=String(url);
      if(text.includes('script.google.com')){
        let body={};try{body=JSON.parse(options.body||'{}')}catch(error){}
        if(body.action==='adminStatus')return Promise.resolve(new Response(JSON.stringify({status:'success',authenticated:true,sessions:[],currentSessionId:'ui-test'}),{status:200}));
        if(body.action==='endTracks'){window.__endRows=body.rows;return Promise.resolve(Response.json({status:'success',updated:body.rows}));}
        if(text.includes('action=getData')){const rows=[Array(21).fill(''),Array(21).fill(''),Array(21).fill('')];return Promise.resolve(new Response(JSON.stringify({status:'success',tracks2025:rows,tracks2026:rows}),{status:200}));}
      }
      return originalFetch(url,options);
    };
  ` });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: siteUrl + '/?ui-auth=1' });
  await new Promise(resolve => setTimeout(resolve, 4500));
  const desktop = JSON.parse((await evaluate(`JSON.stringify((()=>{const visible=element=>!!element&&element.getClientRects().length>0&&getComputedStyle(element).display!=='none',settings=document.getElementById('adminSettingsButton'),admin=document.getElementById('adminDirectButton'),a=document.getElementById('public75PlaylistButton'),b=document.getElementById('publicDatePlaylistButton'),card=document.querySelector('.chronical-card');return {settingsVisible:visible(settings),adminVisible:visible(admin),adminHref:admin?.getAttribute('href'),direct75:visible(a),directDate:visible(b),insideChronical:!!card&&card.contains(a)&&card.contains(b)}})())`)).result.result.value);
  if (!desktop.settingsVisible || !desktop.adminVisible || desktop.adminHref !== 'admin.html' || !desktop.direct75 || !desktop.directDate || !desktop.insideChronical) throw new Error('Authenticated public controls are incorrect: '+JSON.stringify(desktop));

  const flows = JSON.parse((await evaluate(`JSON.stringify((()=>{const song={title:'UIテスト曲',artist:'UIテスト',regDate:'2026/01/01',removedDate:'Active',days:1,img:'',link:'#',durationMs:180000};tracks=[song];masters=[{...song,history:[song],totalDays:1}];window.DSL_SET_INLINE_ADMIN_ACCESS(true);const input=document.getElementById('historyDate'),a=document.getElementById('public75PlaylistButton'),b=document.getElementById('publicDatePlaylistButton');input.value='2026-11-29';input.dispatchEvent(new Event('input',{bubbles:true}));const enabled75=!a.disabled,enabledDate=!b.disabled;a.click();const title75=document.querySelector('#modalContent h3')?.textContent||'';closeModal();b.click();const titleDate=document.querySelector('#modalContent h3')?.textContent||'';closeModal();return {enabled75,enabledDate,title75,titleDate}})())`)).result.result.value);
  if (!flows.enabled75 || !flows.enabledDate || flows.title75 !== 'DailySoundLog 75 MINUTES' || flows.titleDate !== '2026年11月29日の記録') throw new Error('Direct playlist flows are incorrect: '+JSON.stringify(flows));

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  const mobile = JSON.parse((await evaluate(`JSON.stringify((()=>{const a=document.getElementById('public75PlaylistButton'),b=document.getElementById('publicDatePlaylistButton'),panel=document.querySelector('.chronical-card');return {a:a&&a.getBoundingClientRect().height,b:b&&b.getBoundingClientRect().height,overflow:panel&&panel.scrollWidth>panel.clientWidth}})())`)).result.result.value);
  if (mobile.a < 44 || mobile.b < 44 || mobile.overflow) throw new Error('Mobile playlist controls are not touch-safe: '+JSON.stringify(mobile));

  const ending = await evaluate(`(async()=>{
    const year=document.getElementById('inputYear').value, list=document.getElementById('inputOut');
    const song={year,title:'同名テスト',artist:'テスト',removedDate:'Active',rawReg:'12/01',regDate:year+'/12/01'};
    tracks=[{...song,sourceIndex:4},{...song,sourceIndex:5}];
    const count=()=>document.getElementById('registrationEndSelectionCount').textContent;
    const click=i=>list.querySelectorAll('label')[i].click();
    updateOut();const counts=[count()];click(0);counts.push(count());click(1);counts.push(count());
    window.DSL_SET_INLINE_ADMIN_ACCESS(true);counts.push(count());
    tracks.push({...song,sourceIndex:6});updateOut();counts.push(count());click(0);counts.push(count());
    const button=document.getElementById('inlineEndTracksButton'),caption=button.textContent;
    window.alert=()=>{};await button.onclick();counts.push(count());
    return {counts,caption,rows:window.__endRows.map(row=>row.row)};
  })()`);
  const end = ending.result.result.value;
  if (!end || end.counts.join(',') !== [0,1,2,2,2,1,0].map(n=>n+'曲選択中').join(',') || end.caption !== '1曲を登録終了' || end.rows.join(',') !== '5') throw new Error('Inline end selection failed: '+JSON.stringify(end||ending.result.exceptionDetails));

  await evaluate(`localStorage.removeItem('dslAdminDeviceSessionV1')`);
  await send('Page.navigate', { url: siteUrl + '/?ui-public=1' });
  await new Promise(resolve => setTimeout(resolve, 1800));
  const publicVisible = (await evaluate(`(()=>{const controls=['adminDirectButton','adminSettingsButton','public75PlaylistButton','publicDatePlaylistButton'].map(id=>document.getElementById(id));return controls.some(button=>button&&button.getClientRects().length>0&&getComputedStyle(button).display!=='none')})()`)).result.result.value;
  if (publicVisible) throw new Error('Playlist controls are visible to an unauthenticated viewer');

  console.log('Public playlist UI tests passed');
  socket.close();
  activeSocket = null;
}

main().catch(error => {
  if (activeSocket) activeSocket.close();
  console.error(error);
  process.exitCode = 1;
});
