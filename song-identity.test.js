'use strict';

const assert = require('assert');
const identity = require('./song-identity.js');

assert.notEqual(
  identity.trackKey({ title: '群青', artist: 'YOASOBI', spotifyTrackId: '0T4AitQuq8IJhWBWuZwkFA' }),
  identity.trackKey({ title: '群青謳歌', artist: 'Eve', spotifyTrackId: '1eb9Vvbbk2OgI0CbyMmBkw' })
);
assert.equal(
  identity.trackKey({ title: '群青謳歌', artist: 'Eve', spotifyTrackId: '1eb9Vvbbk2OgI0CbyMmBkw' }),
  identity.trackKey({ title: '群青讃歌', artist: 'Eve', spotifyUrl: 'https://open.spotify.com/track/1eb9Vvbbk2OgI0CbyMmBkw' })
);
assert.equal(identity.mediaTitleMatches('群青', '群青 (YOASOBIの曲)'), true);
assert.equal(identity.mediaTitleMatches('群青', '群青謳歌'), false);
assert.equal(identity.mediaTitleMatches('群青', '群青讃歌'), false);
assert.equal(identity.textMentionsTitle('YOASOBIの楽曲「群青」は主題歌です。', '群青'), true);
assert.equal(identity.textMentionsTitle('Eveの群青讃歌はテーマソングです。', '群青'), false);
assert.equal(identity.sameDisplayText('１０００日間', '1000日間'), true);
assert.equal(identity.sameDisplayText('1000日間', '1000日間 - EP'), false);

console.log('Song identity tests passed');
