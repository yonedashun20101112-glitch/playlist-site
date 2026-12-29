(() => {
  'use strict';

  const REFRESH_INTERVAL = 5 * 60 * 1000;
  const REFRESH_THROTTLE = 30 * 1000;
  const ADMIN_SESSION_KEY = 'dslAdminDeviceSessionV1';
  let refreshPromise = null;
  let lastFetchAt = 0;

  function switchRegistrationYear() {
    const select = document.getElementById('inputYear');
    if (!DSL_YEAR_RESET.started() || select.querySelector('[value="2027"]')) return;
    select.add(new Option('2027年度', '2027'), 0);
    select.value = '2027';
    const previous = document.getElementById('year-2026');
    const next = previous.cloneNode(false);
    next.id = 'year-2027';
    next.dataset.year = next.textContent = '2027';
    next.onclick = () => { yearFilter = '2027'; monthFilter = 'all'; renderTable(); };
    previous.after(next);
    updateOut();
  }

  function setSyncStatus(text, updatedAt) {
    const element = document.getElementById('sync');
    if (!element) return;
    element.textContent = text;
    element.title = updatedAt
      ? '最終データ更新: ' + updatedAt.toLocaleString('ja-JP')
      : '最新データを取得';
  }

  init = async function refreshPublicData(options = {}) {
    switchRegistrationYear();
    const force = !!options.force;
    const initial = !tracks.length;
    if (refreshPromise) return refreshPromise;
    if (!force && lastFetchAt && Date.now() - lastFetchAt < REFRESH_THROTTLE) return true;

    refreshPromise = (async () => {
      if (initial) showLoad(true, 'データ読み込み中...');
      setSyncStatus('更新中');
      try {
        if (typeof window.DSL_INVALIDATE_PUBLIC_DATA === 'function') {
          window.DSL_INVALIDATE_PUBLIC_DATA();
        }
        const [data2025, data2026] = await Promise.all([
          getText(URLS.y2025),
          getText(URLS.y2026)
        ]);
        buildTracks(data2025, data2026, await window.DSL_PUBLIC_2027_CSV());
        localStorage.setItem('tracks', JSON.stringify(tracks));
        lastFetchAt = Date.now();
        window.DSL_LAST_DATA_UPDATE_AT = lastFetchAt;
        const updatedAt = new Date(lastFetchAt);
        setSyncStatus(
          '更新 ' + updatedAt.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }),
          updatedAt
        );
        renderAll();
        if (isSceneActive('calendar')) updateOsakaWeather();
        return true;
      } catch (error) {
        console.error(error);
        if (initial) {
          try {
            tracks = JSON.parse(localStorage.getItem('tracks') || '[]');
          } catch (storageError) {
            tracks = [];
          }
        }
        for (const t of tracks) {
          const end = DSL_YEAR_RESET.endDate(t.year, t.removedDate);
          if (end !== t.removedDate) {
            t.removedDate = end;
            t.rawRem = '12/31';
            t.days = daysBetween(parseDate(t.regDate), parseDate(end));
          }
        }
        rebuildMasters();
        renderAll();
        setSyncStatus(initial && tracks.length ? '保存データ' : '更新失敗');
        return false;
      } finally {
        if (initial) showLoad(false);
        refreshPromise = null;
      }
    })();
    return refreshPromise;
  };

  function openDeviceSettings(authenticated) {
    const updated = window.DSL_LAST_DATA_UPDATE_AT
      ? new Date(window.DSL_LAST_DATA_UPDATE_AT).toLocaleString('ja-JP')
      : '未取得';
    const content = document.getElementById('modalContent');
    const today = new Date().toISOString().slice(0, 10);
    const adminTools = authenticated
      ? '<div class="device-playlist-tools"><a class="device-admin-action device-admin-open" href="admin.html"><i class="fa-solid fa-shield-halved"></i><span><b>DailySoundLog Admin</b><small>管理画面を開く</small></span><i class="fa-solid fa-chevron-right"></i></a><p>Spotifyプレイリスト</p>' +
        '<button id="deviceCreate75Playlist" class="btn device-playlist-button"><i class="fa-brands fa-spotify"></i><span><b>75分プレイリスト</b><small>登録中の曲から作成</small></span></button>' +
        '<div class="device-playlist-date"><input id="devicePlaylistDate" type="date" value="' + today + '"><button id="deviceCreateDatePlaylist" class="btn device-playlist-button"><i class="fa-solid fa-calendar-day"></i><span><b>日付指定</b><small>その日の在籍曲から作成</small></span></button></div>' +
        '<button id="deviceSpotifyReconnect" class="btn device-spotify-reconnect"><i class="fa-solid fa-rotate"></i>Spotify接続を更新</button></div>'
      : '<a class="device-admin-action" href="admin.html"><i class="fa-solid fa-shield-halved"></i>この端末を管理者認証</a>';
    content.innerHTML =
      '<div class="pr-10"><p class="text-[10px] text-emerald-300 font-black">端末設定</p>' +
      '<h3 class="text-xl font-black mt-1">DailySoundLog</h3></div>' +
      '<div class="device-settings-panel">' +
      '<div class="device-setting-row"><span>DataBank最終更新</span><b>' + esc(updated) + '</b></div>' +
      '<div class="device-setting-row"><span>管理端末</span><b>' + (authenticated ? '認証済み' : '未認証') + '</b></div>' +
      '<button id="deviceRefreshButton" class="btn w-full py-3 rounded-lg border border-zinc-800 bg-zinc-900 text-xs font-black"><i class="fa-solid fa-rotate mr-1"></i>最新データを取得</button>' +
      adminTools + '</div>';
    document.getElementById('modal').classList.remove('opacity-0', 'pointer-events-none');
    document.getElementById('deviceRefreshButton').onclick = () => init({ force: true, reason: 'manual' });
    if (authenticated && window.DSL_PUBLIC_PLAYLISTS) {
      document.getElementById('deviceCreate75Playlist').onclick = () => window.DSL_PUBLIC_PLAYLISTS.openSeventyFive();
      document.getElementById('deviceCreateDatePlaylist').onclick = () => window.DSL_PUBLIC_PLAYLISTS.openDate(document.getElementById('devicePlaylistDate').value);
      document.getElementById('deviceSpotifyReconnect').onclick = () => window.DSL_PUBLIC_PLAYLISTS.reconnect({ type: 'settings' });
    }
  }

  function ensureAdminSettingsButton() {
    let button = document.getElementById('adminSettingsButton');
    if (button) return button;
    const header = document.querySelector('.site-header');
    const navigation = header && header.querySelector('nav');
    if (!header || !navigation) return null;
    const controls = document.createElement('div');
    controls.className = 'public-admin-tools hidden';
    const direct = document.createElement('a');
    direct.id = 'adminDirectButton';
    direct.className = 'btn public-admin-link';
    direct.href = 'admin.html';
    direct.setAttribute('aria-label', '管理画面を開く');
    direct.title = '管理画面へ';
    direct.innerHTML = '<i class="fa-solid fa-shield-halved"></i>';
    button = document.createElement('button');
    button.id = 'adminSettingsButton';
    button.type = 'button';
    button.className = 'btn public-admin-settings';
    button.setAttribute('aria-label', '端末設定');
    button.title = '端末設定';
    button.innerHTML = '<i class="fa-solid fa-gear"></i>';
    controls.append(direct, button);
    header.insertBefore(controls, navigation);
    return button;
  }

  async function verifyAdminSession() {
    const token = localStorage.getItem(ADMIN_SESSION_KEY);
    const button = ensureAdminSettingsButton();
    const controls = button && button.closest('.public-admin-tools');
    if (!token) {
      window.DSL_PUBLIC_ADMIN_AUTHENTICATED = false;
      if (typeof window.DSL_SET_INLINE_ADMIN_ACCESS === 'function') window.DSL_SET_INLINE_ADMIN_ACCESS(false);
      if (controls) controls.classList.add('hidden');
      return false;
    }
    try {
      const response = await fetch(GAS_URL, {
        method: 'POST',
        mode: 'cors',
        cache: 'no-store',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'adminStatus', adminSession: token })
      });
      const result = await response.json();
      if (result.status !== 'success' || !result.authenticated) throw new Error('未認証');
      window.DSL_PUBLIC_ADMIN_AUTHENTICATED = true;
      if (typeof window.DSL_SET_INLINE_ADMIN_ACCESS === 'function') window.DSL_SET_INLINE_ADMIN_ACCESS(true);
      if (button) {
        if (controls) controls.classList.remove('hidden');
        button.onclick = () => openDeviceSettings(true);
      }
      return true;
    } catch (error) {
      window.DSL_PUBLIC_ADMIN_AUTHENTICATED = false;
      if (typeof window.DSL_SET_INLINE_ADMIN_ACCESS === 'function') window.DSL_SET_INLINE_ADMIN_ACCESS(false);
      if (controls) controls.classList.add('hidden');
      return false;
    }
  }

  function installControls() {
    const sync = document.getElementById('sync');
    if (sync) {
      sync.setAttribute('role', 'button');
      sync.setAttribute('tabindex', '0');
      sync.classList.add('cursor-pointer');
      sync.onclick = event => {
        event.stopPropagation();
        init({ force: true, reason: 'manual' });
      };
      sync.onkeydown = event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        init({ force: true, reason: 'manual' });
      };
    }

    const brand = document.querySelector('.brand-btn');
    if (brand) {
      let holdTimer = 0;
      const start = () => {
        clearTimeout(holdTimer);
        holdTimer = setTimeout(
          () => openDeviceSettings(!!window.DSL_PUBLIC_ADMIN_AUTHENTICATED),
          1200
        );
      };
      const cancel = () => clearTimeout(holdTimer);
      brand.addEventListener('pointerdown', start);
      brand.addEventListener('pointerup', cancel);
      brand.addEventListener('pointercancel', cancel);
      brand.addEventListener('pointerleave', cancel);
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      init({ reason: 'resume' });
      verifyAdminSession();
    });
    window.addEventListener('pageshow', () => verifyAdminSession());
    window.addEventListener('online', () => init({ force: true, reason: 'online' }));
    setInterval(() => {
      if (!document.hidden) init({ reason: 'interval' });
    }, REFRESH_INTERVAL);
  }

  document.addEventListener('DOMContentLoaded', () => {
    installControls();
    verifyAdminSession();
    const untilReset = DSL_YEAR_RESET.boundary - Date.now();
    if (untilReset > 0 && untilReset < 2147483647) {
      setTimeout(() => init({ force: true, reason: 'year-reset' }), untilReset);
    }
  });
})();
