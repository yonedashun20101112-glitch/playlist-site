'use strict';

const assert = require('assert');
const awards = require('./awards-engine.js');

const tracks = [
  { year: '2024', title: 'Earlier Song', artist: 'Artist Alpha', regDate: '2024/10/01', removedDate: '2024/10/31', days: 31 },
  { year: '2025', title: 'Legacy Song', artist: 'Artist Alpha', regDate: '2025/01/01', removedDate: '2025/06/30', img: 'alpha.jpg' },
  { year: '2025', title: 'Repeat Song', artist: 'Artist Beta', regDate: '2025/01/01', removedDate: '2025/01/10' },
  { year: '2025', title: 'Repeat Song', artist: 'Artist Beta', regDate: '2025/06/01', removedDate: '2025/06/30' },
  { year: '2025', title: 'New Star', artist: 'Artist New', regDate: '2025/02/01', removedDate: '2025/05/31' }
];

const result = awards.calculateAwards(tracks, 2025, { now: '2025-12-31T12:00:00+09:00' });
assert.equal(result.objectiveResults.longest_song.recipient, 'Legacy Song');
assert.equal(result.objectiveResults.longest_song.metric, '181日間');
assert.equal(result.objectiveResults.longest_artist.recipient, 'Artist Alpha');
assert.equal(result.objectiveResults.most_registered_song.recipient, 'Repeat Song');
assert.equal(result.objectiveResults.most_registered_song.metric, '2回');
assert.equal(result.objectiveResults.most_registered_artist.recipient, 'Artist Beta');
assert.equal(result.objectiveResults.rookie.recipient, 'Artist New');
assert.equal(result.objectiveResults.comeback.recipient, 'Repeat Song');
assert.equal(result.objectiveResults.long_seller.recipient, 'Legacy Song');
assert.equal(result.objectiveResults.song_of_year.recipient, 'Legacy Song');
assert.equal(result.objectiveResults.discovery.recipient, 'Legacy Song');
assert.equal(awards.AWARD_DEFINITIONS.filter(item => item.type === 'objective').length, 9);
assert.equal(awards.AWARD_DEFINITIONS.filter(item => item.type === 'subjective').length, 0);

const aliasResult = awards.calculateAwards([
  { year: '2025', title: '群青謳歌', artist: 'Eve', regDate: '2025/11/08', removedDate: '2025/12/31', spotifyTrackId: '1eb9Vvbbk2OgI0CbyMmBkw' },
  { year: '2026', title: '群青讃歌', artist: 'Eve', regDate: '2026/12/02', removedDate: 'Active', spotifyTrackId: '1eb9Vvbbk2OgI0CbyMmBkw' },
  { year: '2025', title: '群青', artist: 'YOASOBI', regDate: '2025/12/23', removedDate: '2025/12/28', spotifyTrackId: '0T4AitQuq8IJhWBWuZwkFA' }
], 2026, { now: '2026-12-03T12:00:00+09:00' });
assert.equal(aliasResult.stats.tracks, 1);
assert.equal(aliasResult.objectiveResults.longest_song.recipient, '群青讃歌');

const reason = awards.topArtistSelectionReason(tracks, 2025, 'Artist Alpha');
assert.ok(reason.includes('1曲'));
assert.ok(reason.includes('181日間'));
assert.ok(reason.includes('過去の接点を確認する参考情報'));
assert.ok(reason.includes('次の一年に意識して聴き'));

const defaultTerms = awards.mergeTopArtistTerms({});
assert.deepEqual(defaultTerms['2025'].artists, ['YOASOBI', 'back number']);
assert.deepEqual(defaultTerms['2026'].artists, ['Mr.Children']);
assert.deepEqual(defaultTerms['2027'].artists, ['WANIMA']);
assert.equal(defaultTerms['2027'].ruleApplies, true);
assert.ok(defaultTerms['2027'].reasons.WANIMA.includes('2026年度に最も多く聴いたアーティストを表彰するものではありません'));
assert.ok(defaultTerms['2027'].reasons.WANIMA.includes('これから聴く対象'));
assert.ok(defaultTerms['2027'].reasons.WANIMA.includes('合計24日間'));
assert.ok(defaultTerms['2027'].reasons.WANIMA.length > 500);

const legacyPendingTerms = awards.mergeTopArtistTerms({
  '2027': { year: 2027, artists: [], note: 'DSL AWARDS 2026で選出予定です。', reasons: {}, ruleApplies: true, sourceAwardYear: 2026 }
});
assert.deepEqual(legacyPendingTerms['2027'].artists, ['WANIMA']);
assert.equal(legacyPendingTerms['2027'].note, defaultTerms['2027'].note);

const legacyReasonTerms = awards.mergeTopArtistTerms({
  '2027': { year: 2027, artists: ['WANIMA'], reasons: { WANIMA: '旧制度の選出理由' } }
});
assert.equal(legacyReasonTerms['2027'].reasons.WANIMA, defaultTerms['2027'].reasons.WANIMA);

const staleCandidateTerms = awards.mergeTopArtistTerms({
  '2027': { year: 2027, artists: ['旧候補'], updatedAt: '2026-12-10T00:00:00+09:00', reasons: { '旧候補': '旧理由' } }
});
assert.deepEqual(staleCandidateTerms['2027'].artists, ['WANIMA']);
const correctedTerms = awards.mergeTopArtistTerms({
  '2027': { year: 2027, artists: ['訂正候補'], updatedAt: '2026-12-23T00:00:00+09:00', reasons: { '訂正候補': '訂正理由' } }
});
assert.deepEqual(correctedTerms['2027'].artists, ['訂正候補']);

const term2027 = { year: 2027, artists: ['Artist Alpha'], ruleApplies: true };
const active = { year: '2027', title: 'Required Song', artist: 'Artist Alpha', regDate: '2027/01/01', removedDate: 'Active' };
const other = { year: '2027', title: 'Other Song', artist: 'Artist Other', regDate: '2027/01/01', removedDate: 'Active' };
assert.ok(awards.endingTopArtistWarning([active, other], active, term2027).includes('在籍曲が0曲'));
assert.equal(awards.endingTopArtistWarning([active, { ...active, title: 'Second Required' }], active, term2027), '');

const enforced = awards.ensureTopArtistInPlaylist([other], [other, active], term2027);
assert.equal(enforced[0], active);
assert.equal(enforced.length, 2);
const trimmed = awards.ensureTopArtistInPlaylist(
  [{ ...other, title: 'Long Other', durationMs: 4400000 }],
  [{ ...other, title: 'Long Other', durationMs: 4400000 }, { ...active, durationMs: 200000 }],
  term2027,
  { limitMs: 4500000, duration: row => row.durationMs }
);
assert.equal(trimmed.length, 1);
assert.equal(trimmed[0].artist, 'Artist Alpha');

const compliance = awards.termCompliance([active], 2027, { topArtistTerms: { '2027': term2027 } }, new Date('2027-06-30T12:00:00+09:00'));
assert.equal(compliance.status, 'compliant');
assert.equal(compliance.percentage, 100);
assert.equal(compliance.currentActive, 1);

console.log('DSL Awards engine tests passed');
