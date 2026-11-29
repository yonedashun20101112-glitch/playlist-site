(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.DSL_SPOTIFY_PLAYLISTS = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const privateScope = 'playlist-modify-private';

  function createPath() {
    return '/me/playlists';
  }

  function itemsPath(playlistId) {
    return '/playlists/' + encodeURIComponent(String(playlistId || '')) + '/items';
  }

  async function responseError(response) {
    let detail = '';
    try {
      const payload = await response.clone().json();
      detail = String((payload.error && payload.error.message) || payload.message || '').trim();
    } catch (error) {
      try { detail = String(await response.text()).trim(); } catch (readError) {}
    }
    const suffix = detail ? ' 詳細: ' + detail : '';
    let message = 'Spotify APIで処理できませんでした（' + response.status + '）。' + suffix;
    if (response.status === 401) message = 'Spotify接続の有効期限が切れています。Spotifyへ再接続してください。' + suffix;
    if (response.status === 403) message = 'Spotify API 403: 非公開プレイリストの作成権限を確認できません。Spotifyへ再接続し、「非公開プレイリストの管理（playlist-modify-private）」を許可してください。開発モードではSpotify Developer Dashboardの許可ユーザーも確認してください。' + suffix;
    if (response.status === 404) message = 'Spotify APIの対象が見つかりません。プレイリスト作成APIの接続先を確認してください。' + suffix;
    const error = new Error(message);
    error.spotifyStatus = response.status;
    error.needsSpotifyReauthorization = response.status === 401 || response.status === 403;
    return error;
  }

  return { privateScope, createPath, itemsPath, responseError };
});
