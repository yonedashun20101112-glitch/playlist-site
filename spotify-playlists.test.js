'use strict';

const fs = require('fs');
const api = require('./spotify-playlists.js');

async function main() {
  if (api.privateScope !== 'playlist-modify-private') throw new Error('Private playlist scope is incorrect');
  if (api.createPath() !== '/me/playlists') throw new Error('Current-user playlist endpoint is incorrect');
  if (api.itemsPath('a/b') !== '/playlists/a%2Fb/items') throw new Error('Playlist items endpoint is incorrect');

  const forbidden = await api.responseError(new Response(JSON.stringify({ error: { message: 'Forbidden' } }), {
    status: 403,
    headers: { 'Content-Type': 'application/json' }
  }));
  if (!forbidden.needsSpotifyReauthorization || !forbidden.message.includes('playlist-modify-private') || !forbidden.message.includes('Forbidden')) {
    throw new Error('403 guidance is incomplete');
  }

  const unauthorized = await api.responseError(new Response('', { status: 401 }));
  if (!unauthorized.needsSpotifyReauthorization || !unauthorized.message.includes('再接続')) throw new Error('401 guidance is incomplete');

  const admin = fs.readFileSync('admin.js', 'utf8');
  const streaming = fs.readFileSync('streaming-services.js', 'utf8');
  const sync = fs.readFileSync('data-sync.js', 'utf8');
  const combined = admin + '\n' + streaming;
  if (/\/users\/[^'"\s]*\/playlists|\/playlists\/[^'"\s]*\/tracks/.test(combined)) throw new Error('Removed Spotify playlist endpoint remains');
  if (!admin.includes('PLAYLIST_API.createPath()') || !admin.includes('PLAYLIST_API.itemsPath(playlist.id)')) throw new Error('Admin playlist flow does not use current endpoints');
  if (!streaming.includes('PLAYLIST_API.createPath()') || !streaming.includes('PLAYLIST_API.itemsPath(playlist.id)')) throw new Error('Public playlist flow does not use current endpoints');
  if (!streaming.includes("if (!hasInlineAdminAccess()) return alert")) throw new Error('Public playlist operation is not admin-gated');
  if (!streaming.includes('openSeventyFive: openSeventyFiveSpotifyPreview') || !streaming.includes('openDate: openPublicDateSpotifyPreview')) throw new Error('Public playlist actions are not exposed');
  if (!streaming.includes('public75PlaylistButton') || !streaming.includes('publicDatePlaylistButton')) throw new Error('Chronical Stream playlist controls are missing');
  if (!sync.includes("const adminTools = authenticated") || !sync.includes('deviceCreate75Playlist') || !sync.includes('deviceCreateDatePlaylist')) throw new Error('Authenticated public controls are missing');
  if (!streaming.includes("adminAction('startSpotifyHandoff'") || !streaming.includes("adminAction('claimSpotifyHandoff'")) throw new Error('Standalone Spotify handoff is missing');

  console.log('Spotify playlist tests passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
