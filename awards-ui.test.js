'use strict';

const fs = require('fs');
const path = require('path');

async function main() {
  const port = process.env.DSL_DEBUG_PORT || '9256';
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
  const tab = tabs.find(item => item.type === 'page');
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let nextId = 0;
  const pending = new Map();
  const exceptions = [];
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails);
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
  const capture = async name => {
    if (!process.env.DSL_CAPTURE_DIR) return;
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.mkdirSync(process.env.DSL_CAPTURE_DIR, { recursive: true });
    fs.writeFileSync(path.join(process.env.DSL_CAPTURE_DIR, name + '.png'), Buffer.from(shot.result.data, 'base64'));
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    (()=>{
    sessionStorage.setItem('introPlayed','1');
    if(location.pathname.endsWith('/admin.html')) localStorage.setItem('dslAdminDeviceSessionV1','awards-ui-session');
    const sampleRows=()=>{
      const rows=Array.from({length:9},()=>Array(21).fill(''));
      rows[1][0]='Title';rows[1][1]='Artist';
      rows[3][0]='夜に駆ける';rows[3][1]='YOASOBI';rows[3][6]='04/01';rows[3][7]='08/31';rows[3][8]='153';rows[3][11]='https://example.com/yoasobi.jpg';
      rows[4][0]='水平線';rows[4][1]='back number';rows[4][6]='05/01';rows[4][7]='10/31';rows[4][8]='184';
      rows[5][0]='HANABI';rows[5][1]='Mr.Children';rows[5][6]='01/01';rows[5][7]='';rows[5][8]='300';
      rows[6][0]='夜に駆ける';rows[6][1]='YOASOBI';rows[6][6]='11/01';rows[6][7]='11/30';rows[6][8]='30';
      rows[7][0]='シグナル';rows[7][1]='WANIMA';rows[7][6]='04/14';rows[7][7]='04/25';rows[7][8]='12';
      rows[8][0]='あの日、あの場所';rows[8][1]='WANIMA';rows[8][6]='07/23';rows[8][7]='08/03';rows[8][8]='12';
      return rows;
    };
    const csv=rows=>rows.map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(',')).join('\\n');
    const originalFetch=window.fetch.bind(window);
    window.fetch=(url,options={})=>{
      const text=String(url);
      if(text.includes('docs.google.com/spreadsheets'))return Promise.resolve(new Response(csv(sampleRows()),{status:200,headers:{'Content-Type':'text/csv'}}));
      if(text.includes('script.google.com')){
        let body={};try{body=JSON.parse(options.body||'{}')}catch(error){}
        const action=body.action||new URL(text).searchParams.get('action')||'';
        if(action==='getData')return Promise.resolve(new Response(JSON.stringify({status:'success',tracks2025:sampleRows(),tracks2026:sampleRows()}),{status:200}));
        if(action==='getAwards')return Promise.resolve(new Response(JSON.stringify({status:'success',years:{},topArtistTerms:{}}),{status:200}));
        if(action==='adminStatus')return Promise.resolve(new Response(JSON.stringify({status:'success',authenticated:true,sessions:[],currentSessionId:'ui',sheets:[{connected:true}],checkedAt:new Date().toISOString()}),{status:200}));
        if(action==='getAdminData')return Promise.resolve(new Response(JSON.stringify({status:'success',tracks2025:sampleRows(),tracks2026:sampleRows(),fetchedAt:new Date().toISOString()}),{status:200}));
        if(action==='getAwardsAdmin')return Promise.resolve(new Response(JSON.stringify({status:'success',years:{},topArtistTerms:{}}),{status:200}));
      }
      return originalFetch(url,options);
    };
    })();
  ` });

  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:8768/?awards-ui=1' });
  await new Promise(resolve => setTimeout(resolve, 4000));
  await evaluate(`document.getElementById('dslMovieSkip')?.click()`);
  await new Promise(resolve => setTimeout(resolve, 700));
  const switchResult = (await evaluate(`(()=>{try{switchScene('awards');return {ok:true,scene:document.getElementById('scene-awards')?.className}}catch(error){return {ok:false,error:error.stack||error.message}}})()`)).result.result.value;
  if (!switchResult.ok) throw new Error('Switching to DSL Awards failed: ' + switchResult.error + '\nPage exceptions: ' + exceptions.map(item => item.exception && item.exception.description || item.text).join('\n'));
  await new Promise(resolve => setTimeout(resolve, 250));
  const publicDesktop = JSON.parse((await evaluate(`JSON.stringify((()=>{document.querySelector('[data-awards-year="2025"]')?.click();const scene=document.getElementById('scene-awards'),winner=[...document.querySelectorAll('.award-tile')].find(card=>card.textContent.includes('最長登録楽曲賞'))?.querySelector('.award-winner b')?.textContent||'',wanima=[...document.querySelectorAll('.award-term')].find(card=>card.textContent.includes('2027')&&card.textContent.includes('WANIMA')),reason=wanima?.querySelector('details p')?.textContent||'';return {active:scene?.classList.contains('active'),tiles:document.querySelectorAll('.award-tile').length,terms:document.querySelectorAll('.award-term').length,winner,wanima:!!wanima,reasonLength:reason.length,home:!!document.getElementById('homeAwardsTeaser'),ranking:!!document.getElementById('rankingAwardsTeaser'),overflow:document.documentElement.scrollWidth>innerWidth}})())`)).result.result.value);
  if (!publicDesktop.active || publicDesktop.tiles !== 9 || publicDesktop.terms < 3 || !publicDesktop.winner || publicDesktop.winner === '該当なし' || !publicDesktop.wanima || publicDesktop.reasonLength < 500 || !publicDesktop.home || !publicDesktop.ranking || publicDesktop.overflow) {
    throw new Error('Public DSL Awards desktop UI is incorrect: ' + JSON.stringify(publicDesktop));
  }
  await capture('awards-public-desktop');

  const wanimaAward = JSON.parse((await evaluate(`JSON.stringify((()=>{document.querySelector('[data-awards-year="2026"]')?.click();const crown=document.querySelector('.awards-crown');return {winner:crown?.querySelector('strong')?.textContent||'',metric:crown?.querySelector('.awards-metric')?.textContent||'',reasonLength:crown?.querySelector('.awards-reason')?.textContent.length||0,status:document.querySelector('.awards-status')?.textContent||''}})())`)).result.result.value);
  if (wanimaAward.winner !== 'WANIMA' || !wanimaAward.metric.includes('2027年度') || wanimaAward.reasonLength < 500 || !wanimaAward.status.includes('次年度方針決定')) {
    throw new Error('WANIMA award announcement is incorrect: ' + JSON.stringify(wanimaAward));
  }

  await evaluate(`switchScene('table')`);
  const archiveMonth = JSON.parse((await evaluate(`JSON.stringify((()=>{const select=document.getElementById('archiveMonthSelect'),before=select?.value||'';document.querySelector('[data-month-step="1"]')?.click();const after=document.getElementById('archiveMonthSelect')?.value||'';return {exists:!!select,options:select?.options.length||0,before,after,slider:!!document.getElementById('monthOrbit'),overflow:document.documentElement.scrollWidth>innerWidth}})())`)).result.result.value);
  if (!archiveMonth.exists || archiveMonth.options < 2 || archiveMonth.before !== 'all' || archiveMonth.after === 'all' || archiveMonth.slider || archiveMonth.overflow) {
    throw new Error('Data Archive month picker is incorrect: ' + JSON.stringify(archiveMonth));
  }
  await evaluate(`switchScene('awards')`);

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  await new Promise(resolve => setTimeout(resolve, 150));
  await evaluate(`switchScene('table')`);
  const archiveMobile = JSON.parse((await evaluate(`JSON.stringify((()=>{const picker=document.querySelector('.archive-month-picker'),select=document.getElementById('archiveMonthSelect'),prev=document.querySelector('[data-month-step="-1"]'),next=document.querySelector('[data-month-step="1"]'),heading=document.querySelector('#monthlyStats h4')?.textContent||'';return {pickerWidth:picker?.getBoundingClientRect().width||0,selectHeight:select?.getBoundingClientRect().height||0,prevWidth:prev?.getBoundingClientRect().width||0,nextWidth:next?.getBoundingClientRect().width||0,heading,viewport:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth}})())`)).result.result.value);
  if (archiveMobile.pickerWidth > archiveMobile.viewport || archiveMobile.selectHeight < 34 || archiveMobile.prevWidth < 40 || archiveMobile.nextWidth < 40 || archiveMobile.heading.includes('全年度年') || archiveMobile.overflow) {
    throw new Error('Data Archive mobile month picker is incorrect: ' + JSON.stringify(archiveMobile));
  }
  await capture('data-archive-mobile');
  await evaluate(`switchScene('awards')`);
  const publicMobile = JSON.parse((await evaluate(`JSON.stringify((()=>{const tab=document.getElementById('tab-awards'),hero=document.querySelector('.awards-crown'),tile=document.querySelector('.award-tile');return {tabHeight:tab?.getBoundingClientRect().height,heroWidth:hero?.getBoundingClientRect().width,tileWidth:tile?.getBoundingClientRect().width,viewport:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth}})())`)).result.result.value);
  if (publicMobile.tabHeight < 40 || publicMobile.heroWidth > publicMobile.viewport + 1 || publicMobile.tileWidth >= publicMobile.viewport || publicMobile.overflow) {
    throw new Error('Public DSL Awards mobile UI is incorrect: ' + JSON.stringify(publicMobile));
  }
  await capture('awards-public-mobile');

  await evaluate(`switchScene('topartists')`);
  await new Promise(resolve => setTimeout(resolve, 250));
  const topArtist2027 = JSON.parse((await evaluate(`JSON.stringify((()=>{const area=document.getElementById('topArtistsArea'),reason=area?.querySelector('.award-reason-panel p')?.textContent||'';return {name:area?.querySelector('.award-name')?.textContent||'',preTerm:area?.querySelector('.award-preterm')?.textContent||'',reasonLength:reason.length,songs:area?.querySelectorAll('.award-song').length||0,overflow:document.documentElement.scrollWidth>innerWidth}})())`)).result.result.value);
  if (topArtist2027.name !== 'WANIMA' || !topArtist2027.preTerm.includes('2027年1月1日') || !topArtist2027.preTerm.includes('一曲以上登録') || topArtist2027.reasonLength < 500 || topArtist2027.songs < 2 || topArtist2027.overflow) {
    throw new Error('2027 TOP artist UI is incorrect: ' + JSON.stringify(topArtist2027));
  }
  await capture('top-artist-2027-mobile');

  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:8768/admin.html?awards-ui=1' });
  await new Promise(resolve => setTimeout(resolve, 3200));
  await evaluate(`document.querySelector('[data-view="awards"]')?.click()`);
  await new Promise(resolve => setTimeout(resolve, 150));
  const adminDesktop = JSON.parse((await evaluate(`JSON.stringify((()=>{const view=document.getElementById('view-awards'),termArtist=document.getElementById('awardsTermArtists')?.value||'',termReason=document.querySelector('[data-term-reason="WANIMA"]')?.value||'';return {active:view?.classList.contains('active'),objective:document.querySelectorAll('.admin-award-row').length,editors:document.querySelectorAll('.subjective-editor').length,candidates:document.querySelectorAll('.admin-candidate-group').length,manualControls:document.querySelectorAll('#awardsSaveDraft,#awardsPublish,#awardsCorrect,#awardsFinalize').length,termArtist,termReasonLength:termReason.length,overflow:document.documentElement.scrollWidth>innerWidth}})())`)).result.result.value);
  if (!adminDesktop.active || adminDesktop.objective !== 9 || adminDesktop.editors !== 0 || adminDesktop.candidates !== 0 || adminDesktop.manualControls !== 0 || adminDesktop.termArtist !== 'WANIMA' || adminDesktop.termReasonLength < 500 || adminDesktop.overflow) {
    throw new Error('Admin DSL Awards desktop UI is incorrect: ' + JSON.stringify(adminDesktop));
  }

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  await new Promise(resolve => setTimeout(resolve, 150));
  const adminMobile = JSON.parse((await evaluate(`JSON.stringify((()=>{const buttons=[...document.querySelectorAll('.mobile-nav button')];return {nav:buttons.length,minWidth:Math.min(...buttons.map(button=>button.getBoundingClientRect().width)),overflow:document.documentElement.scrollWidth>innerWidth}})())`)).result.result.value);
  if (adminMobile.nav !== 6 || adminMobile.minWidth < 50 || adminMobile.overflow) throw new Error('Admin DSL Awards mobile UI is incorrect: ' + JSON.stringify(adminMobile));

  const adminMobileViews = JSON.parse((await evaluate(`JSON.stringify((()=>{
    const names=[...new Set([...document.querySelectorAll('.mobile-nav [data-view]')].map(button=>button.dataset.view))];
    const views=names.map(name=>{
      document.querySelector('.mobile-nav [data-view="'+name+'"]')?.click();
      const active=document.getElementById('view-'+name),rect=active?.getBoundingClientRect();
      return {name,active:active?.classList.contains('active'),left:rect?.left,right:rect?.right,width:rect?.width,overflow:document.documentElement.scrollWidth-innerWidth};
    });
    document.getElementById('newSongButton')?.click();
    const modal=document.querySelector('#modal .modal-box'),rect=modal?.getBoundingClientRect();
    const fields=[...document.querySelectorAll('#songForm input,#songForm select')].map(field=>field.getBoundingClientRect()).map(box=>({left:box.left,right:box.right,width:box.width}));
    return {views,modal:{visible:!!modal&&!document.getElementById('modal')?.classList.contains('hidden'),left:rect?.left,right:rect?.right,width:rect?.width,overflow:document.documentElement.scrollWidth-innerWidth},fields};
  })())`)).result.result.value);
  const badView = adminMobileViews.views.find(view => !view.active || view.left < -1 || view.right > 391 || view.overflow > 1);
  const badField = adminMobileViews.fields.find(field => field.left < -1 || field.right > 391 || field.width > 390);
  if (badView || badField || !adminMobileViews.modal.visible || adminMobileViews.modal.left < -1 || adminMobileViews.modal.right > 391 || adminMobileViews.modal.overflow > 1) {
    throw new Error('Admin mobile views exceed the viewport: ' + JSON.stringify(adminMobileViews));
  }
  await evaluate(`(()=>{document.getElementById('modalClose')?.click();document.querySelector('.mobile-nav [data-view="awards"]')?.click()})()`);
  await new Promise(resolve => setTimeout(resolve, 150));
  await capture('awards-admin-mobile');

  console.log('DSL Awards UI tests passed');
  socket.close();
}

main().catch(error => { console.error(error); process.exitCode = 1; });
