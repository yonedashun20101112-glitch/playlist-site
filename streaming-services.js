(() => {
  if (window.DSL_SPOTIFY_HANDOFF_CALLBACK) return;
  const META_KEY = 'dslStreamingMetadataV1';
  const CONFIG_KEY = 'dslStreamingConfigV1';
  const ACCESS_KEY = 'dslSpotifyAccessToken';
  const EXPIRES_KEY = 'dslSpotifyAccessExpiresAt';
  const REFRESH_KEY = 'dslSpotifyRefreshToken';
  const AUTH_KEY = 'dslSpotifyAuthRequest';
  const PENDING_KEY = 'dslSpotifyPendingAction';
  const AUTH_STATUS_KEY = 'dslSpotifyAuthStatus';
  const ADMIN_TOKEN_KEY = 'dslAdminToken';
  const DEVICE_SESSION_KEY = 'dslAdminDeviceSessionV1';
  const ADMIN_SPOTIFY_KEY = 'dslAdminSpotifyV1';
  const ADMIN_SPOTIFY_CLIENT_KEY = 'dslAdminSpotifyClientId';
  const SPOTIFY_HANDOFF_KEY = 'dslAdminSpotifyHandoff';
  const MIGRATION_KEY = 'dslSpotifyMigrationPreviewV1';
  const PLAYLIST_API = window.DSL_SPOTIFY_PLAYLISTS;
  const SPOTIFY_SCOPES = [PLAYLIST_API.privateScope];
  const ADMIN_MODE = new URLSearchParams(location.search).get('admin') === '1';
  const DEFAULT_CONFIG = {
    clientId: ''
  };

  let streamingMetadata = readJson(localStorage, META_KEY, {});
  let streamingConfig = mergeConfig(readJson(localStorage, CONFIG_KEY, {}));
  let spotifyDraft = {};
  let lookupTimer = 0;
  let resumingSpotifyAction = false;
  let migrationStopRequested = false;
  let migrationRunning = false;
  let inlineAdminAuthorized = false;
  let spotifyHandoffPolling = false;

  function hasInlineAdminAccess() {
    return ADMIN_MODE || inlineAdminAuthorized;
  }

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
      ...(value || {})
    };
  }

  function saveConfig() {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(streamingConfig));
  }

  function storageSet(storage, key, value) {
    try {
      storage.setItem(key, value);
      return true;
    } catch (error) {
      return false;
    }
  }

  function storageRemove(storage, key) {
    try { storage.removeItem(key); } catch (error) {}
  }

  function setAuthStatus(type, message) {
    storageSet(localStorage, AUTH_STATUS_KEY, JSON.stringify({ type, message, at: Date.now() }));
    renderAdminStatus();
  }

  function authStatus() {
    return readJson(localStorage, AUTH_STATUS_KEY, null);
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

  function trackIdentityKey(row) {
    return window.DSL_SONG_IDENTITY
      ? window.DSL_SONG_IDENTITY.trackKey(row)
      : 'name:' + rawSongKey(row.title, row.artist);
  }

  function masterFor(title, artist) {
    const key = songKey(title, artist);
    return masters.find(master => songKey(master.title, master.artist) === key) ||
      masters.find(master => (master.history || []).some(row => songKey(row.title, row.artist) === key));
  }

  function distinctAlbum(album, title) {
    if (!album) return '';
    return window.DSL_SONG_IDENTITY && window.DSL_SONG_IDENTITY.sameDisplayText(album, title) ? '' : album;
  }

  window.DSL_MASTER_FOR = masterFor;

  rebuildMasters = function () {
    tracks.forEach(normalizeTrackStreaming);
    const groups = new Map();
    tracks.forEach(row => {
      if (row.removedDate === 'Active') row.days = daysBetween(parseDate(row.regDate));
      else row.days = Math.max(1, parseInt(row.days, 10) || 1);
      const key = trackIdentityKey(row);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    });
    songAliasKeys.clear();
    masters = [...groups.entries()].map(([identityKey, history]) => {
      const newest = history.slice().sort(sortNewest)[0] || history[0];
      const imageRow = history.slice().sort(sortNewest).find(row => row.img && row.img !== '0');
      const linkRow = history.slice().sort(sortNewest).find(row => row.link && row.link !== '#');
      const image = imageRow ? imageRow.img : newest.img;
      const link = linkRow ? linkRow.link : newest.link;
      const canonicalKey = rawSongKey(newest.title, newest.artist);
      history.forEach(row => {
        songAliasKeys.set(rawSongKey(row.title, row.artist), canonicalKey);
        if ((!row.img || row.img === '0') && image) row.img = image;
        if ((!row.link || row.link === '#') && link) row.link = link;
      });
      const master = {
        title: newest.title,
        artist: newest.artist,
        img: image,
        link,
        identityKey,
        totalDays: history.reduce((sum, row) => sum + row.days, 0),
        history
      };
      aggregateMasterStreaming(master);
      return master;
    });
    saveMetadata();
    renderStats();
  };

  const buildTracksBeforeStreaming = buildTracks;
  buildTracks = function (csv2025, csv2026) {
    buildTracksBeforeStreaming(csv2025, csv2026);
    attachOptionalColumns(csv2025, '2025');
    attachOptionalColumns(csv2026, '2026');
    rebuildMasters();
  };

  const renderTimelineBeforeIdentity = renderTimeline;
  renderTimeline = function () {
    const input = $('timelineSearch');
    const query = norm(input && input.value);
    const exact = query && tracks.some(row => norm(row.title) === query || norm(row.artist) === query);
    if (!exact) return renderTimelineBeforeIdentity();
    const allTracks = tracks;
    tracks = allTracks.filter(row => norm(row.title) === query || norm(row.artist) === query);
    try {
      return renderTimelineBeforeIdentity();
    } finally {
      tracks = allTracks;
    }
  };

  function rowsToCsv(rows) {
    return (rows || []).map(row => (row || []).map(value => {
      const text = String(value === undefined || value === null ? '' : value);
      return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }).join(',')).join('\n');
  }

  const getTextBeforeStreaming = getText;
  let publicDataPromise = null;
  window.DSL_INVALIDATE_PUBLIC_DATA = function () {
    publicDataPromise = null;
  };
  getText = async function (url) {
    if (!/docs\.google\.com\/spreadsheets/.test(String(url || ''))) return getTextBeforeStreaming(url);
    if (!publicDataPromise) {
      publicDataPromise = fetch(GAS_URL + '?action=getData&_=' + Date.now(), { method: 'GET', mode: 'cors', cache: 'no-store' }).then(response => {
        if (!response.ok) throw new Error('公開データを取得できませんでした。');
        return response.json();
      }).then(payload => {
        if (payload.status !== 'success') throw new Error(payload.message || '公開データを取得できませんでした。');
        return payload;
      }).catch(error => {
        publicDataPromise = null;
        throw error;
      });
    }
    try {
      const payload = await publicDataPromise;
      return rowsToCsv(String(url).includes('gid=79005521') ? payload.tracks2026 : payload.tracks2025);
    } catch (error) {
      return getTextBeforeStreaming(url);
    }
  };

  function redirectUri() {
    return location.origin + location.pathname;
  }

  function adminUrl(status = '') {
    const url = new URL(redirectUri());
    url.searchParams.set('admin', '1');
    if (status) url.searchParams.set('spotify', status);
    return url.toString();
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
    if (payload.access_token) storageSet(sessionStorage, ACCESS_KEY, payload.access_token);
    if (payload.expires_in) storageSet(sessionStorage, EXPIRES_KEY, String(Date.now() + payload.expires_in * 1000 - 30000));
    if (payload.refresh_token) storageSet(localStorage, REFRESH_KEY, payload.refresh_token);
    const existing = readJson(localStorage, ADMIN_SPOTIFY_KEY, {});
    if (inlineAdminAuthorized || existing.refreshToken) {
      storageSet(localStorage, ADMIN_SPOTIFY_KEY, JSON.stringify({
        accessToken: payload.access_token || existing.accessToken || '',
        expiresAt: payload.expires_in ? Date.now() + payload.expires_in * 1000 - 30000 : existing.expiresAt || 0,
        refreshToken: payload.refresh_token || existing.refreshToken || ''
      }));
    }
  }

  function currentAccessToken() {
    const token = sessionStorage.getItem(ACCESS_KEY);
    const expiresAt = Number(sessionStorage.getItem(EXPIRES_KEY) || 0);
    if (token && expiresAt > Date.now()) return token;
    const adminSpotify = readJson(localStorage, ADMIN_SPOTIFY_KEY, {});
    return adminSpotify.accessToken && Number(adminSpotify.expiresAt || 0) > Date.now() ? adminSpotify.accessToken : '';
  }

  async function refreshSpotifyAccess() {
    const adminSpotify = readJson(localStorage, ADMIN_SPOTIFY_KEY, {});
    const clientId = streamingConfig.clientId || localStorage.getItem(ADMIN_SPOTIFY_CLIENT_KEY) || '';
    const refreshToken = localStorage.getItem(REFRESH_KEY) || adminSpotify.refreshToken || '';
    if (!clientId || !refreshToken) return '';
    try {
      const response = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: refreshToken
        })
      });
      if (!response.ok) {
        if (response.status === 400 || response.status === 401) storageRemove(localStorage, REFRESH_KEY);
        setAuthStatus('error', 'Spotify接続の更新に失敗しました（' + response.status + '）。もう一度接続してください。');
        return '';
      }
      const payload = await response.json();
      storeTokens(payload);
      setAuthStatus('success', 'Spotify接続を更新しました。');
      return currentAccessToken();
    } catch (error) {
      setAuthStatus('error', 'ネットワークのためSpotify接続を更新できませんでした。');
      return '';
    }
  }

  async function beginSpotifyAuthorization(pendingAction, forceConsent = false) {
    if (!streamingConfig.clientId) {
      openSpotifySettings('SpotifyのClient IDを設定すると接続できます。');
      return null;
    }
    const verifier = randomString(72);
    const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
    const state = standalone ? 'dslpwa_' + randomString(24) : randomString(24);
    if (standalone) {
      try {
        await adminAction('startSpotifyHandoff', { state, verifier, clientId: streamingConfig.clientId, redirectUri: redirectUri() });
        storageSet(localStorage, SPOTIFY_HANDOFF_KEY, JSON.stringify({ state, pendingAction: pendingAction || null, startedAt: Date.now() }));
      } catch (error) {
        setAuthStatus('error', 'ホーム画面版のSpotify接続を開始できませんでした: ' + error.message);
        return null;
      }
    }
    const request = {
      verifier,
      state,
      pendingAction: pendingAction || null,
      clientId: streamingConfig.clientId,
      redirectUri: redirectUri(),
      returnMode: ADMIN_MODE ? 'admin' : 'public',
      createdAt: Date.now()
    };
    if (!standalone && !storageSet(localStorage, AUTH_KEY, JSON.stringify(request))) {
      setAuthStatus('error', 'Safariのサイトデータを利用できないため接続を開始できません。プライベートブラウズを終了して再試行してください。');
      openSpotifySettings('SafariのサイトデータへPKCE情報を一時保存できませんでした。');
      return null;
    }
    const parameters = new URLSearchParams({
      client_id: streamingConfig.clientId,
      response_type: 'code',
      redirect_uri: redirectUri(),
      code_challenge_method: 'S256',
      code_challenge: await codeChallenge(verifier),
      state,
      scope: SPOTIFY_SCOPES.join(' '),
      show_dialog: forceConsent ? 'true' : 'false'
    });
    setAuthStatus('pending', 'Spotifyの認証画面から戻るのを待っています。');
    location.assign('https://accounts.spotify.com/authorize?' + parameters.toString());
    return null;
  }

  async function claimSpotifyHandoff() {
    const pending = readJson(localStorage, SPOTIFY_HANDOFF_KEY, null);
    if (!pending) return false;
    if (!pending.startedAt || Date.now() - pending.startedAt > 20 * 60 * 1000) {
      storageRemove(localStorage, SPOTIFY_HANDOFF_KEY);
      setAuthStatus('error', 'Spotify接続の受取期限が切れました。もう一度接続してください。');
      return false;
    }
    try {
      const result = await adminAction('claimSpotifyHandoff', { state: pending.state });
      if (result.status === 'pending') return false;
      storeTokens(result.tokens || {});
      storageRemove(localStorage, SPOTIFY_HANDOFF_KEY);
      if (pending.pendingAction) storageSet(localStorage, PENDING_KEY, JSON.stringify(pending.pendingAction));
      setAuthStatus('success', 'Spotify接続をホーム画面版へ反映しました。');
      await maybeResumeSpotifyAction();
      return true;
    } catch (error) {
      setAuthStatus('error', 'Spotify接続をホーム画面版へ反映できませんでした: ' + error.message);
      return false;
    }
  }

  function pollSpotifyHandoff() {
    if (spotifyHandoffPolling || !readJson(localStorage, SPOTIFY_HANDOFF_KEY, null)) return;
    spotifyHandoffPolling = true;
    let attempts = 0;
    const run = async () => {
      attempts++;
      if (await claimSpotifyHandoff() || !readJson(localStorage, SPOTIFY_HANDOFF_KEY, null) || attempts >= 30) {
        spotifyHandoffPolling = false;
        return;
      }
      setTimeout(run, 2000);
    };
    run();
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
    const request = readJson(localStorage, AUTH_KEY, readJson(sessionStorage, AUTH_KEY, {}));
    const returnUrl = request.returnMode === 'public' ? redirectUri() : adminUrl();
    if (error) {
      storageRemove(localStorage, AUTH_KEY);
      storageRemove(sessionStorage, AUTH_KEY);
      history.replaceState({}, document.title, returnUrl);
      setAuthStatus('error', error === 'access_denied' ? 'Spotifyへの接続がキャンセルされました。' : 'Spotify認証エラー: ' + error);
      return;
    }
    if (!request.verifier || request.state !== state || !request.createdAt || Date.now() - request.createdAt > 15 * 60 * 1000) {
      storageRemove(localStorage, AUTH_KEY);
      storageRemove(sessionStorage, AUTH_KEY);
      history.replaceState({}, document.title, returnUrl);
      setAuthStatus('error', 'Spotify認証の確認情報が見つからないか期限切れです。Safariの同じタブからもう一度接続してください。');
      return;
    }
    const clientId = request.clientId || streamingConfig.clientId;
    if (!streamingConfig.clientId && clientId) {
      streamingConfig.clientId = clientId;
      saveConfig();
    }
    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: request.redirectUri || redirectUri(),
        code_verifier: request.verifier
      })
    });
    if (!response.ok) {
      storageRemove(localStorage, AUTH_KEY);
      storageRemove(sessionStorage, AUTH_KEY);
      history.replaceState({}, document.title, returnUrl);
      setAuthStatus('error', 'Spotify認証を完了できませんでした（' + response.status + '）。Redirect URIとClient IDを確認してください。');
      return;
    }
    storeTokens(await response.json());
    storageRemove(localStorage, AUTH_KEY);
    storageRemove(sessionStorage, AUTH_KEY);
    if (request.pendingAction) storageSet(localStorage, PENDING_KEY, JSON.stringify(request.pendingAction));
    setAuthStatus('success', 'Spotifyに接続しました。');
    location.replace(request.returnMode === 'public' ? redirectUri() : adminUrl('connected'));
  }

  function wait(milliseconds) {
    return new Promise(resolve => setTimeout(resolve, milliseconds));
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
    if (response.status === 429 && retry) {
      const retryAfter = Math.max(1, Number(response.headers.get('Retry-After')) || 2);
      await wait(Math.min(retryAfter, 60) * 1000);
      return spotifyApi(path, options, false);
    }
    if (response.status === 429) throw new Error('Spotify APIの利用上限に達しました。プレビューを保存したため、時間を空けて再開できます。');
    if (response.status >= 500 && retry) {
      await wait(1500);
      return spotifyApi(path, options, false);
    }
    if (!response.ok) throw await PLAYLIST_API.responseError(response);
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
      status.innerHTML = '<i class="fa-solid fa-link"></i><span>旧サービスのリンクとして保持します。新規登録はSpotify URLを推奨します。</span>';
    } else {
      status.className = 'streaming-link-status';
      status.innerHTML = value ? '<i class="fa-solid fa-link"></i><span>外部楽曲リンクとして保持します。</span>' : '<i class="fa-brands fa-spotify"></i><span>Spotify楽曲URLを貼るとTrack IDを確認します。</span>';
    }
  }

  function installRegistrationUI() {
    const input = $('inputLink');
    if (!input || $('streamingLinkStatus')) return;
    input.placeholder = 'Spotify楽曲URL（任意・手動登録可）';
    const linkRow = input.parentElement;
    linkRow.classList.add('registration-link-row');
    const linkWrap = document.createElement('div');
    linkWrap.className = 'registration-link-wrap';
    linkRow.insertBefore(linkWrap, input);
    linkWrap.appendChild(input);
    const status = document.createElement('div');
    status.id = 'streamingLinkStatus';
    status.className = 'streaming-link-status';
    status.innerHTML = '<i class="fa-brands fa-spotify"></i><span>Spotify楽曲URLを貼るとTrack IDを確認します。</span>';
    linkWrap.appendChild(status);
    const advanced = document.createElement('details');
    advanced.id = 'registrationAdvanced';
    advanced.className = 'registration-disclosure';
    advanced.innerHTML = '<summary><span><i class="fa-solid fa-sliders"></i>詳細情報</span><small>画像・アルバム・ID</small></summary><div class="registration-disclosure-body"></div>';
    linkRow.insertAdjacentElement('afterend', advanced);
    const advancedBody = advanced.querySelector('.registration-disclosure-body');
    const imageInput = $('inputImg');
    if (imageInput) advancedBody.appendChild(imageInput);
    const fields = document.createElement('div');
    fields.id = 'streamingMetadataFields';
    fields.className = 'streaming-metadata-fields';
    fields.innerHTML = '<label>Spotify Track ID<input id="inputSpotifyTrackId" autocomplete="off" placeholder="自動取得・編集可"></label><label>アルバム<input id="inputAlbum" autocomplete="off" placeholder="自動取得・編集可"></label><label>再生時間<input id="inputDuration" inputmode="numeric" autocomplete="off" placeholder="例 3:45"></label><label>ISRC<input id="inputIsrc" autocomplete="off" placeholder="自動取得・編集可"></label>';
    advancedBody.appendChild(fields);
    const out = $('inputOut');
    if (out && !out.closest('.registration-end-disclosure')) {
      const outBlock = out.parentElement;
      const endDisclosure = document.createElement('details');
      endDisclosure.id = 'registrationEndDisclosure';
      endDisclosure.className = 'registration-disclosure registration-end-disclosure';
      endDisclosure.innerHTML = '<summary><span><i class="fa-solid fa-stop"></i>登録終了も行う</span><small id="registrationEndSelectionCount">未選択</small></summary><div id="registrationEndBody" class="registration-disclosure-body"></div>';
      outBlock.parentElement.insertBefore(endDisclosure, outBlock);
      endDisclosure.querySelector('#registrationEndBody').appendChild(outBlock);
      endDisclosure.addEventListener('toggle', () => requestAnimationFrame(refreshFormHeight));
      out.addEventListener('change', updateEndSelectionCount);
    }
    advanced.addEventListener('toggle', () => requestAnimationFrame(refreshFormHeight));
    input.addEventListener('input', updateLinkStatus);
  }

  function adminSession() {
    return localStorage.getItem(DEVICE_SESSION_KEY) || '';
  }

  async function adminAction(action, payload = {}) {
    const response = await fetch(GAS_URL, {
      method: 'POST',
      mode: 'cors',
      cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, adminSession: adminSession(), ...payload })
    });
    const result = await response.json();
    if (result.status === 'error') throw new Error(result.message || '管理処理に失敗しました。');
    return result;
  }

  async function endSelectedInlineTracks() {
    const year = $('inputYear').value;
    const selected = selectedEndOptions();
    if (!selected.length) return alert('登録終了にする曲を選択してください。');
    const selectedTracks = [];
    const seenRows = new Set();
    const rows = selected.map(option => {
      const parts = option.value.split('|||');
      const title = parts[0] || '';
      const artist = parts.slice(1).join('|||');
      const sourceIndex = Number(option.dataset.row);
      const track = tracks.find(item => item.year === year && item.removedDate === 'Active' && Number(item.sourceIndex) === sourceIndex) ||
        tracks.find(item => item.year === year && item.removedDate === 'Active' && songKey(item.title, item.artist) === songKey(title, artist) && !seenRows.has(Number(item.sourceIndex)));
      if (track && seenRows.has(Number(track.sourceIndex))) return null;
      if (track) seenRows.add(Number(track.sourceIndex));
      if (track) selectedTracks.push(track);
      return track ? { year, row: track.sourceIndex, title: track.title, artist: track.artist } : null;
    }).filter(Boolean);
    if (rows.length !== selected.length) return alert(selected.length + '曲のうち終了対象を特定できない項目があります。データを更新して選び直してください。');
    const awards = window.DSL_AWARDS_ENGINE;
    const term = awards && awards.topTermForYear(window.DSL_AWARDS_STATE || {}, new Date().getFullYear());
    if (awards && term && term.ruleApplies && term.artists && term.artists.length) {
      const selectedSet = new Set(selectedTracks);
      const termArtist = item => term.artists.some(artist => awards.normalize(artist) === awards.normalize(item.artist));
      const removesTermArtist = selectedTracks.some(termArtist);
      const remains = tracks.some(item => item.removedDate === 'Active' && !selectedSet.has(item) && termArtist(item));
      if (removesTermArtist && !remains && !confirm(term.year + '年度の年間TOPアーティスト規定では「' + term.artists.join(' / ') + '」の曲を常時1曲以上登録する必要があります。選択曲を終了すると在籍曲が0曲になります。\n\n規定を確認したうえで終了しますか？')) return;
    }
    const button = $('inlineEndTracksButton');
    button.disabled = true;
    button.textContent = '終了処理中...';
    try {
      const response = await fetch(GAS_URL, {
        method: 'POST',
        mode: 'cors',
        cache: 'no-store',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'endTracks', adminSession: adminSession(), rows })
      });
      const result = await response.json();
      if (result.status !== 'success') throw new Error(result.message || '登録終了に失敗しました。');
      if (!(result.updated || []).length) throw new Error('対象曲は既に変更されています。最新データを取得してください。');
      [...$('inputOut').options].forEach(option => { option.selected = false; });
      await init({ force: true, reason: 'inline-end' });
      const updatedCount = (result.updated || []).length;
      updateEndSelectionCount();
      alert(updatedCount === rows.length
        ? updatedCount + '曲を登録終了にしました。'
        : rows.length + '曲中' + updatedCount + '曲を登録終了にしました。残りは最新データを確認してください。');
    } catch (error) {
      alert('登録終了に失敗しました。\n詳細: ' + error.message);
    } finally {
      button.disabled = false;
      updateEndSelectionCount();
    }
  }

  function installInlineEndButton() {
    if ($('inlineEndTracksButton') || !$('songSubmit')) return;
    const button = document.createElement('button');
    button.id = 'inlineEndTracksButton';
    button.type = 'button';
    button.className = 'btn inline-end-tracks-button';
    button.innerHTML = '<i class="fa-solid fa-stop"></i>選択曲を登録終了';
    button.onclick = endSelectedInlineTracks;
    const host = $('registrationEndBody') || $('songSubmit').parentElement;
    host.appendChild(button);
    decorateEndTrackOptions();
    refreshFormHeight();
  }

  function selectedEndOptions() {
    const out = $('inputOut');
    return out ? [...out.selectedOptions].filter(option => !option.disabled && option.value) : [];
  }

  function updateEndSelectionCount() {
    const count = selectedEndOptions().length;
    const label = $('registrationEndSelectionCount');
    const button = $('inlineEndTracksButton');
    if (label) label.textContent = count ? count + '曲選択中' : '未選択';
    if (button && !button.disabled) button.innerHTML = '<i class="fa-solid fa-stop"></i>' + (count ? count + '曲を登録終了' : '選択曲を登録終了');
  }

  function decorateEndTrackOptions() {
    const out = $('inputOut');
    if (!out) return;
    const year = $('inputYear') && $('inputYear').value;
    const active = tracks.filter(item => item.year === year && item.removedDate === 'Active');
    const duplicateCounts = new Map();
    active.forEach(item => {
      const key = songKey(item.title, item.artist);
      duplicateCounts.set(key, (duplicateCounts.get(key) || 0) + 1);
    });
    [...out.options].filter(option => !option.disabled).forEach((option, index) => {
      const track = active[index];
      if (!track) return;
      option.dataset.row = String(track.sourceIndex);
      if ((duplicateCounts.get(songKey(track.title, track.artist)) || 0) > 1) {
        option.textContent = '終了: ' + track.title + ' / ' + track.artist + '（登録 ' + (track.rawReg || '--') + '）';
      }
    });
    updateEndSelectionCount();
  }

  const updateOutWithRowIdentity = typeof window.updateOut === 'function' ? window.updateOut : null;
  if (updateOutWithRowIdentity) {
    window.updateOut = function () {
      updateOutWithRowIdentity();
      decorateEndTrackOptions();
    };
  }

  window.DSL_SET_INLINE_ADMIN_ACCESS = function (enabled) {
    inlineAdminAuthorized = !!enabled;
    const formToggle = $('formToggle');
    const formCard = formToggle && formToggle.closest('.card');
    if (formCard) formCard.hidden = !inlineAdminAuthorized;
    if (inlineAdminAuthorized) {
      installRegistrationUI();
      installInlineEndButton();
      installPublicPlaylistControls();
      installChronicalSpotify();
      updateChronicalPlaylistAction();
      updatePublicPlaylistControls();
      updateOut();
      maybeResumeSpotifyAction();
    } else {
      updateChronicalPlaylistAction();
      updatePublicPlaylistControls();
    }
  };

  function adminToken() {
    return sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
  }

  function renderAdminStatus() {
    const status = $('streamingAdminStatus');
    if (!status) return;
    const connected = !!currentAccessToken() || !!localStorage.getItem(REFRESH_KEY);
    status.textContent = (streamingConfig.clientId ? 'Client ID設定済み' : 'Client ID未設定') + ' / ' + (connected ? 'Spotify接続済み' : 'Spotify未接続') + ' / ' + (adminToken() ? '管理認証入力済み' : '管理認証未入力');
    const detail = $('streamingAuthDetail');
    const last = authStatus();
    if (detail) {
      detail.className = 'streaming-auth-detail ' + (last ? last.type : '');
      detail.textContent = last ? last.message : 'Spotify認証は管理機能を使うときだけ必要です。';
    }
  }

  function importClientIdFromUrl() {
    const url = new URL(location.href);
    const clientId = cleanValue(url.searchParams.get('spotify_client_id'));
    if (!clientId || !/^[A-Za-z0-9]{16,64}$/.test(clientId)) return;
    streamingConfig.clientId = clientId;
    saveConfig();
    url.searchParams.delete('spotify_client_id');
    history.replaceState({}, document.title, url.toString());
    setAuthStatus('success', 'この端末へSpotify Client IDを設定しました。管理トークンは別途入力してください。');
  }

  function installAdminPanel() {
    const formToggle = $('formToggle');
    const formCard = formToggle && formToggle.closest('.card');
    const chronicalAction = $('chronicalPlaylistAction');
    if (!ADMIN_MODE) {
      if (formCard) formCard.hidden = !inlineAdminAuthorized;
      if (chronicalAction) chronicalAction.hidden = true;
      return;
    }
    if (!formCard || $('streamingAdminPanel')) return;
    formCard.hidden = false;
    const panel = document.createElement('div');
    panel.id = 'streamingAdminPanel';
    panel.className = 'streaming-admin-panel';
    panel.innerHTML = '<div><small>DSL ADMIN</small><b>Spotify管理</b><span id="streamingAdminStatus"></span><span id="streamingAuthDetail" class="streaming-auth-detail"></span></div><div class="streaming-admin-actions"><button id="streamingSettingsButton" class="btn"><i class="fa-solid fa-lock"></i>認証設定</button><button id="migrationPreviewButton" class="btn"><i class="fa-brands fa-spotify"></i>移行プレビュー</button><button id="migrationDownloadButton" class="btn" disabled><i class="fa-solid fa-download"></i>結果JSON</button></div><div id="migrationProgress" class="streaming-migration-progress hidden"></div><div id="migrationResults" class="streaming-migration-results hidden"></div>';
    formCard.parentElement.insertBefore(panel, formCard);
    $('streamingSettingsButton').onclick = () => openSpotifySettings();
    $('migrationPreviewButton').onclick = runMigrationPreview;
    $('migrationDownloadButton').onclick = downloadMigrationPreview;
    renderAdminStatus();
    renderMigrationPreview();
  }

  function openSpotifySettings(message = '') {
    if (!hasInlineAdminAccess()) return;
    showDslModal('<div class="pr-10"><p class="text-[9px] text-green-300 font-black">DSL ADMIN</p><h3 class="text-xl font-black mt-1">Spotify管理認証</h3><p class="text-xs text-zinc-400 mt-1">設定値は公開ソースへ書き込まず、この端末にのみ保存します。</p></div><div class="spotify-settings"><label>Spotify Client ID<input id="spotifyClientIdInput" value="' + esc(streamingConfig.clientId) + '" autocomplete="off" placeholder="Spotify Developer DashboardのClient ID"></label><label>DSL管理トークン<input id="dslAdminTokenInput" type="password" value="' + esc(adminToken()) + '" autocomplete="off" placeholder="Apps Scriptで発行した管理トークン"></label><div class="spotify-settings-note">Redirect URI<br><b>' + esc(redirectUri()) + '</b><br>Spotify Developer Dashboardへ完全一致で登録してください。iPhoneではSafariの同じタブで接続してください。管理トークンはタブを閉じると消去されます。' + (message ? '<br><span class="text-amber-200">' + esc(message) + '</span>' : '') + '</div><div class="grid grid-cols-1 sm:grid-cols-2 gap-2"><button id="spotifySettingsSave" class="btn border border-zinc-700 bg-zinc-900 rounded-lg px-4 py-2 text-xs font-black">設定を保存</button><button id="spotifyShareSettings" class="btn border border-zinc-700 bg-zinc-900 rounded-lg px-4 py-2 text-xs font-black"><i class="fa-solid fa-share-nodes"></i>Client ID設定を共有</button><button id="spotifyVerifyConnection" class="btn border border-zinc-700 bg-zinc-900 rounded-lg px-4 py-2 text-xs font-black"><i class="fa-solid fa-signal"></i>接続状態を確認</button><button id="spotifyConnect" class="btn spotify-playlist-button"><i class="fa-brands fa-spotify"></i>Spotifyに接続</button></div></div>');
    const save = () => {
      streamingConfig.clientId = $('spotifyClientIdInput').value.trim();
      sessionStorage.setItem(ADMIN_TOKEN_KEY, $('dslAdminTokenInput').value.trim());
      saveConfig();
      renderAdminStatus();
    };
    $('spotifySettingsSave').onclick = () => {
      save();
      $('spotifySettingsSave').textContent = '保存しました';
    };
    $('spotifyConnect').onclick = async () => {
      save();
      await beginSpotifyAuthorization({ type: 'settings' });
    };
    $('spotifyShareSettings').onclick = async () => {
      save();
      await shareClientIdSettings();
    };
    $('spotifyVerifyConnection').onclick = async () => {
      save();
      await verifySpotifyConnection();
      openSpotifySettings(authStatus() && authStatus().message || '接続状態を確認しました。');
    };
  }

  async function shareClientIdSettings() {
    if (!streamingConfig.clientId) return openSpotifySettings('共有する前にClient IDを入力してください。');
    const url = new URL(adminUrl());
    url.searchParams.set('spotify_client_id', streamingConfig.clientId);
    const text = url.toString();
    try {
      if (navigator.share) {
        await navigator.share({ title: 'DSL Spotify管理設定', text: 'iPhoneのSafariで開いてください。管理トークンは含まれていません。', url: text });
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        alert('Client ID設定リンクをコピーしました。管理トークンは含まれていません。');
      } else {
        prompt('このURLをiPhoneのSafariで開いてください。', text);
      }
    } catch (error) {
      if (error && error.name !== 'AbortError') prompt('このURLをiPhoneのSafariで開いてください。', text);
    }
  }

  async function verifySpotifyConnection() {
    let token = currentAccessToken();
    if (!token) token = await refreshSpotifyAccess();
    if (!token) {
      setAuthStatus('error', '有効なSpotify接続がありません。「Spotifyに接続」を実行してください。');
      return false;
    }
    try {
      const response = await fetch('https://api.spotify.com/v1/me', { headers: { Authorization: 'Bearer ' + token } });
      if (!response.ok) {
        if (response.status === 401) {
          storageRemove(sessionStorage, ACCESS_KEY);
          storageRemove(sessionStorage, EXPIRES_KEY);
        }
        setAuthStatus('error', 'Spotify接続を確認できませんでした（' + response.status + '）。');
        return false;
      }
      const profile = await response.json();
      setAuthStatus('success', 'Spotify接続は正常です' + (profile.display_name ? ' / ' + profile.display_name : '') + '。');
      return true;
    } catch (error) {
      setAuthStatus('error', 'ネットワークのためSpotify接続を確認できませんでした。');
      return false;
    }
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
    if (!hasInlineAdminAccess() || !adminSession()) return alert('この端末の管理認証を確認できません。');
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
      action: 'addSong',
      adminSession: adminSession(),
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
    fetch(GAS_URL, { method: 'POST', mode: 'cors', cache: 'no-store', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(parameters) }).then(response => response.json()).then(async result => {
      if (result.status !== 'success') throw new Error(result.message || '登録失敗');
      streamingMetadata[metadataKey(title, artist)] = mergeStreamingValues(streamingMetadata[metadataKey(title, artist)], service);
      saveMetadata();
      if (mediaIntent) {
        const key = tagSongKey(title, artist);
        mediaIntentMap[key] = { title, artist, addedAt: Date.now() };
        saveMediaIntent();
        mediaTagChecked.delete(key);
        delete mediaTagCache[key];
      }
      resetSongForm();
      await init({ force: true, reason: 'inline-add' });
      if (mediaIntent) queueMediaTagScanChecked([{ title, artist }]);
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
    const master = masterFor(song.title, song.artist);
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
      distinctAlbum(values.album, song.title) ? '「' + distinctAlbum(values.album, song.title) + '」' : '',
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
      const description = [distinctAlbum(metadata.album, song.title) ? '「' + distinctAlbum(metadata.album, song.title) + '」' : '', formatDuration(metadata.durationMs), metadata.isrc ? 'ISRC ' + metadata.isrc : ''].filter(Boolean).join(' / ');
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
    else if (appleUrl) links.push('<a class="streaming-service-link legacy" href="' + esc(appleUrl) + '" target="_blank" rel="noopener"><i class="fa-solid fa-link"></i>旧楽曲リンク</a>');
    if (!links.length && otherUrl) links.push('<a class="streaming-service-link apple" href="' + esc(otherUrl) + '" target="_blank" rel="noopener"><i class="fa-solid fa-arrow-up-right-from-square"></i>楽曲リンク</a>');
    return links.length ? '<div class="streaming-service-links">' + links.join('') + '</div>' : '';
  }

  function serviceMetadataHtml(song) {
    const values = song.streaming || song;
    const chips = [
      distinctAlbum(values.album, song.title) ? '<span class="streaming-meta-chip"><i class="fa-solid fa-compact-disc"></i>' + esc(distinctAlbum(values.album, song.title)) + '</span>' : '',
      values.durationMs ? '<span class="streaming-meta-chip"><i class="fa-solid fa-clock"></i>' + formatDuration(values.durationMs) + '</span>' : '',
      values.isrc ? '<span class="streaming-meta-chip">ISRC ' + esc(values.isrc) + '</span>' : '',
      values.spotifyTrackId ? '<span class="streaming-meta-chip"><i class="fa-brands fa-spotify"></i>' + esc(values.spotifyTrackId) + '</span>' : ''
    ].filter(Boolean);
    return chips.length ? '<div class="streaming-meta-strip">' + chips.join('') + '</div>' : '';
  }

  const openModalBeforeStreaming = openModal;
  openModal = function (title, artist) {
    const song = masterFor(title, artist);
    openModalBeforeStreaming(song ? song.title : title, song ? song.artist : artist);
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
    const master = masterFor(song.title, song.artist);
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
    if ($('publicDatePlaylistButton')) {
      if (action) action.remove();
      return;
    }
    if (!action || !button) return;
    action.hidden = !hasInlineAdminAccess();
    if (!hasInlineAdminAccess()) return;
    const small = action.querySelector('small');
    if (small) small.textContent = 'SPOTIFY PLAYLIST';
    button.className = 'btn spotify-playlist-button';
    button.innerHTML = '<i class="fa-brands fa-spotify"></i>プレイリストを作成';
    button.onclick = openChronicalSpotifyPreview;
  }

  updateChronicalPlaylistAction = function () {
    updatePublicPlaylistControls();
    const panel = $('chronicalPlaylistAction');
    const button = $('chronicalPlaylistButton');
    const count = $('chronicalPlaylistCount');
    const input = $('historyDate');
    if ($('publicDatePlaylistButton')) {
      if (panel) panel.remove();
      return;
    }
    if (!panel || !button || !count || !input) return;
    if (!hasInlineAdminAccess()) {
      panel.hidden = true;
      panel.classList.add('hidden');
      return;
    }
    panel.hidden = false;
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
    openSpotifyPlaylistPreview({
      name: chronicalPlaylistTitle(value),
      description: 'DSL クロニカルストリームから作成',
      songs,
      pendingAction: { type: 'chronical', date: value }
    });
  }

  function seventyFiveMinuteTracks() {
    const active = tracks.filter(song => song.removedDate === 'Active');
    let selected = [];
    let duration = 0;
    for (const song of active) {
      const master = masterFor(song.title, song.artist);
      const milliseconds = Number((master && master.durationMs) || song.durationMs) || 0;
      if (milliseconds && duration + milliseconds > 75 * 60 * 1000) continue;
      selected.push(song);
      duration += milliseconds;
    }
    const awards = window.DSL_AWARDS_ENGINE;
    if (awards) {
      const term = awards.topTermForYear(window.DSL_AWARDS_STATE || {}, new Date().getFullYear());
      selected = awards.ensureTopArtistInPlaylist(selected, active, term, {
        limitMs: 75 * 60 * 1000,
        duration: row => {
          const master = masterFor(row.title, row.artist);
          return Number((master && master.durationMs) || row.durationMs) || 0;
        }
      });
    }
    return selected;
  }

  function openSeventyFiveSpotifyPreview() {
    const songs = seventyFiveMinuteTracks();
    if (!songs.length) return alert('登録中の曲がありません。');
    openSpotifyPlaylistPreview({
      name: 'DailySoundLog 75 MINUTES',
      description: 'DailySoundLogの登録中楽曲から作成',
      songs,
      pendingAction: { type: 'playlist75' }
    });
  }

  function openPublicDateSpotifyPreview(value) {
    if (!value) return alert('日付を選択してください。');
    const songs = chronicalTracksForDate(value);
    if (!songs.length) return alert('この日に在籍していた曲はありません。');
    openSpotifyPlaylistPreview({
      name: chronicalPlaylistTitle(value),
      description: 'DailySoundLogの日付指定記録から作成',
      songs,
      pendingAction: { type: 'chronical', date: value }
    });
  }

  function setPublicPlaylistControlVisibility(element, visible) {
    if (!element) return;
    element.hidden = !visible;
    element.classList.toggle('hidden', !visible);
  }

  function updatePublicPlaylistControls() {
    const allowed = hasInlineAdminAccess();
    const action = $('public75PlaylistAction');
    const button75 = $('public75PlaylistButton');
    const count75 = $('public75PlaylistCount');
    const dateButton = $('publicDatePlaylistButton');
    const input = $('historyDate');
    setPublicPlaylistControlVisibility(action, allowed);
    setPublicPlaylistControlVisibility(dateButton, allowed);
    if (!allowed) return;
    const songs75 = seventyFiveMinuteTracks();
    if (button75) button75.disabled = !songs75.length;
    if (count75) count75.textContent = songs75.length ? songs75.length + '曲を候補にSpotifyへ保存' : '登録中の曲がありません';
    const dateSongs = input && input.value ? chronicalTracksForDate(input.value) : [];
    if (dateButton) {
      dateButton.disabled = !input || !input.value || !dateSongs.length;
      dateButton.title = !input || !input.value ? '日付を選択してください' : dateSongs.length ? chronicalPlaylistTitle(input.value) + 'を作成' : 'この日の対象曲はありません';
    }
  }

  function installPublicPlaylistControls() {
    const input = $('historyDate');
    const dateRow = input && input.parentElement;
    if (!input || !dateRow) return;
    dateRow.classList.add('chronical-date-controls');
    if (!$('public75PlaylistAction')) {
      const action = document.createElement('div');
      action.id = 'public75PlaylistAction';
      action.className = 'public-playlist-action hidden';
      action.hidden = true;
      action.innerHTML = '<div class="public-playlist-copy"><small>75 MINUTES</small><b id="public75PlaylistCount">登録中の曲から作成</b></div><button id="public75PlaylistButton" type="button" class="btn spotify-playlist-button"><i class="fa-brands fa-spotify"></i>Spotifyで作成</button>';
      dateRow.before(action);
      $('public75PlaylistButton').onclick = openSeventyFiveSpotifyPreview;
    }
    if (!$('publicDatePlaylistButton')) {
      const button = document.createElement('button');
      button.id = 'publicDatePlaylistButton';
      button.type = 'button';
      button.className = 'btn spotify-playlist-button public-date-playlist-button hidden';
      button.hidden = true;
      button.innerHTML = '<i class="fa-brands fa-spotify"></i>Spotifyで作成';
      button.onclick = () => openPublicDateSpotifyPreview(input.value);
      dateRow.appendChild(button);
    }
    if (!input.dataset.spotifyPlaylistBound) {
      input.dataset.spotifyPlaylistBound = '1';
      input.addEventListener('input', updatePublicPlaylistControls);
      input.addEventListener('change', updatePublicPlaylistControls);
    }
    const legacyAction = $('chronicalPlaylistAction');
    if (legacyAction) legacyAction.remove();
    updatePublicPlaylistControls();
  }

  function openSpotifyPlaylistPreview(options) {
    if (!hasInlineAdminAccess()) return alert('この端末の管理者認証を確認できませんでした。');
    const list = options.songs.map(song => '<div class="apple-playlist-song">' + cover(song.img) + '<span class="min-w-0"><b class="block text-[10px] truncate">' + esc(song.title) + '</b><span class="block text-[8px] text-zinc-500 truncate">' + esc(song.artist) + '</span></span></div>').join('');
    showDslModal('<div class="pr-10"><p class="text-[9px] text-green-300 font-black">SPOTIFY PLAYLIST</p><h3 class="text-xl font-black mt-1">' + esc(options.name) + '</h3><p class="text-xs text-zinc-400 mt-1">' + options.songs.length + '曲を新しい非公開プレイリストとして保存します。</p></div><div class="apple-playlist-preview">' + list + '</div><div id="spotifyPlaylistStatus" class="apple-playlist-status">Spotifyにない曲は照合結果から除外します。</div><button id="spotifyPlaylistConfirm" class="btn spotify-playlist-button w-full"><i class="fa-brands fa-spotify"></i>Spotifyに保存</button>');
    $('spotifyPlaylistConfirm').onclick = () => createSpotifyPlaylist(options);
  }

  async function createSpotifyPlaylist(options) {
    const button = $('spotifyPlaylistConfirm');
    const status = $('spotifyPlaylistStatus');
    if (!button || button.disabled) return;
    if (!hasInlineAdminAccess()) {
      status.textContent = 'この端末の管理者認証を確認できませんでした。ページを更新して再試行してください。';
      return;
    }
    button.disabled = true;
    button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>Spotifyに接続中';
    status.textContent = 'Spotify上の曲を照合しています。';
    try {
      const token = await ensureSpotifyAccess(options.pendingAction);
      if (!token) return;
      const resolved = [];
      for (const song of options.songs) resolved.push({ song, id: await findSpotifyTrackId(song) });
      const ids = [...new Set(resolved.map(item => item.id).filter(Boolean))];
      const missing = resolved.filter(item => !item.id);
      if (!ids.length) throw new Error('Spotifyで対象曲を確認できませんでした。');
      status.textContent = ids.length + '曲を確認しました。プレイリストを作成しています。';
      const playlist = await spotifyApi(PLAYLIST_API.createPath(), {
        method: 'POST',
        body: JSON.stringify({
          name: options.name,
          description: options.description,
          public: false
        })
      });
      for (let index = 0; index < ids.length; index += 100) {
        await spotifyApi(PLAYLIST_API.itemsPath(playlist.id), {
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
      if (error && error.needsSpotifyReauthorization) {
        button.innerHTML = '<i class="fa-brands fa-spotify"></i>Spotifyを再認証';
        button.onclick = () => beginSpotifyAuthorization(options.pendingAction, true);
      } else {
        button.innerHTML = '<i class="fa-brands fa-spotify"></i>もう一度試す';
        button.onclick = () => createSpotifyPlaylist(options);
      }
    }
  }

  window.DSL_PUBLIC_PLAYLISTS = {
    openSeventyFive: openSeventyFiveSpotifyPreview,
    openDate: openPublicDateSpotifyPreview,
    reconnect: pendingAction => beginSpotifyAuthorization(pendingAction || { type: 'settings' }, true)
  };

  function matchText(value) {
    return String(value || '').normalize('NFKC').toLowerCase().replace(/[\s\u3000'"`´’‘“”・･.,!?！？:：;；/\\()（）\[\]【】「」『』_-]+/g, '');
  }

  function versionMarkers(value) {
    const text = String(value || '').normalize('NFKC').toLowerCase();
    const definitions = {
      live: /\blive\b|ライブ/,
      remaster: /remaster|リマスタ/,
      acoustic: /acoustic|アコースティック/,
      instrumental: /instrumental|inst\.?\b|インスト(?:ゥルメンタル)?/,
      tv: /tv(?:\s|-)?size|テレビサイズ/,
      cover: /\bcover\b|カバー/,
      karaoke: /karaoke|カラオケ/,
      remix: /remix|リミックス/,
      edit: /\bedit\b|radio edit|short ver|short version/,
      mono: /\bmono\b/,
      demo: /\bdemo\b|デモ/
    };
    return Object.keys(definitions).filter(key => definitions[key].test(text)).sort();
  }

  function sameMarkers(left, right) {
    return versionMarkers(left).join('|') === versionMarkers(right).join('|');
  }

  function migrationTarget(master) {
    const rows = (master.history || []).filter(row => {
      const values = row.streaming || row;
      return cleanValue(values.appleMusicUrl) || providerFromUrl(row.legacyLink || row.link) === 'appleMusic';
    });
    if (!rows.length) return null;
    const values = master.streaming || master;
    const spotifyUrl = cleanValue(values.spotifyUrl);
    return {
      key: metadataKey(master.title, master.artist),
      title: master.title,
      artist: master.artist,
      isrc: cleanValue(values.isrc).toUpperCase(),
      album: cleanValue(values.album),
      durationMs: Number(values.durationMs) || 0,
      spotifyUrl,
      rows: rows.map(row => ({
        year: row.year,
        row: row.sourceIndex,
        legacyLink: cleanValue(row.appleMusicUrl || (row.streaming && row.streaming.appleMusicUrl) || row.legacyLink || row.link)
      }))
    };
  }

  function buildMigrationTargets() {
    return masters.map(migrationTarget).filter(Boolean).sort((left, right) => left.artist.localeCompare(right.artist, 'ja') || left.title.localeCompare(right.title, 'ja'));
  }

  function migrationCandidate(item, target) {
    const metadata = spotifyTrackMetadata(item);
    const candidateArtists = Array.isArray(item.artists) ? item.artists.map(artist => artist.name) : [];
    const titleExact = matchText(item.name) === matchText(target.title);
    const artistExact = candidateArtists.some(name => matchText(name) === matchText(target.artist));
    const artistClose = artistExact || candidateArtists.some(name => matchText(name).includes(matchText(target.artist)) || matchText(target.artist).includes(matchText(name)));
    const albumExact = !!target.album && matchText(item.album && item.album.name) === matchText(target.album);
    const durationDifference = target.durationMs ? Math.abs(Number(item.duration_ms || 0) - target.durationMs) : null;
    const markerMatch = sameMarkers(target.title + ' ' + target.album, item.name + ' ' + (item.album && item.album.name || ''));
    const isrcExact = !!target.isrc && target.isrc === metadata.isrc;
    let score = (titleExact ? 50 : matchText(item.name).includes(matchText(target.title)) || matchText(target.title).includes(matchText(item.name)) ? 30 : 0)
      + (artistExact ? 35 : artistClose ? 22 : 0)
      + (albumExact ? 10 : 0)
      + (durationDifference !== null && durationDifference <= 2000 ? 10 : durationDifference !== null && durationDifference <= 5000 ? 5 : 0);
    if (isrcExact) score = 100;
    if (!markerMatch) score -= 45;
    return {
      ...metadata,
      score: Math.max(0, score),
      isrcExact,
      titleExact,
      artistExact,
      albumExact,
      markerMatch,
      durationDifference
    };
  }

  async function resolveMigrationTarget(target) {
    if (target.spotifyUrl) return { key: target.key, status: 'skipped', target, candidates: [], selected: null, reason: 'Spotifyリンク登録済み' };
    const query = target.isrc ? 'isrc:' + target.isrc : 'track:"' + target.title + '" artist:"' + target.artist + '"';
    const data = await spotifyApi('/search?' + new URLSearchParams({ q: query, type: 'track', market: 'JP', limit: '10' }).toString(), { pendingAction: { type: 'migration' } });
    const items = data && data.tracks && Array.isArray(data.tracks.items) ? data.tracks.items : [];
    const candidates = items.map(item => migrationCandidate(item, target)).sort((left, right) => right.score - left.score).slice(0, 5);
    if (!candidates.length) return { key: target.key, status: 'notFound', target, candidates: [], selected: null, reason: '候補なし' };
    const first = candidates[0];
    const gap = first.score - (candidates[1] ? candidates[1].score : 0);
    const confirmed = first.isrcExact || (first.score >= 92 && gap >= 8 && first.titleExact && first.artistExact && first.markerMatch);
    return {
      key: target.key,
      status: confirmed ? 'confirmed' : 'review',
      target,
      candidates,
      selected: confirmed ? first : null,
      reason: first.isrcExact ? 'ISRC一致' : confirmed ? '曲名・アーティスト・版・補助情報が一致' : '候補の手動確認が必要'
    };
  }

  function migrationCounts(state) {
    return (state.results || []).reduce((counts, result) => {
      counts[result.status] = (counts[result.status] || 0) + 1;
      return counts;
    }, { confirmed: 0, review: 0, notFound: 0, skipped: 0, error: 0 });
  }

  function saveMigrationState(state) {
    state.updatedAt = new Date().toISOString();
    localStorage.setItem(MIGRATION_KEY, JSON.stringify(state));
  }

  function migrationState() {
    return readJson(localStorage, MIGRATION_KEY, null);
  }

  function renderMigrationPreview() {
    if (!ADMIN_MODE) return;
    const progress = $('migrationProgress');
    const results = $('migrationResults');
    const download = $('migrationDownloadButton');
    if (!progress || !results || !download) return;
    const state = migrationState();
    if (!state) {
      progress.classList.add('hidden');
      results.classList.add('hidden');
      download.disabled = true;
      return;
    }
    const counts = migrationCounts(state);
    progress.classList.remove('hidden');
    progress.innerHTML = '<div class="migration-progress-head"><b>' + state.cursor + ' / ' + state.total + '曲</b><span>' + esc(state.status === 'complete' ? 'プレビュー完了' : state.status === 'paused' ? '一時停止' : '処理中') + '</span></div><div class="migration-progress-track"><span style="width:' + (state.total ? Math.round(state.cursor / state.total * 100) : 0) + '%"></span></div><div class="migration-counts"><span class="confirmed">確定 ' + counts.confirmed + '</span><span class="review">要確認 ' + counts.review + '</span><span>未発見 ' + counts.notFound + '</span><span>スキップ ' + counts.skipped + '</span><span>エラー ' + counts.error + '</span></div>';
    const visible = (state.results || []).filter(result => result.status !== 'skipped').slice(-80).reverse();
    results.classList.toggle('hidden', !visible.length);
    results.innerHTML = visible.map(result => {
      const options = (result.candidates || []).map((candidate, index) => '<option value="' + index + '"' + (result.selected && result.selected.spotifyTrackId === candidate.spotifyTrackId ? ' selected' : '') + '>' + esc(candidate.title + ' / ' + candidate.artist + ' / ' + candidate.album + ' (' + candidate.score + '点)') + '</option>').join('');
      return '<div class="migration-result ' + esc(result.status) + '"><div><b>' + esc(result.target.title) + '</b><span>' + esc(result.target.artist) + '</span><small>' + esc(result.reason || '') + ' / ' + result.target.rows.length + '行</small></div>' + (result.status === 'review' || result.status === 'confirmed' ? '<select data-migration-choice="' + esc(result.key) + '"><option value="">候補を選択</option>' + options + '</select>' : '') + '</div>';
    }).join('');
    results.querySelectorAll('[data-migration-choice]').forEach(select => {
      select.onchange = () => confirmMigrationCandidate(select.dataset.migrationChoice, select.value);
    });
    download.disabled = !(state.results && state.results.length);
    const button = $('migrationPreviewButton');
    if (button && !migrationRunning) button.innerHTML = state.status === 'complete' ? '<i class="fa-solid fa-rotate"></i>再プレビュー' : '<i class="fa-solid fa-play"></i>続きから再開';
  }

  function confirmMigrationCandidate(key, candidateIndex) {
    const state = migrationState();
    if (!state) return;
    const result = state.results.find(item => item.key === key);
    const candidate = result && result.candidates[Number(candidateIndex)];
    if (!result || !candidate) return;
    result.selected = candidate;
    result.status = 'confirmed';
    result.reason = '管理者が候補を手動確定';
    saveMigrationState(state);
    renderMigrationPreview();
  }

  async function runMigrationPreview() {
    if (!ADMIN_MODE || migrationRunning) {
      migrationStopRequested = true;
      return;
    }
    if (!streamingConfig.clientId || !adminToken()) return openSpotifySettings('プレビュー前にClient IDとDSL管理トークンを設定してください。');
    const token = await ensureSpotifyAccess({ type: 'migration' });
    if (!token) return;
    const targets = buildMigrationTargets();
    const keys = targets.map(target => target.key);
    let state = migrationState();
    if (!state || state.status === 'complete' || JSON.stringify(state.keys) !== JSON.stringify(keys)) {
      state = { version: 1, status: 'running', startedAt: new Date().toISOString(), updatedAt: '', cursor: 0, total: targets.length, keys, results: [] };
    } else {
      state.status = 'running';
    }
    migrationRunning = true;
    migrationStopRequested = false;
    const button = $('migrationPreviewButton');
    if (button) button.innerHTML = '<i class="fa-solid fa-pause"></i>一時停止';
    try {
      for (let index = state.cursor; index < targets.length; index++) {
        if (migrationStopRequested) break;
        try {
          const result = await resolveMigrationTarget(targets[index]);
          state.results = state.results.filter(item => item.key !== result.key);
          state.results.push(result);
        } catch (error) {
          state.results.push({ key: targets[index].key, status: 'error', target: targets[index], candidates: [], selected: null, reason: error.message || 'APIエラー' });
          if (/利用上限|認証|403/.test(error.message || '')) migrationStopRequested = true;
        }
        state.cursor = index + 1;
        state.status = migrationStopRequested ? 'paused' : 'running';
        saveMigrationState(state);
        renderMigrationPreview();
        await wait(220);
      }
      state.status = state.cursor >= targets.length ? 'complete' : 'paused';
      saveMigrationState(state);
    } finally {
      migrationRunning = false;
      renderMigrationPreview();
    }
  }

  function downloadMigrationPreview() {
    const state = migrationState();
    if (!state) return;
    const exportData = {
      generatedAt: new Date().toISOString(),
      mode: 'preview-only',
      notice: 'Google Sheetsへの書き込みは未実行です。legacyLinkは復旧用バックアップとして保持してください。',
      counts: migrationCounts(state),
      results: state.results
    };
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' }));
    link.download = 'dsl-spotify-migration-preview-' + new Date().toISOString().slice(0, 10) + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  async function maybeResumeSpotifyAction() {
    if (resumingSpotifyAction || !hasInlineAdminAccess() || !masters.length) return;
    const pending = readJson(localStorage, PENDING_KEY, readJson(sessionStorage, PENDING_KEY, null));
    if (!pending) return;
    resumingSpotifyAction = true;
    storageRemove(localStorage, PENDING_KEY);
    storageRemove(sessionStorage, PENDING_KEY);
    if (pending.type === 'chronical' && pending.date) {
      const input = $('historyDate');
      if (input) input.value = pending.date;
      searchHistory();
      openChronicalSpotifyPreview();
      const status = $('spotifyPlaylistStatus');
      if (status) status.textContent = 'Spotifyへの接続が完了しました。保存ボタンを押してください。';
    } else if (pending.type === 'playlist75') {
      openSeventyFiveSpotifyPreview();
      const status = $('spotifyPlaylistStatus');
      if (status) status.textContent = 'Spotifyへの接続が完了しました。保存ボタンを押してください。';
    } else if (pending.type === 'registration' && pending.trackId) {
      const input = $('inputLink');
      if (input) input.value = 'https://open.spotify.com/track/' + pending.trackId;
      await loadSpotifyRegistrationMetadata(input.value);
    } else if (pending.type === 'migration') {
      await runMigrationPreview();
    }
    resumingSpotifyAction = false;
  }

  const renderAllBeforeStreaming = renderAll;
  renderAll = function () {
    renderAllBeforeStreaming();
    renderAdminStatus();
    renderMigrationPreview();
    updatePublicPlaylistControls();
    maybeResumeSpotifyAction();
  };

  function installStreamingServices() {
    const sharedClientId = localStorage.getItem(ADMIN_SPOTIFY_CLIENT_KEY) || '';
    if (!streamingConfig.clientId && sharedClientId) {
      streamingConfig.clientId = sharedClientId;
      saveConfig();
    }
    importClientIdFromUrl();
    installRegistrationUI();
    installPublicPlaylistControls();
    installChronicalSpotify();
    installAdminPanel();
    updateLinkStatus();
    pollSpotifyHandoff();
    handleSpotifyCallback().then(maybeResumeSpotifyAction).catch(error => {
      setAuthStatus('error', 'Spotify認証処理でエラーが発生しました: ' + (error.message || error));
    });
    window.addEventListener('pageshow', () => {
      renderAdminStatus();
      pollSpotifyHandoff();
      maybeResumeSpotifyAction();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) pollSpotifyHandoff();
    });
  }

  installStreamingServices();
})();
