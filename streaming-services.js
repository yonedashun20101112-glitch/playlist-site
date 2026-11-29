(() => {
  const META_KEY = 'dslStreamingMetadataV1';
  const CONFIG_KEY = 'dslStreamingConfigV1';
  const ACCESS_KEY = 'dslSpotifyAccessToken';
  const EXPIRES_KEY = 'dslSpotifyAccessExpiresAt';
  const REFRESH_KEY = 'dslSpotifyRefreshToken';
  const AUTH_KEY = 'dslSpotifyAuthRequest';
  const PENDING_KEY = 'dslSpotifyPendingAction';
  const SPOTIFY_SCOPES = ['playlist-modify-private'];
  const DEFAULT_CONFIG = {
    clientId: '',
    migration: {
      from: 'Apple Music',
      to: 'Spotify Premium',
      year: '2026',
      date: ''
    }
  };

  let streamingMetadata = readJson(localStorage, META_KEY, {});
  let streamingConfig = mergeConfig(readJson(localStorage, CONFIG_KEY, {}));
  let spotifyDraft = {};
  let lookupTimer = 0;
  let resumingSpotifyAction = false;

  function readJson(storage, key, fallback) {
    try {
      const value = JSON.parse(storage.getItem(key) || 'null');
      return value && typeof value === 'object' ? value : fallback;
    } catch (error) {
      return fallback;
    }
  }

  function mergeConfig(value) {
    return {
      ...DEFAULT_CONFIG,
      ...(value || {}),
      migration: {
        ...DEFAULT_CONFIG.migration,
        ...((value && value.migration) || {})
      }
    };
  }

  function saveConfig() {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(streamingConfig));
  }

  function saveMetadata() {
    localStorage.setItem(META_KEY, JSON.stringify(streamingMetadata));
  }

  function metadataKey(title, artist) {
    return songKey(title, artist);
  }

  function stableHash(value) {
    let hash = 2166136261;
    for (const character of String(value || '')) {
      hash ^= character.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function dslTrackId(title, artist) {
    return 'dsl_' + stableHash(norm(title) + '|||' + norm(artist));
  }

  function cleanValue(value) {
    const text = String(value || '').trim();
    return text === '0' || text === '#' ? '' : text;
  }

  function spotifyTrackId(value) {
    const text = cleanValue(value);
    const uri = text.match(/^spotify:track:([A-Za-z0-9]+)$/i);
    if (uri) return uri[1];
    try {
      const url = new URL(text);
      const match = url.pathname.match(/\/track\/([A-Za-z0-9]+)/i);
      return match ? match[1] : '';
    } catch (error) {
      return '';
    }
  }

  function appleMusicTrackId(value) {
    const text = cleanValue(value);
    try {
      const url = new URL(text);
      const queryId = url.searchParams.get('i');
      const songPath = url.pathname.match(/\/song\/[^/]+\/(\d+)\/?$/);
      return queryId || (songPath ? songPath[1] : '');
    } catch (error) {
      return '';
    }
  }

  function providerFromUrl(value) {
    const text = cleanValue(value);
    if (spotifyTrackId(text)) return 'spotify';
    if (/music\.apple\.com/i.test(text)) return 'appleMusic';
    return text ? 'other' : '';
  }

  function formatDuration(milliseconds) {
    const total = Math.max(0, Math.round((Number(milliseconds) || 0) / 1000));
    if (!total) return '';
    return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
  }

  function mergeStreamingValues(...values) {
    return values.reduce((result, value) => {
      Object.entries(value || {}).forEach(([key, item]) => {
        if (item !== undefined && item !== null && item !== '') result[key] = item;
      });
      return result;
    }, {});
  }

  function rowStreamingValues(row) {
    const legacy = cleanValue(row.legacyLink || row.link);
    const provider = providerFromUrl(legacy);
    const direct = {
      dslTrackId: cleanValue(row.dslTrackId),
      spotifyTrackId: cleanValue(row.spotifyTrackId),
      spotifyUrl: cleanValue(row.spotifyUrl),
      appleMusicId: cleanValue(row.appleMusicId),
      appleMusicUrl: cleanValue(row.appleMusicUrl),
      isrc: cleanValue(row.isrc).toUpperCase(),
      album: cleanValue(row.album),
      durationMs: Number(row.durationMs) || ''
    };
    if (provider === 'spotify') {
      direct.spotifyTrackId = direct.spotifyTrackId || spotifyTrackId(legacy);
      direct.spotifyUrl = direct.spotifyUrl || legacy;
    } else if (provider === 'appleMusic') {
      direct.appleMusicId = direct.appleMusicId || appleMusicTrackId(legacy);
      direct.appleMusicUrl = direct.appleMusicUrl || legacy;
    } else if (legacy) {
      direct.otherUrl = legacy;
    }
    return direct;
  }

  function normalizeTrackStreaming(row) {
    if (!row) return row;
    if (!row.legacyLink) row.legacyLink = cleanValue(row.link);
    const key = metadataKey(row.title, row.artist);
    const values = mergeStreamingValues(
      { dslTrackId: dslTrackId(row.title, row.artist) },
      streamingMetadata[key],
      rowStreamingValues(row)
    );
    values.spotifyTrackId = values.spotifyTrackId || spotifyTrackId(values.spotifyUrl);
    values.spotifyUrl = values.spotifyUrl || (values.spotifyTrackId ? 'https://open.spotify.com/track/' + values.spotifyTrackId : '');
    values.appleMusicId = values.appleMusicId || appleMusicTrackId(values.appleMusicUrl);
    Object.assign(row, values);
    row.streaming = values;
    row.link = values.spotifyUrl || values.appleMusicUrl || values.otherUrl || row.legacyLink || '#';
    streamingMetadata[key] = mergeStreamingValues(streamingMetadata[key], values);
    return row;
  }

  function aggregateMasterStreaming(master) {
    const values = (master.history || []).reduce((result, row) => mergeStreamingValues(result, rowStreamingValues(row), row.streaming), {
      dslTrackId: dslTrackId(master.title, master.artist)
    });
    values.spotifyTrackId = values.spotifyTrackId || spotifyTrackId(values.spotifyUrl);
    values.spotifyUrl = values.spotifyUrl || (values.spotifyTrackId ? 'https://open.spotify.com/track/' + values.spotifyTrackId : '');
    values.appleMusicId = values.appleMusicId || appleMusicTrackId(values.appleMusicUrl);
    master.streaming = values;
    Object.assign(master, values);
    master.link = values.spotifyUrl || values.appleMusicUrl || values.otherUrl || master.link || '#';
    streamingMetadata[metadataKey(master.title, master.artist)] = mergeStreamingValues(streamingMetadata[metadataKey(master.title, master.artist)], values);
  }

  function attachOptionalColumns(csvText, year) {
    const rows = csv(csvText);
    rows.slice(1).forEach((columns, index) => {
      const row = tracks.find(item => item.year === year && item.sourceIndex === index + 2);
      if (!row) return;
      Object.assign(row, {
        dslTrackId: cleanValue(columns[13]),
        spotifyTrackId: cleanValue(columns[14]),
        spotifyUrl: cleanValue(columns[15]),
        appleMusicId: cleanValue(columns[16]),
        appleMusicUrl: cleanValue(columns[17]),
        isrc: cleanValue(columns[18]),
        album: cleanValue(columns[19]),
        durationMs: Number(columns[20]) || 0
      });
    });
  }

  const rebuildMastersBeforeStreaming = rebuildMasters;
  rebuildMasters = function () {
    tracks.forEach(normalizeTrackStreaming);
    rebuildMastersBeforeStreaming();
    masters.forEach(aggregateMasterStreaming);
    saveMetadata();
  };

  const buildTracksBeforeStreaming = buildTracks;
  buildTracks = function (csv2025, csv2026) {
    buildTracksBeforeStreaming(csv2025, csv2026);
    attachOptionalColumns(csv2025, '2025');
    attachOptionalColumns(csv2026, '2026');
    rebuildMasters();
  };

  function redirectUri() {
    return location.origin + location.pathname;
  }

  function randomString(length = 64) {
    const bytes = crypto.getRandomValues(new Uint8Array(length));
    return Array.from(bytes, byte => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~'[byte % 66]).join('');
  }

  function base64Url(bytes) {
    let binary = '';
    new Uint8Array(bytes).forEach(byte => { binary += String.fromCharCode(byte); });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function codeChallenge(verifier) {
    return base64Url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  }

  function storeTokens(payload) {
    if (payload.access_token) sessionStorage.setItem(ACCESS_KEY, payload.access_token);
    if (payload.expires_in) sessionStorage.setItem(EXPIRES_KEY, String(Date.now() + payload.expires_in * 1000 - 30000));
    if (payload.refresh_token) localStorage.setItem(REFRESH_KEY, payload.refresh_token);
  }

  function currentAccessToken() {
    const token = sessionStorage.getItem(ACCESS_KEY);
    const expiresAt = Number(sessionStorage.getItem(EXPIRES_KEY) || 0);
    return token && expiresAt > Date.now() ? token : '';
  }

  async function refreshSpotifyAccess() {
    const refreshToken = localStorage.getItem(REFRESH_KEY);
    if (!streamingConfig.clientId || !refreshToken) return '';
    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: streamingConfig.clientId,
        grant_type: 'refresh_token',
        refresh_token: refreshToken
      })
    });
    if (!response.ok) return '';
    const payload = await response.json();
    storeTokens(payload);
    return currentAccessToken();
  }

  async function beginSpotifyAuthorization(pendingAction) {
    if (!streamingConfig.clientId) {
      openSpotifySettings('SpotifyのClient IDを設定すると接続できます。');
      return null;
    }
    const verifier = randomString(72);
    const state = randomString(24);
    sessionStorage.setItem(AUTH_KEY, JSON.stringify({ verifier, state, pendingAction: pendingAction || null }));
    const parameters = new URLSearchParams({
      client_id: streamingConfig.clientId,
      response_type: 'code',
      redirect_uri: redirectUri(),
      code_challenge_method: 'S256',
      code_challenge: await codeChallenge(verifier),
      state,
      scope: SPOTIFY_SCOPES.join(' '),
      show_dialog: 'false'
    });
    location.assign('https://accounts.spotify.com/authorize?' + parameters.toString());
    return null;
  }

  async function ensureSpotifyAccess(pendingAction) {
    return currentAccessToken() || await refreshSpotifyAccess() || await beginSpotifyAuthorization(pendingAction);
  }

  async function handleSpotifyCallback() {
    const parameters = new URLSearchParams(location.search);
    const code = parameters.get('code');
    const state = parameters.get('state');
    const error = parameters.get('error');
    if (!code && !error) return;
    const request = readJson(sessionStorage, AUTH_KEY, {});
    history.replaceState({}, document.title, redirectUri());
    if (error) {
      sessionStorage.removeItem(AUTH_KEY);
      setTimeout(() => alert('Spotifyへの接続がキャンセルされました。'), 0);
      return;
    }
    if (!request.verifier || request.state !== state) {
      setTimeout(() => alert('Spotify認証の確認情報が一致しませんでした。もう一度接続してください。'), 0);
      return;
    }
    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: streamingConfig.clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri(),
        code_verifier: request.verifier
      })
    });
    if (!response.ok) throw new Error('Spotify認証を完了できませんでした。');
    storeTokens(await response.json());
    sessionStorage.removeItem(AUTH_KEY);
    if (request.pendingAction) sessionStorage.setItem(PENDING_KEY, JSON.stringify(request.pendingAction));
    renderMigrationBar();
  }

  async function spotifyApi(path, options = {}, retry = true) {
    const token = await ensureSpotifyAccess(options.pendingAction);
    if (!token) return null;
    const headers = { ...(options.headers || {}), Authorization: 'Bearer ' + token };
    if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    const response = await fetch('https://api.spotify.com/v1' + path, { ...options, headers });
    if (response.status === 401 && retry) {
      sessionStorage.removeItem(ACCESS_KEY);
      const refreshed = await refreshSpotifyAccess();
      if (refreshed) return spotifyApi(path, options, false);
    }
    if (response.status === 429) throw new Error('Spotify APIの利用上限に達しました。少し待ってから再試行してください。');
    if (!response.ok) throw new Error('Spotify APIで処理できませんでした（' + response.status + '）。');
    if (response.status === 204) return {};
    return response.json();
  }

  async function fetchSpotifyTrack(id, interactive = false) {
    if (!id) return null;
    let token = currentAccessToken();
    if (!token) token = await refreshSpotifyAccess();
    if (!token && !interactive) return null;
    if (!token) token = await ensureSpotifyAccess({ type: 'registration', trackId: id });
    if (!token) return null;
    const response = await fetch('https://api.spotify.com/v1/tracks/' + encodeURIComponent(id), {
      headers: { Authorization: 'Bearer ' + token }
    });
    if (!response.ok) return null;
    return response.json();
  }

  function spotifyTrackMetadata(item) {
    if (!item) return {};
    return {
      spotifyTrackId: cleanValue(item.id),
      spotifyUrl: cleanValue(item.external_urls && item.external_urls.spotify),
      isrc: cleanValue(item.external_ids && item.external_ids.isrc).toUpperCase(),
      album: cleanValue(item.album && item.album.name),
      durationMs: Number(item.duration_ms) || 0,
      title: cleanValue(item.name),
      artist: Array.isArray(item.artists) ? item.artists.map(artist => artist.name).join(', ') : '',
      img: cleanValue(item.album && item.album.images && item.album.images[0] && item.album.images[0].url)
    };
  }

  function durationInputValue(milliseconds) {
    const total = Math.max(0, Math.round((Number(milliseconds) || 0) / 1000));
    return total ? Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0') : '';
  }

  function durationMilliseconds(value) {
    const text = String(value || '').trim();
    if (!text) return 0;
    if (/^\d+$/.test(text)) return Number(text);
    const match = text.match(/^(\d+):([0-5]\d)$/);
    return match ? (Number(match[1]) * 60 + Number(match[2])) * 1000 : 0;
  }

  function registrationMetadataFields() {
    return {
      spotifyTrackId: cleanValue($('inputSpotifyTrackId') && $('inputSpotifyTrackId').value),
      album: cleanValue($('inputAlbum') && $('inputAlbum').value),
      durationMs: durationMilliseconds($('inputDuration') && $('inputDuration').value) || '',
      isrc: cleanValue($('inputIsrc') && $('inputIsrc').value).toUpperCase()
    };
  }

  function fillRegistrationFields(data) {
    if (!data) return;
    if (data.title) $('inputTitle').value = data.title;
    if (data.artist) $('inputArtist').value = data.artist;
    if (data.img) $('inputImg').value = data.img;
    if ($('inputSpotifyTrackId') && data.spotifyTrackId) $('inputSpotifyTrackId').value = data.spotifyTrackId;
    if ($('inputAlbum') && data.album) $('inputAlbum').value = data.album;
    if ($('inputDuration') && data.durationMs) $('inputDuration').value = durationInputValue(data.durationMs);
    if ($('inputIsrc') && data.isrc) $('inputIsrc').value = data.isrc;
  }

  function clearRegistrationMetadataFields() {
    ['inputSpotifyTrackId', 'inputAlbum', 'inputDuration', 'inputIsrc'].forEach(id => {
      const input = $(id);
      if (input) input.value = '';
    });
  }

  function showRegistrationConnect(trackId) {
    const status = $('streamingLinkStatus');
    if (!status) return;
    status.className = 'streaming-link-status spotify';
    status.innerHTML = '<i class="fa-brands fa-spotify"></i><span>Track IDを確認しました。接続すると曲情報を自動入力できます。</span><button id="spotifyRegistrationConnect" type="button" class="btn streaming-connect-button">接続</button>';
    $('spotifyRegistrationConnect').onclick = () => beginSpotifyAuthorization({ type: 'registration', trackId });
  }

  async function loadSpotifyRegistrationMetadata(link) {
    const id = spotifyTrackId(link);
    if (!id) return null;
    const status = $('streamingLinkStatus');
    if (status) {
      status.className = 'streaming-link-status spotify';
      status.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>Spotifyの楽曲情報を確認中';
    }
    const item = await fetchSpotifyTrack(id, false);
    const data = mergeStreamingValues({
      spotifyTrackId: id,
      spotifyUrl: 'https://open.spotify.com/track/' + id
    }, spotifyTrackMetadata(item));
    spotifyDraft = mergeStreamingValues(spotifyDraft, data);
    fillRegistrationFields(data);
    if (status) {
      const details = [data.album, formatDuration(data.durationMs), data.isrc ? 'ISRC ' + data.isrc : ''].filter(Boolean).join(' / ');
      if (data.artist) {
        status.innerHTML = '<i class="fa-solid fa-circle-check"></i><span>Spotifyから自動入力しました' + (details ? ' / ' + esc(details) : '') + '</span>';
      } else {
        showRegistrationConnect(id);
      }
    }
    return data;
  }

  function updateLinkStatus() {
    const input = $('inputLink');
    const status = $('streamingLinkStatus');
    if (!input || !status) return;
    const value = input.value.trim();
    const provider = providerFromUrl(value);
    spotifyDraft = provider === 'spotify' ? {
      spotifyTrackId: spotifyTrackId(value),
      spotifyUrl: value
    } : provider === 'appleMusic' ? {
      appleMusicId: appleMusicTrackId(value),
      appleMusicUrl: value
    } : value ? { otherUrl: value } : {};
    clearRegistrationMetadataFields();
    clearTimeout(lookupTimer);
    if (provider === 'spotify') {
      if ($('inputSpotifyTrackId')) $('inputSpotifyTrackId').value = spotifyDraft.spotifyTrackId;
      status.className = 'streaming-link-status spotify';
      status.innerHTML = '<i class="fa-brands fa-spotify"></i><span>Spotify Track ID: ' + esc(spotifyDraft.spotifyTrackId) + '</span>';
      lookupTimer = setTimeout(() => loadSpotifyRegistrationMetadata(value), 320);
    } else if (provider === 'appleMusic') {
      status.className = 'streaming-link-status apple';
      status.innerHTML = '<i class="fa-brands fa-apple"></i><span>Apple Musicリンクとして保持します。Spotifyリンク追加後はSpotifyを優先します。</span>';
    } else {
      status.className = 'streaming-link-status';
      status.innerHTML = value ? '<i class="fa-solid fa-link"></i><span>外部楽曲リンクとして保持します。</span>' : '<i class="fa-brands fa-spotify"></i><span>Spotify楽曲URLを貼るとTrack IDを確認します。</span>';
    }
  }

  function installRegistrationUI() {
    const input = $('inputLink');
    if (!input || $('streamingLinkStatus')) return;
    input.placeholder = 'Spotify楽曲URL（Apple Musicも保持可能）';
    const status = document.createElement('div');
    status.id = 'streamingLinkStatus';
    status.className = 'streaming-link-status';
    status.innerHTML = '<i class="fa-brands fa-spotify"></i><span>Spotify楽曲URLを貼るとTrack IDを確認します。</span>';
    input.parentElement.appendChild(status);
    const fields = document.createElement('div');
    fields.id = 'streamingMetadataFields';
    fields.className = 'streaming-metadata-fields';
    fields.innerHTML = '<label>Spotify Track ID<input id="inputSpotifyTrackId" autocomplete="off" placeholder="自動取得・編集可"></label><label>アルバム<input id="inputAlbum" autocomplete="off" placeholder="自動取得・編集可"></label><label>再生時間<input id="inputDuration" inputmode="numeric" autocomplete="off" placeholder="例 3:45"></label><label>ISRC<input id="inputIsrc" autocomplete="off" placeholder="自動取得・編集可"></label>';
    input.parentElement.appendChild(fields);
    input.addEventListener('input', updateLinkStatus);
  }

  function migrationDateLabel() {
    const value = streamingConfig.migration.date;
    if (!value) return '正式移行日は未設定';
    const parts = value.split('-').map(Number);
    return parts[0] + '年' + parts[1] + '月' + parts[2] + '日移行';
  }

  function installMigrationBar() {
    const card = $('historyDate') && $('historyDate').closest('.chronical-card');
    if (!card || $('streamingMigrationBar')) return;
    const bar = document.createElement('div');
    bar.id = 'streamingMigrationBar';
    bar.className = 'streaming-migration-bar';
    bar.innerHTML = '<span class="streaming-migration-mark"><i class="fa-brands fa-spotify"></i></span><span class="streaming-migration-copy"><small>2026年度 配信サービス移行</small><b id="streamingMigrationText"></b></span><button id="streamingSettingsButton" class="btn streaming-settings-button" aria-label="Spotify設定"><i class="fa-solid fa-sliders"></i></button>';
    card.appendChild(bar);
    $('streamingSettingsButton').onclick = () => openSpotifySettings();
    renderMigrationBar();
  }

  function renderMigrationBar() {
    const text = $('streamingMigrationText');
    if (!text) return;
    const connected = !!currentAccessToken() || !!localStorage.getItem(REFRESH_KEY);
    text.textContent = 'Apple Music → Spotify Premium / ' + migrationDateLabel() + (connected ? ' / 接続済み' : ' / 未接続');
  }

  function openSpotifySettings(message = '') {
    showDslModal('<div class="pr-10"><p class="text-[9px] text-green-300 font-black">SPOTIFY SETTINGS</p><h3 class="text-xl font-black mt-1">Spotify連携</h3><p class="text-xs text-zinc-400 mt-1">Client Secretは使用しません。Spotify公式PKCEで接続します。</p></div><div class="spotify-settings"><label>Spotify Client ID<input id="spotifyClientIdInput" value="' + esc(streamingConfig.clientId) + '" autocomplete="off" placeholder="Spotify Developer DashboardのClient ID"></label><label>正式移行日<input id="spotifyMigrationDateInput" type="date" value="' + esc(streamingConfig.migration.date) + '"></label><div class="spotify-settings-note">Redirect URI<br><b>' + esc(redirectUri()) + '</b><br>このURLをSpotify Developer Dashboardへ登録してください。' + (message ? '<br><span class="text-amber-200">' + esc(message) + '</span>' : '') + '</div><div class="grid grid-cols-1 sm:grid-cols-2 gap-2"><button id="spotifySettingsSave" class="btn border border-zinc-700 bg-zinc-900 rounded-lg px-4 py-2 text-xs font-black">設定を保存</button><button id="spotifyConnect" class="btn spotify-playlist-button"><i class="fa-brands fa-spotify"></i>Spotifyに接続</button></div></div>');
    $('spotifySettingsSave').onclick = () => {
      streamingConfig.clientId = $('spotifyClientIdInput').value.trim();
      streamingConfig.migration.date = $('spotifyMigrationDateInput').value;
      saveConfig();
      renderMigrationBar();
      $('spotifySettingsSave').textContent = '保存しました';
    };
    $('spotifyConnect').onclick = async () => {
      streamingConfig.clientId = $('spotifyClientIdInput').value.trim();
      streamingConfig.migration.date = $('spotifyMigrationDateInput').value;
      saveConfig();
      await beginSpotifyAuthorization({ type: 'settings' });
    };
  }

  function metadataFromRegistration(title, artist, link) {
    const provider = providerFromUrl(link);
    return mergeStreamingValues(
      { dslTrackId: dslTrackId(title, artist) },
      streamingMetadata[metadataKey(title, artist)],
      spotifyDraft,
      provider === 'spotify' ? { spotifyTrackId: spotifyTrackId(link), spotifyUrl: link } : {},
      provider === 'appleMusic' ? { appleMusicId: appleMusicTrackId(link), appleMusicUrl: link } : {},
      provider === 'other' ? { otherUrl: link } : {},
      registrationMetadataFields()
    );
  }

  submitSong = function () {
    const year = $('inputYear').value;
    const title = $('inputTitle').value.trim();
    const artist = $('inputArtist').value.trim();
    const img = $('inputImg').value.trim();
    const link = $('inputLink').value.trim();
    const mediaIntent = !!($('inputMediaTheme') && $('inputMediaTheme').checked);
    const outTracks = [...$('inputOut').selectedOptions].map(option => option.value).filter(Boolean);
    if (!title || !artist) return alert('曲名とアーティスト名は両方入力してください。');
    const service = metadataFromRegistration(title, artist, link);
    const button = $('songSubmit');
    const original = button.textContent;
    button.textContent = '送信中...';
    button.disabled = true;
    const parameters = {
      year,
      title,
      artist,
      img: img || service.img || '',
      link: service.spotifyUrl || service.appleMusicUrl || service.otherUrl || link,
      outTrack: outTracks[0] || '',
      outTracks: outTracks.join(';;;'),
      dslTrackId: service.dslTrackId || '',
      spotifyTrackId: service.spotifyTrackId || '',
      spotifyUrl: service.spotifyUrl || '',
      appleMusicId: service.appleMusicId || '',
      appleMusicUrl: service.appleMusicUrl || '',
      isrc: service.isrc || '',
      album: service.album || '',
      durationMs: service.durationMs || ''
    };
    fetch(GAS_URL + '?' + new URLSearchParams(parameters).toString(), { method: 'GET', mode: 'cors' }).then(response => response.json()).then(result => {
      if (result.status !== 'success') throw new Error(result.message || '登録失敗');
      const now = new Date();
      const raw = String(now.getMonth() + 1).padStart(2, '0') + '/' + String(now.getDate()).padStart(2, '0');
      const today = year + '/' + raw;
      outTracks.forEach(value => {
        const [oldTitle, oldArtist] = value.split('|||');
        const row = tracks.find(item => item.year === year && item.removedDate === 'Active' && songKey(item.title, item.artist) === songKey(oldTitle, oldArtist));
        if (row) {
          row.rawRem = raw;
          row.removedDate = today;
          row.days = daysBetween(parseDate(row.regDate), parseDate(today));
        }
      });
      const row = {
        year,
        title,
        artist,
        days: 1,
        img: parameters.img,
        link: parameters.link || '#',
        rawReg: raw,
        rawRem: 'Active',
        regDate: today,
        removedDate: 'Active',
        sourceIndex: 99999,
        ...service
      };
      tracks.unshift(row);
      streamingMetadata[metadataKey(title, artist)] = mergeStreamingValues(streamingMetadata[metadataKey(title, artist)], service);
      saveMetadata();
      if (mediaIntent) {
        const key = tagSongKey(title, artist);
        mediaIntentMap[key] = { title, artist, addedAt: Date.now() };
        saveMediaIntent();
        mediaTagChecked.delete(key);
        delete mediaTagCache[key];
      }
      rebuildMasters();
      localStorage.setItem('tracks', JSON.stringify(tracks));
      renderAll();
      if (mediaIntent) queueMediaTagScanChecked([{ title, artist }]);
      resetSongForm();
      alert(mediaIntent ? '新曲を登録し、作品情報の検索を開始しました。' : '新曲を登録しました。');
      if (mediaIntent) setTimeout(() => openModal(title, artist), 200);
    }).catch(error => alert('送信に失敗しました。\n詳細: ' + error.message)).finally(() => {
      button.textContent = original;
      button.disabled = false;
    });
  };

  const resetSongFormBeforeStreaming = resetSongForm;
  resetSongForm = function () {
    resetSongFormBeforeStreaming();
    spotifyDraft = {};
    clearRegistrationMetadataFields();
    updateLinkStatus();
  };

  const loadSongKnowledgeBeforeStreaming = loadSongKnowledge;
  loadSongKnowledge = function (song, requestId) {
    const master = masters.find(item => songKey(item.title, item.artist) === songKey(song.title, song.artist));
    const values = (master && master.streaming) || song.streaming || song;
    const trackId = cleanValue(values.spotifyTrackId || spotifyTrackId(values.spotifyUrl || song.link));
    if (!trackId) {
      loadSongKnowledgeBeforeStreaming(song, requestId);
      return;
    }
    const target = $('aiKnowledge');
    if (!target) return;
    target.dataset.related = '';
    loadRelatedWork(song, requestId);
    const cachedParts = [
      values.album ? '「' + values.album + '」' : '',
      values.durationMs ? formatDuration(values.durationMs) : '',
      values.isrc ? 'ISRC ' + values.isrc : ''
    ].filter(Boolean);
    target.dataset.music = cachedParts.length
      ? knowledgeBlock('Spotify作品情報', cachedParts.join(' / '))
      : '<div class="knowledge-status"><i class="fa-brands fa-spotify mr-2"></i>Spotifyの作品情報を確認中...</div>';
    renderKnowledgeParts();
    fetchSpotifyTrack(trackId, false).then(item => {
      if (requestId !== songKnowledgeRequest || !$('aiKnowledge') || !item) return;
      const metadata = spotifyTrackMetadata(item);
      const release = item.album && item.album.release_date ? item.album.release_date : '公開日情報なし';
      const description = [metadata.album ? '「' + metadata.album + '」' : '', formatDuration(metadata.durationMs), metadata.isrc ? 'ISRC ' + metadata.isrc : ''].filter(Boolean).join(' / ');
      $('aiKnowledge').dataset.music = knowledgeBlock('Spotify作品情報', description || 'Spotify Track ID ' + trackId) + knowledgeBlock('公開時期', release);
      streamingMetadata[metadataKey(song.title, song.artist)] = mergeStreamingValues(streamingMetadata[metadataKey(song.title, song.artist)], metadata);
      saveMetadata();
      renderKnowledgeParts();
    }).catch(() => {});
  };

  function serviceLinksHtml(song) {
    const spotifyUrl = cleanValue(song.spotifyUrl || (song.streaming && song.streaming.spotifyUrl));
    const appleUrl = cleanValue(song.appleMusicUrl || (song.streaming && song.streaming.appleMusicUrl));
    const otherUrl = cleanValue(song.otherUrl || (song.streaming && song.streaming.otherUrl));
    const links = [];
    if (spotifyUrl) links.push('<a class="streaming-service-link spotify" href="' + esc(spotifyUrl) + '" target="_blank" rel="noopener"><i class="fa-brands fa-spotify"></i>Spotifyで開く</a>');
    if (appleUrl) links.push('<a class="streaming-service-link apple" href="' + esc(appleUrl) + '" target="_blank" rel="noopener"><i class="fa-brands fa-apple"></i>Apple Music</a>');
    if (!links.length && otherUrl) links.push('<a class="streaming-service-link apple" href="' + esc(otherUrl) + '" target="_blank" rel="noopener"><i class="fa-solid fa-arrow-up-right-from-square"></i>楽曲リンク</a>');
    return links.length ? '<div class="streaming-service-links">' + links.join('') + '</div>' : '';
  }

  function serviceMetadataHtml(song) {
    const values = song.streaming || song;
    const chips = [
      values.album ? '<span class="streaming-meta-chip"><i class="fa-solid fa-compact-disc"></i>' + esc(values.album) + '</span>' : '',
      values.durationMs ? '<span class="streaming-meta-chip"><i class="fa-solid fa-clock"></i>' + formatDuration(values.durationMs) + '</span>' : '',
      values.isrc ? '<span class="streaming-meta-chip">ISRC ' + esc(values.isrc) + '</span>' : '',
      values.spotifyTrackId ? '<span class="streaming-meta-chip"><i class="fa-brands fa-spotify"></i>' + esc(values.spotifyTrackId) + '</span>' : ''
    ].filter(Boolean);
    return chips.length ? '<div class="streaming-meta-strip">' + chips.join('') + '</div>' : '';
  }

  const openModalBeforeStreaming = openModal;
  openModal = function (title, artist) {
    openModalBeforeStreaming(title, artist);
    const song = masters.find(item => songKey(item.title, item.artist) === songKey(title, artist));
    const content = $('modalContent');
    if (!song || !content) return;
    const directLink = [...content.children].find(element => element.matches && element.matches('a[href]'));
    const links = serviceLinksHtml(song);
    if (directLink && links) directLink.outerHTML = links;
    else if (links) content.children[0].insertAdjacentHTML('afterend', links);
    const metadata = serviceMetadataHtml(song);
    if (metadata) {
      const linksElement = content.querySelector('.streaming-service-links');
      if (linksElement) linksElement.insertAdjacentHTML('afterend', metadata);
    }
  };

  async function findSpotifyTrackId(song) {
    const master = masters.find(item => songKey(item.title, item.artist) === songKey(song.title, song.artist));
    const direct = cleanValue((master && master.spotifyTrackId) || song.spotifyTrackId || spotifyTrackId(song.spotifyUrl || song.link));
    if (direct) return direct;
    const isrc = cleanValue((master && master.isrc) || song.isrc);
    const query = isrc ? 'isrc:' + isrc : 'track:"' + song.title + '" artist:"' + song.artist + '"';
    const data = await spotifyApi('/search?' + new URLSearchParams({ q: query, type: 'track', limit: '10' }).toString());
    const items = data && data.tracks && Array.isArray(data.tracks.items) ? data.tracks.items : [];
    const title = norm(song.title);
    const artist = norm(song.artist);
    const match = items.find(item => norm(item.name) === title && item.artists.some(person => norm(person.name) === artist || norm(person.name).includes(artist) || artist.includes(norm(person.name)))) || items[0];
    if (!match) return '';
    const values = spotifyTrackMetadata(match);
    streamingMetadata[metadataKey(song.title, song.artist)] = mergeStreamingValues(streamingMetadata[metadataKey(song.title, song.artist)], values);
    saveMetadata();
    return values.spotifyTrackId;
  }

  function installChronicalSpotify() {
    const action = $('chronicalPlaylistAction');
    const button = $('chronicalPlaylistButton');
    if (!action || !button) return;
    const small = action.querySelector('small');
    if (small) small.textContent = 'SPOTIFY PLAYLIST';
    button.className = 'btn spotify-playlist-button';
    button.innerHTML = '<i class="fa-brands fa-spotify"></i>プレイリストを作成';
    button.onclick = openChronicalSpotifyPreview;
  }

  updateChronicalPlaylistAction = function () {
    const panel = $('chronicalPlaylistAction');
    const button = $('chronicalPlaylistButton');
    const count = $('chronicalPlaylistCount');
    const input = $('historyDate');
    if (!panel || !button || !count || !input) return;
    const songs = chronicalTracksForDate(input.value);
    panel.classList.remove('hidden');
    button.disabled = !songs.length;
    count.textContent = songs.length ? songs.length + '曲を「' + chronicalPlaylistTitle(input.value) + '」としてSpotifyへ保存' : 'この日の対象曲はありません';
  };

  function openChronicalSpotifyPreview() {
    const input = $('historyDate');
    const value = input && input.value;
    const songs = chronicalTracksForDate(value);
    if (!value) return alert('日付を選択してください。');
    if (!songs.length) return alert('この日に在籍していた曲はありません。');
    const list = songs.map(song => '<div class="apple-playlist-song">' + cover(song.img) + '<span class="min-w-0"><b class="block text-[10px] truncate">' + esc(song.title) + '</b><span class="block text-[8px] text-zinc-500 truncate">' + esc(song.artist) + '</span></span></div>').join('');
    showDslModal('<div class="pr-10"><p class="text-[9px] text-green-300 font-black">SPOTIFY PLAYLIST</p><h3 class="text-xl font-black mt-1">' + esc(chronicalPlaylistTitle(value)) + '</h3><p class="text-xs text-zinc-400 mt-1">この日に在籍していた' + songs.length + '曲を新しい非公開プレイリストとして保存します。</p></div><div class="apple-playlist-preview">' + list + '</div><div id="spotifyPlaylistStatus" class="apple-playlist-status">Spotifyにない曲は照合結果から除外します。</div><button id="spotifyPlaylistConfirm" class="btn spotify-playlist-button w-full"><i class="fa-brands fa-spotify"></i>Spotifyに保存</button>');
    $('spotifyPlaylistConfirm').onclick = () => createChronicalSpotifyPlaylist(value, songs);
  }

  async function createChronicalSpotifyPlaylist(value, songs) {
    const button = $('spotifyPlaylistConfirm');
    const status = $('spotifyPlaylistStatus');
    if (!button || button.disabled) return;
    button.disabled = true;
    button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>Spotifyに接続中';
    status.textContent = 'Spotify上の曲を照合しています。';
    try {
      const token = await ensureSpotifyAccess({ type: 'chronical', date: value });
      if (!token) return;
      const resolved = [];
      for (const song of songs) resolved.push({ song, id: await findSpotifyTrackId(song) });
      const ids = [...new Set(resolved.map(item => item.id).filter(Boolean))];
      const missing = resolved.filter(item => !item.id);
      if (!ids.length) throw new Error('Spotifyで対象曲を確認できませんでした。');
      status.textContent = ids.length + '曲を確認しました。プレイリストを作成しています。';
      const me = await spotifyApi('/me');
      const playlist = await spotifyApi('/users/' + encodeURIComponent(me.id) + '/playlists', {
        method: 'POST',
        body: JSON.stringify({
          name: chronicalPlaylistTitle(value),
          description: 'DSL クロニカルストリームから作成',
          public: false
        })
      });
      for (let index = 0; index < ids.length; index += 100) {
        await spotifyApi('/playlists/' + encodeURIComponent(playlist.id) + '/tracks', {
          method: 'POST',
          body: JSON.stringify({ uris: ids.slice(index, index + 100).map(id => 'spotify:track:' + id) })
        });
      }
      const playlistUrl = playlist.external_urls && playlist.external_urls.spotify;
      status.innerHTML = '<i class="fa-solid fa-circle-check mr-1"></i>' + ids.length + '曲をSpotifyに保存しました。' + (missing.length ? '<br><span class="text-zinc-400">照合できなかった' + missing.length + '曲は除外しました。</span>' : '');
      button.disabled = false;
      button.innerHTML = playlistUrl ? '<i class="fa-brands fa-spotify"></i>Spotifyで開く' : '<i class="fa-solid fa-check"></i>保存完了';
      button.onclick = () => { if (playlistUrl) window.open(playlistUrl, '_blank', 'noopener'); };
    } catch (error) {
      status.textContent = error && error.message ? error.message : 'Spotifyプレイリストを作成できませんでした。';
      button.disabled = false;
      button.innerHTML = '<i class="fa-brands fa-spotify"></i>もう一度試す';
    }
  }

  async function maybeResumeSpotifyAction() {
    if (resumingSpotifyAction || !masters.length) return;
    const pending = readJson(sessionStorage, PENDING_KEY, null);
    if (!pending) return;
    resumingSpotifyAction = true;
    sessionStorage.removeItem(PENDING_KEY);
    if (pending.type === 'chronical' && pending.date) {
      const input = $('historyDate');
      if (input) input.value = pending.date;
      searchHistory();
      openChronicalSpotifyPreview();
      const status = $('spotifyPlaylistStatus');
      if (status) status.textContent = 'Spotifyへの接続が完了しました。保存ボタンを押してください。';
    } else if (pending.type === 'registration' && pending.trackId) {
      const input = $('inputLink');
      if (input) input.value = 'https://open.spotify.com/track/' + pending.trackId;
      await loadSpotifyRegistrationMetadata(input.value);
    }
    resumingSpotifyAction = false;
  }

  const renderAllBeforeStreaming = renderAll;
  renderAll = function () {
    renderAllBeforeStreaming();
    renderMigrationBar();
    maybeResumeSpotifyAction();
  };

  function installStreamingServices() {
    installRegistrationUI();
    installMigrationBar();
    installChronicalSpotify();
    updateLinkStatus();
    handleSpotifyCallback().then(maybeResumeSpotifyAction).catch(error => setTimeout(() => alert(error.message), 0));
  }

  installStreamingServices();
})();
