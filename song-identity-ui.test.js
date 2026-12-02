'use strict';

let activeSocket = null;

async function main() {
  const port = process.env.DSL_DEBUG_PORT || '9260';
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
  const tab = tabs.find(item => item.type === 'page');
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  activeSocket = socket;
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

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(()=>{
    localStorage.setItem('dslAdminDeviceSessionV1','identity-ui-session');
    const makeRow=(title,artist,reg,removed,id,album)=>{const row=Array(21).fill('');row[0]=title;row[1]=artist;row[6]=reg;row[7]=removed;row[8]='10';row[12]='https://open.spotify.com/track/'+id;row[14]=id;row[15]=row[12];row[19]=album;row[20]='203000';return row};
    const rows2025=[Array(21).fill(''),makeRow('群青謳歌','Eve','11/08','12/31','1eb9Vvbbk2OgI0CbyMmBkw','群青讃歌'),makeRow('群青','YOASOBI','12/23','12/28','0T4AitQuq8IJhWBWuZwkFA','THE BOOK')];
    const rows2026=[Array(21).fill(''),makeRow('1000日間','乃紫','08/12','11/21','3HGHvxci8vnRg7RZ5E6lzi','1000日間'),makeRow('群青讃歌','Eve','12/02','','1eb9Vvbbk2OgI0CbyMmBkw','廻人')];
    const csv=rows=>rows.map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(',')).join('\\n');
    const originalFetch=window.fetch.bind(window);
    window.fetch=(url,options={})=>{
      const text=String(url);
      if(text.includes('docs.google.com/spreadsheets'))return Promise.resolve(new Response(csv(text.includes('gid=79005521')?rows2026:rows2025),{status:200,headers:{'Content-Type':'text/csv'}}));
      if(text.includes('script.google.com')){let body={};try{body=JSON.parse(options.body||'{}')}catch(error){}if(body.action==='adminStatus')return Promise.resolve(new Response(JSON.stringify({status:'success',authenticated:true}),{status:200}));}
      return originalFetch(url,options);
    };
  })();
  ` });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  await send('Page.navigate', { url: 'http://127.0.0.1:8768/?identity-ui=1' });
  await new Promise(resolve => setTimeout(resolve, 3500));

  const readinessResponse = await evaluate(`JSON.stringify({url:location.href,ready:document.readyState,tracks:typeof tracks,masters:typeof masters,identity:typeof window.DSL_SONG_IDENTITY,title:document.title,body:(document.body?.innerText||'').slice(0,120)})`);
  const readiness = readinessResponse.result && readinessResponse.result.result && readinessResponse.result.result.value;
  if (!readiness || JSON.parse(readiness).masters === 'undefined') {
    socket.close();
    throw new Error('DSL did not initialize: ' + JSON.stringify({ readinessResponse, exceptions }));
  }

  const evaluation = await evaluate(`JSON.stringify((()=>{
    const eve=masters.filter(song=>song.spotifyTrackId==='1eb9Vvbbk2OgI0CbyMmBkw');
    const yoasobi=masters.filter(song=>song.spotifyTrackId==='0T4AitQuq8IJhWBWuZwkFA');
    document.getElementById('timelineSearch').value='群青';
    renderTimeline();
    const timeline=[...document.querySelectorAll('#timelineList [data-song-title]')].map(row=>({title:row.dataset.songTitle,artist:row.dataset.songArtist}));
    openModal('1000日間','乃紫');
    const modal=document.getElementById('modalContent').innerText;
    closeModal();
    const direct=document.getElementById('adminDirectButton'),settings=document.getElementById('adminSettingsButton'),visible=element=>!!element&&element.getClientRects().length>0&&getComputedStyle(element).display!=='none';
    return {eve:eve.map(song=>({title:song.title,history:song.history.length,totalDays:song.totalDays})),yoasobi:yoasobi.map(song=>song.title),aliasEqual:songKey('群青謳歌','Eve')===songKey('群青讃歌','Eve'),different:songKey('群青','YOASOBI')!==songKey('群青讃歌','Eve'),timeline,modalOccurrences:(modal.match(/1000日間/g)||[]).length,directVisible:visible(direct),settingsVisible:visible(settings),directHref:direct&&direct.getAttribute('href'),overflow:document.documentElement.scrollWidth-innerWidth};
  })())`);
  if (evaluation.result.exceptionDetails || !evaluation.result.result || typeof evaluation.result.result.value !== 'string') {
    throw new Error('Browser evaluation failed: ' + JSON.stringify(evaluation.result.exceptionDetails || evaluation.result.result));
  }
  const result = JSON.parse(evaluation.result.result.value);

  if (result.eve.length !== 1 || result.eve[0].title !== '群青讃歌' || result.eve[0].history !== 2) throw new Error('Spotify aliases were not merged: ' + JSON.stringify(result));
  if (result.yoasobi.length !== 1 || !result.aliasEqual || !result.different) throw new Error('Distinct songs were confused: ' + JSON.stringify(result));
  if (result.timeline.length !== 1 || result.timeline[0].title !== '群青' || result.timeline[0].artist !== 'YOASOBI') throw new Error('Exact title search is not isolated: ' + JSON.stringify(result));
  if (result.modalOccurrences !== 1) throw new Error('Duplicate title/album labels remain: ' + JSON.stringify(result));
  if (!result.directVisible || !result.settingsVisible || result.directHref !== 'admin.html' || result.overflow > 1) throw new Error('Mobile admin controls are incorrect: ' + JSON.stringify(result));

  console.log('Song identity UI tests passed');
  socket.close();
  activeSocket = null;
}

main().catch(error => {
  if (activeSocket) activeSocket.close();
  console.error(error);
  process.exitCode = 1;
});
