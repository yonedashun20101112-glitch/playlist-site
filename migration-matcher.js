(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DSL_MIGRATION_MATCHER = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const variantCharacters = { '髙':'高', '﨑':'崎', '神':'神', '濵':'浜', '瀨':'瀬', '德':'徳', '邊':'辺', '邉':'辺' };
  const versionRules = {
    live: /\b(?:live|concert)\b|ライブ|公演/i,
    remaster: /remaster|リマスタ/i,
    acoustic: /acoustic|アコースティック|弾き語り/i,
    instrumental: /instrumental|inst\.?\b|off\s*vocal|インスト|カラオケ/i,
    tv: /tv\s*(?:size|version|ver\.?)|テレビサイズ|short\s*(?:version|ver\.?)|ショート版/i,
    remix: /remix|mix\b|リミックス/i,
    cover: /cover|カバー/i,
    demo: /demo|デモ/i
  };

  function normalize(value) {
    return String(value || '').normalize('NFKC').toLowerCase()
      .replace(/[髙﨑神濵瀨德邊邉]/g, character => variantCharacters[character] || character)
      .replace(/[‐‑‒–—―−ー]/g, '-')
      .replace(/[’‘`´]/g, "'")
      .replace(/＆/g, '&')
      .replace(/[^\p{L}\p{N}]+/gu, '');
  }

  function baseTitle(value) {
    return normalize(String(value || '')
      .replace(/[\(（\[［【「『].*?[\)）\]］】」』]/g, ' ')
      .replace(/\s[-:：~～]\s.*$/, ' '));
  }

  function artistParts(value) {
    const stripped = String(value || '').replace(/\s+(?:feat\.?|featuring|with)\s+.*$/i, '');
    return stripped.split(/\s*(?:,|、|&|＆|\/|×|\bx\b)\s*/i).map(normalize).filter(Boolean);
  }

  function versions(value) {
    const text = String(value || '');
    return Object.keys(versionRules).filter(key => versionRules[key].test(text));
  }

  function titleMatch(target, candidate) {
    const fullTarget = normalize(target);
    const fullCandidate = normalize(candidate);
    if (fullTarget && fullTarget === fullCandidate) return { exact: true, base: true };
    const targetBase = baseTitle(target);
    const candidateBase = baseTitle(candidate);
    return { exact: false, base: !!targetBase && targetBase.length >= 2 && targetBase === candidateBase };
  }

  function artistMatch(target, candidate) {
    const targetParts = artistParts(target);
    const candidateParts = artistParts(candidate);
    return targetParts.length > 0 && targetParts.every(part => candidateParts.includes(part));
  }

  function versionConflict(target, candidate) {
    const expected = versions(target);
    const actual = versions(candidate);
    return expected.some(marker => !actual.includes(marker)) || actual.some(marker => !expected.includes(marker));
  }

  function normalizeCandidate(candidate) {
    return {
      id: candidate.id || candidate.spotifyTrackId || '',
      name: candidate.name || candidate.title || '',
      artist: candidate.artist || (candidate.artists || []).map(item => item.name || item).join(', '),
      url: candidate.url || candidate.spotifyUrl || '',
      isrc: String(candidate.isrc || '').toUpperCase(),
      album: candidate.album && candidate.album.name || candidate.album || '',
      durationMs: Number(candidate.durationMs || candidate.duration_ms) || 0,
      popularity: Number(candidate.popularity) || 0
    };
  }

  function score(candidate, target) {
    const item = normalizeCandidate(candidate);
    const title = titleMatch(target.title, item.name);
    const artist = artistMatch(target.artist, item.artist);
    const conflict = versionConflict((target.title || '') + ' ' + (target.album || ''), item.name + ' ' + item.album);
    const isrcExact = !!target.isrc && String(target.isrc).toUpperCase() === item.isrc;
    const albumExact = !!target.album && normalize(target.album) === normalize(item.album);
    const durationDifference = target.durationMs && item.durationMs ? Math.abs(Number(target.durationMs) - item.durationMs) : null;
    let points = (title.exact ? 55 : title.base ? 46 : 0) + (artist ? 35 : 0);
    if (isrcExact) points += 50;
    if (albumExact) points += 8;
    if (durationDifference !== null && durationDifference <= 2500) points += 8;
    else if (durationDifference !== null && durationDifference <= 6000) points += 4;
    if (conflict) points -= 70;
    return { ...item, score: Math.max(0, points), titleExact: title.exact, titleBase: title.base, artistExact: artist, versionConflict: conflict, isrcExact, albumExact, durationDifference };
  }

  function groupCandidates(candidates, target) {
    const groups = new Map();
    (candidates || []).map(item => score(item, target)).forEach(item => {
      const key = item.isrc ? 'isrc:' + item.isrc : 'id:' + item.id;
      if (!key.slice(key.indexOf(':') + 1)) return;
      const current = groups.get(key) || { key, tracks: [] };
      current.tracks.push(item);
      groups.set(key, current);
    });
    return [...groups.values()].map(group => {
      group.tracks.sort((a, b) => b.score - a.score || b.popularity - a.popularity);
      return { ...group.tracks[0], duplicateCount: group.tracks.length, alternateIds: group.tracks.map(item => item.id) };
    }).sort((a, b) => b.score - a.score || b.popularity - a.popularity);
  }

  function classify(target, candidates) {
    const grouped = groupCandidates(candidates, target);
    if (!grouped.length) return { status: 'notFound', selected: null, candidates: [], reason: '候補なし（検索条件を変えて再検索）' };
    const isrc = grouped.find(item => item.isrcExact && !item.versionConflict);
    if (isrc) return { status: 'confirmed', selected: isrc, candidates: grouped, reason: 'ISRC一致（同一ISRCの候補を集約）' };
    const exact = grouped.filter(item => (item.titleExact || item.titleBase) && item.artistExact && !item.versionConflict);
    if (exact.length === 1) {
      const item = exact[0];
      return { status: 'confirmed', selected: item, candidates: grouped, reason: item.duplicateCount > 1 ? '曲名・アーティスト一致／同一ISRCを' + item.duplicateCount + '件集約' : '曲名・アーティストが一致する単一候補' };
    }
    if (exact.length > 1) return { status: 'review', selected: null, candidates: grouped, reason: '曲名・アーティストは一致するが異なるISRCが複数' };
    const first = grouped[0];
    return { status: 'review', selected: null, candidates: grouped, reason: first.versionConflict ? 'ライブ版・リマスター版など版表記の確認が必要' : '表記または補助情報の確認が必要' };
  }

  return { normalize, baseTitle, artistParts, versions, titleMatch, artistMatch, versionConflict, normalizeCandidate, score, groupCandidates, classify };
});
