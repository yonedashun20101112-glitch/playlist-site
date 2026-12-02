(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.DSL_SONG_IDENTITY = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function clean(value) {
    return String(value || '').normalize('NFKC').trim();
  }

  function namePart(value) {
    return clean(value).toLowerCase().replace(/[\s\u3000]/g, '');
  }

  function displayPart(value) {
    return clean(value).toLowerCase().replace(/[\s\u3000「」『』【】()（）\[\]［］・･:：\-‐‑‒–—―_]/g, '');
  }

  function spotifyTrackId(value) {
    const text = clean(value);
    const uri = text.match(/^spotify:track:([A-Za-z0-9]+)$/i);
    if (uri) return uri[1];
    try {
      const match = new URL(text).pathname.match(/\/track\/([A-Za-z0-9]+)/i);
      return match ? match[1] : '';
    } catch (error) {
      return '';
    }
  }

  function trackKey(rowOrTitle, artist) {
    if (rowOrTitle && typeof rowOrTitle === 'object') {
      const row = rowOrTitle;
      const id = clean(row.spotifyTrackId) || spotifyTrackId(row.spotifyUrl || row.link);
      if (id) return 'spotify:' + id.toLowerCase();
      return 'name:' + namePart(row.title) + '|||' + namePart(row.artist);
    }
    return 'name:' + namePart(rowOrTitle) + '|||' + namePart(artist);
  }

  function sameDisplayText(left, right) {
    const a = displayPart(left);
    const b = displayPart(right);
    return !!a && a === b;
  }

  function pageBaseTitle(value) {
    return clean(value)
      .replace(/\s*[（(][^）)]*(?:曲|楽曲|歌|シングル)[^）)]*[）)]\s*$/i, '')
      .replace(/\s*[-–—]\s*Wikipedia\s*$/i, '')
      .trim();
  }

  function mediaTitleMatches(songTitle, pageTitle) {
    return sameDisplayText(songTitle, pageBaseTitle(pageTitle));
  }

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function textMentionsTitle(text, title) {
    const source = clean(text);
    const target = clean(title);
    if (!source || !target) return false;
    if (sameDisplayText(source, target)) return true;
    const boundary = '\\s「」『』【】［］()（）、。！？・:：/／';
    return new RegExp('(?:^|[' + boundary + '])' + escapeRegExp(target) + '(?=$|[' + boundary + '])', 'iu').test(source);
  }

  return {
    clean,
    namePart,
    displayPart,
    spotifyTrackId,
    trackKey,
    sameDisplayText,
    pageBaseTitle,
    mediaTitleMatches,
    textMentionsTitle
  };
});
