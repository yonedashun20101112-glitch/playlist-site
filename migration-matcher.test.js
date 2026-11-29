'use strict';
const assert = require('assert');
const matcher = require('./migration-matcher.js');

function candidate(overrides = {}) {
  return {
    id: overrides.id || 'track-a',
    name: overrides.name || 'GOOD DAY',
    artist: overrides.artist || 'Artist One',
    isrc: overrides.isrc || 'JPAAA2600001',
    album: overrides.album || 'Album',
    durationMs: overrides.durationMs || 220000,
    popularity: overrides.popularity || 50
  };
}

let result = matcher.classify(
  { title: 'ＧＯＯＤ　ＤＡＹ', artist: 'Artist One' },
  [candidate()]
);
assert.equal(result.status, 'confirmed');
assert.match(result.reason, /単一候補/);

result = matcher.classify(
  { title: '逆夢 - English Subtitle', artist: 'King Gnu' },
  [candidate({ id: 'a', name: '逆夢', artist: 'King Gnu', isrc: 'JPAAA2600010' })]
);
assert.equal(result.status, 'confirmed');

result = matcher.classify(
  { title: 'Song', artist: '髙橋 優' },
  [candidate({ id: 'a', name: 'Song', artist: '高橋優', isrc: 'JPAAA2600020' }), candidate({ id: 'b', name: 'Song', artist: '高橋 優', isrc: 'JPAAA2600020' })]
);
assert.equal(result.status, 'confirmed');
assert.equal(result.candidates.length, 1);
assert.equal(result.candidates[0].duplicateCount, 2);

result = matcher.classify(
  { title: 'Song', artist: 'Artist One' },
  [candidate({ id: 'a', name: 'Song', isrc: 'JPAAA2600030' }), candidate({ id: 'b', name: 'Song', isrc: 'JPAAA2600031' })]
);
assert.equal(result.status, 'review');
assert.match(result.reason, /異なるISRC/);

result = matcher.classify(
  { title: 'Song', artist: 'Artist One' },
  [candidate({ name: 'Song - Live', isrc: 'JPAAA2600040' })]
);
assert.equal(result.status, 'review');
assert.match(result.reason, /版表記/);

result = matcher.classify({ title: 'Missing', artist: 'Nobody' }, []);
assert.equal(result.status, 'notFound');

console.log('Migration matcher tests passed');
