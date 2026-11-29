'use strict';

async function main() {
  const port = process.env.DSL_DEBUG_PORT || '9254';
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
    if (location.search.includes('ui-auth')) localStorage.setItem('dslAdminDeviceSessionV1','ui-test-session');
    const originalFetch=window.fetch.bind(window);
    window.fetch=(url,options={})=>{
      const text=String(url);
      if(text.includes('script.google.com')){
        let body={};try{body=JSON.parse(options.body||'{}')}catch(error){}
        if(body.action==='adminStatus')return Promise.resolve(new Response(JSON.stringify({status:'success',authenticated:true,sessions:[],currentSessionId:'ui-test'}),{status:200}));
        if(text.includes('action=getData')){const rows=[Array(21).fill(''),Array(21).fill(''),Array(21).fill('')];return Promise.resolve(new Response(JSON.stringify({status:'success',tracks2025:rows,tracks2026:rows}),{status:200}));}
      }
      return originalFetch(url,options);
    };
  ` });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:8767/?ui-auth=1' });
  await new Promise(resolve => setTimeout(resolve, 4500));
  const desktop = JSON.parse((await evaluate(`JSON.stringify((()=>{const button=document.getElementById('adminSettingsButton');button&&button.click();return {settingsVisible:!!button&&!button.classList.contains('hidden'),has75:!!document.getElementById('deviceCreate75Playlist'),hasDate:!!document.getElementById('deviceCreateDatePlaylist'),hasAdminLink:!!document.querySelector('.device-settings-panel a[href="admin.html"]')}})())`)).result.result.value);
  if (!desktop.settingsVisible || !desktop.has75 || !desktop.hasDate || desktop.hasAdminLink) throw new Error('Authenticated public controls are incorrect: '+JSON.stringify(desktop));

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  const mobile = JSON.parse((await evaluate(`JSON.stringify((()=>{const a=document.getElementById('deviceCreate75Playlist'),b=document.getElementById('deviceCreateDatePlaylist'),panel=document.querySelector('.device-settings-panel');return {a:a&&a.getBoundingClientRect().height,b:b&&b.getBoundingClientRect().height,overflow:panel&&panel.scrollWidth>panel.clientWidth}})())`)).result.result.value);
  if (mobile.a < 44 || mobile.b < 44 || mobile.overflow) throw new Error('Mobile playlist controls are not touch-safe: '+JSON.stringify(mobile));

  await evaluate(`localStorage.removeItem('dslAdminDeviceSessionV1')`);
  await send('Page.navigate', { url: 'http://127.0.0.1:8767/?ui-public=1' });
  await new Promise(resolve => setTimeout(resolve, 1800));
  const publicVisible = (await evaluate(`(()=>{const button=document.getElementById('adminSettingsButton');return !!button&&!button.classList.contains('hidden')})()`)).result.result.value;
  if (publicVisible) throw new Error('Playlist settings are visible to an unauthenticated viewer');

  console.log('Public playlist UI tests passed');
  socket.close();
}

main().catch(error => { console.error(error); process.exitCode = 1; });
