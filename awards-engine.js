(function (root, factory) {
  const identity = root.DSL_SONG_IDENTITY || (typeof module === 'object' && module.exports ? require('./song-identity.js') : null);
  const api = factory(identity);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.DSL_AWARDS_ENGINE = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (identity) {
  'use strict';

  const RULE_START_YEAR = 2027;
  const AWARD_DEFINITIONS = [
    { id: 'top_artist', label: '次年度TOPアーティスト', shortLabel: '年間方針', type: 'selection', icon: 'fa-crown', criteria: '前年の成績を表彰する制度ではありません。次の一年に意識して聴き、楽曲を深く発見する対象を管理者が選びます。選出年度の1月1日から12月31日まで年間TOPアーティストを務めます。' },
    { id: 'longest_song', label: '最長登録楽曲賞', shortLabel: '楽曲在籍日数', type: 'objective', icon: 'fa-hourglass-half', criteria: '対象年に在籍した日数を同一曲ごとに合算し、最も長い曲を選出します。年をまたぐ登録は対象年内の日数だけを数えます。' },
    { id: 'longest_artist', label: '最長登録アーティスト賞', shortLabel: 'アーティスト在籍日数', type: 'objective', icon: 'fa-user-clock', criteria: '対象年に在籍した全楽曲の日数をアーティストごとに合算し、最も長いアーティストを選出します。' },
    { id: 'most_registered_song', label: '最多登録楽曲賞', shortLabel: '登録回数', type: 'objective', icon: 'fa-repeat', criteria: '対象年に新しく登録された回数を同一曲ごとに集計し、最も多く選び直された曲を選出します。' },
    { id: 'most_registered_artist', label: '最多登録アーティスト賞', shortLabel: '登録回数', type: 'objective', icon: 'fa-layer-group', criteria: '対象年の登録回数をアーティストごとに集計し、最も多くプレイリストへ迎えたアーティストを選出します。同じ曲の再登録も一回として数えます。' },
    { id: 'rookie', label: '新人王', shortLabel: '初登場アーティスト', type: 'objective', icon: 'fa-seedling', criteria: 'DataBank上で対象年に初登場したアーティストのうち、その年の合計在籍日数が最も長いアーティストを選出します。' },
    { id: 'comeback', label: 'カムバック賞', shortLabel: '再登録までの空白', type: 'objective', icon: 'fa-arrow-rotate-left', criteria: '過去に終了した曲が対象年に再登録された事例から、前回終了後の空白期間が最も長い曲を選出します。' },
    { id: 'long_seller', label: 'ロングセラー賞', shortLabel: '1回の連続在籍', type: 'objective', icon: 'fa-road', criteria: '対象年内の1回の登録期間で、途切れずに在籍した日数が最も長い曲を選出します。複数回分は合算しません。' },
    { id: 'song_of_year', label: '年間総合楽曲賞', shortLabel: '総合スコア', type: 'objective', icon: 'fa-star', criteria: '対象年の在籍1日を1点、2回目以降の再登録を1回14点、在籍した月を1か月3点として合算し、年間を広く支えた曲を選出します。' },
    { id: 'discovery', label: '最優秀発掘賞', shortLabel: '初登場楽曲', type: 'objective', icon: 'fa-gem', criteria: 'DataBank全履歴で対象年に初めて登場した曲のうち、その年の合計在籍日数が最も長い曲を選出します。' }
  ];

  const WANIMA_2027_REASON = '2027年度の年間TOPアーティストにはWANIMAを選出します。この選出は、2026年度に最も多く聴いたアーティストを表彰するものではありません。DSLの年間TOPアーティストは、次の一年に意識して聴き、これまで十分に記録できていない楽曲や魅力を掘り下げるための年間方針です。DataBank上の2026年のWANIMAは「シグナル」と「あの日、あの場所」の2曲で、いずれも12日間、合計24日間の在籍にとどまっています。したがって、登録日数や登録曲数の順位を根拠にWANIMAを選んだわけではありません。むしろ記録がまだ限られているからこそ、2027年には聴く機会を意図的に増やし、既に知っている曲への再訪と、まだDataBankに現れていない曲の発見を一年を通して積み重ねる余地が大きいと判断しました。75分プレイリストに常時一曲以上を置く規定は、人気や実績を証明するためではなく、その日の気分だけで終わらせず、季節や生活の変化の中でWANIMAの曲を継続して聴き直すための仕組みです。どの曲が長く残るのか、別の時期に再び選びたくなる曲があるのか、これまで触れていない曲が新しい定番になるのかを、2027年の実際の登録履歴によって確かめていきます。過去の少ない記録から将来の結果を決めつけることはせず、年末には一年間で新たに蓄積されたDataBankをもとに、この選出によって聴き方がどう広がったかを振り返ります。以上のように、WANIMAは2026年度の成績上位者としてではなく、2027年度にこれから聴く対象、今後の音楽体験を広げる中心として選出しました。任期は2027年1月1日から12月31日までとし、75分プレイリストにはWANIMAの楽曲を常時一曲以上在籍させます。';

  const DEFAULT_TOP_ARTIST_TERMS = {
    '2025': {
      year: 2025,
      artists: ['YOASOBI', 'back number'],
      retroactive: true,
      ruleApplies: false,
      sourceAwardYear: null,
      note: '遡及選出。年間継続規定の適用外です。',
      reasons: {}
    },
    '2026': {
      year: 2026,
      artists: ['Mr.Children'],
      retroactive: false,
      ruleApplies: false,
      sourceAwardYear: null,
      note: '2026年度の年間TOPアーティストです。2027年度から年間継続規定を適用します。',
      reasons: {}
    },
    '2027': {
      year: 2027,
      artists: ['WANIMA'],
      retroactive: false,
      ruleApplies: true,
      sourceAwardYear: 2026,
      decidedAt: '2026-12-22T00:00:00+09:00',
      note: '2027年度にこれから聴く年間方針として選出。任期は2027年1月1日から12月31日までです。',
      reasons: { WANIMA: WANIMA_2027_REASON }
    }
  };

  function normalize(value) {
    return String(value || '').normalize('NFKC').trim().toLowerCase().replace(/[\s\u3000]/g, '');
  }

  function songKey(title, artist) {
    if (title && typeof title === 'object') return identity ? identity.trackKey(title) : songKey(title.title, title.artist);
    return normalize(title) + '|||' + normalize(artist);
  }

  function parseDate(value, fallbackYear) {
    if (value instanceof Date && Number.isFinite(value.getTime())) return new Date(value.getFullYear(), value.getMonth(), value.getDate());
    const text = String(value || '').trim().replace(/-/g, '/');
    if (!text || /^(?:active|0|--)$/i.test(text)) return null;
    const parts = text.split('/').map(Number);
    if (parts.length >= 3 && parts.every(Number.isFinite)) return new Date(parts[0], parts[1] - 1, parts[2]);
    if (parts.length === 2 && Number.isFinite(Number(fallbackYear))) return new Date(Number(fallbackYear), parts[0] - 1, parts[1]);
    return null;
  }

  function startDate(row) {
    return parseDate(row && (row.regDate || row.reg || row.rawReg), row && row.year);
  }

  function endDate(row, now) {
    const raw = row && (row.removedDate || row.end || row.rawRem);
    return parseDate(raw, row && row.year) || new Date(now || new Date());
  }

  function dayNumber(date) {
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
  }

  function inclusiveDays(start, end) {
    if (!start || !end || end < start) return 0;
    return Math.max(0, Math.round(dayNumber(end) - dayNumber(start)) + 1);
  }

  function overlapForYear(row, year, now) {
    const start = startDate(row);
    const end = endDate(row, now);
    const yearStart = new Date(Number(year), 0, 1);
    const yearEnd = new Date(Number(year), 11, 31);
    const cutoff = Number(year) === new Date(now || new Date()).getFullYear() && new Date(now || new Date()) < yearEnd
      ? new Date(now || new Date())
      : yearEnd;
    if (!start || !end || start > cutoff || end < yearStart) return { days: 0, start: null, end: null };
    const from = start > yearStart ? start : yearStart;
    const to = end < cutoff ? end : cutoff;
    return { days: inclusiveDays(from, to), start: from, end: to };
  }

  function setMonths(target, start, end) {
    if (!start || !end) return;
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    const last = new Date(end.getFullYear(), end.getMonth(), 1);
    while (cursor <= last) {
      target.add(cursor.getFullYear() + '-' + String(cursor.getMonth() + 1).padStart(2, '0'));
      cursor.setMonth(cursor.getMonth() + 1);
    }
  }

  function imageOf(row) {
    const value = String((row && (row.img || row.image)) || '').trim();
    return value === '0' ? '' : value;
  }

  function relatedSong(row, days) {
    if (!row) return null;
    return { title: row.title || '', artist: row.artist || '', img: imageOf(row), days: Number(days) || 0 };
  }

  function sortMetric(left, right) {
    return right.value - left.value || right.secondary - left.secondary || String(left.recipient).localeCompare(String(right.recipient), 'ja');
  }

  function missingResult(id, message) {
    const definition = AWARD_DEFINITIONS.find(item => item.id === id);
    return {
      id,
      label: definition ? definition.label : id,
      recipient: '該当なし',
      recipientType: 'none',
      metric: '--',
      reason: message || '選出に必要なDataBank記録がありません。',
      relatedSongs: [],
      objective: true
    };
  }

  function calculateAwards(rows, year, options) {
    const tracks = Array.isArray(rows) ? rows.filter(row => row && row.title && row.artist) : [];
    const targetYear = Number(year);
    const now = options && options.now ? new Date(options.now) : new Date();
    const songMap = new Map();
    const artistMap = new Map();
    const firstArtistYear = new Map();
    const historyMap = new Map();

    tracks.forEach(row => {
      const start = startDate(row);
      if (!start) return;
      const key = songKey(row);
      const artistKey = normalize(row.artist);
      const firstYear = firstArtistYear.get(artistKey);
      if (!firstYear || start.getFullYear() < firstYear) firstArtistYear.set(artistKey, start.getFullYear());
      if (!historyMap.has(key)) historyMap.set(key, []);
      historyMap.get(key).push(row);
      const overlap = overlapForYear(row, targetYear, now);
      if (!overlap.days) return;
      const song = songMap.get(key) || {
        title: row.title,
        artist: row.artist,
        spotifyTrackId: row.spotifyTrackId || '',
        spotifyUrl: row.spotifyUrl || '',
        link: row.link || '',
        img: imageOf(row),
        days: 0,
        registrations: 0,
        longestRun: 0,
        months: new Set(),
        rows: [],
        latestAt: 0
      };
      if (start.getTime() >= song.latestAt) {
        song.title = row.title;
        song.artist = row.artist;
        song.latestAt = start.getTime();
        if (imageOf(row)) song.img = imageOf(row);
      }
      song.days += overlap.days;
      song.longestRun = Math.max(song.longestRun, overlap.days);
      song.registrations += start.getFullYear() === targetYear ? 1 : 0;
      if (!song.img) song.img = imageOf(row);
      song.rows.push(row);
      setMonths(song.months, overlap.start, overlap.end);
      songMap.set(key, song);

      const artist = artistMap.get(artistKey) || {
        artist: row.artist,
        days: 0,
        registrations: 0,
        songs: new Map(),
        months: new Set(),
        rows: []
      };
      artist.days += overlap.days;
      artist.registrations += start.getFullYear() === targetYear ? 1 : 0;
      artist.songs.set(key, song);
      artist.rows.push(row);
      setMonths(artist.months, overlap.start, overlap.end);
      artistMap.set(artistKey, artist);
    });

    const songs = [...songMap.values()];
    const artists = [...artistMap.values()];
    const bySongDays = songs.map(song => ({ recipient: song.title, value: song.days, secondary: song.registrations, song })).sort(sortMetric);
    const byArtistDays = artists.map(artist => ({ recipient: artist.artist, value: artist.days, secondary: artist.songs.size, artist })).sort(sortMetric);
    const byRegistrations = songs.filter(song => song.registrations).map(song => ({ recipient: song.title, value: song.registrations, secondary: song.days, song })).sort(sortMetric);
    const byArtistRegistrations = artists.filter(artist => artist.registrations).map(artist => ({ recipient: artist.artist, value: artist.registrations, secondary: artist.days, artist })).sort(sortMetric);
    const byRun = songs.map(song => ({ recipient: song.title, value: song.longestRun, secondary: song.days, song })).sort(sortMetric);
    const byAnnualScore = songs.map(song => ({
      recipient: song.title,
      value: song.days + Math.max(0, song.registrations - 1) * 14 + song.months.size * 3,
      secondary: song.days,
      song
    })).sort(sortMetric);
    const rookieArtists = artists.filter(artist => firstArtistYear.get(normalize(artist.artist)) === targetYear).map(artist => ({ recipient: artist.artist, value: artist.days, secondary: artist.songs.size, artist })).sort(sortMetric);
    const comebacks = [];

    historyMap.forEach(history => {
      const ordered = history.slice().sort((left, right) => (startDate(left) || 0) - (startDate(right) || 0));
      for (let index = 1; index < ordered.length; index++) {
        const currentStart = startDate(ordered[index]);
        const previousEnd = endDate(ordered[index - 1], now);
        if (!currentStart || !previousEnd || currentStart.getFullYear() !== targetYear || previousEnd >= currentStart) continue;
        const gap = Math.max(0, inclusiveDays(previousEnd, currentStart) - 2);
        if (!gap) continue;
        comebacks.push({
          recipient: ordered[index].title,
          value: gap,
          secondary: overlapForYear(ordered[index], targetYear, now).days,
          song: {
            title: ordered[index].title,
            artist: ordered[index].artist,
            img: imageOf(ordered[index]),
            previousEnd,
            returnedAt: currentStart
          }
        });
      }
    });
    comebacks.sort(sortMetric);

    const objectiveResults = {};
    const longestSong = bySongDays[0];
    objectiveResults.longest_song = longestSong ? {
      id: 'longest_song', label: '最長登録楽曲賞', recipient: longestSong.song.title, recipientType: 'song', artist: longestSong.song.artist,
      metric: longestSong.value + '日間', reason: targetYear + '年内の在籍を同一曲で合算し、最長の' + longestSong.value + '日間を記録しました。',
      relatedSongs: [relatedSong(longestSong.song, longestSong.value)], objective: true
    } : missingResult('longest_song');

    const longestArtist = byArtistDays[0];
    objectiveResults.longest_artist = longestArtist ? {
      id: 'longest_artist', label: '最長登録アーティスト賞', recipient: longestArtist.artist.artist, recipientType: 'artist',
      metric: longestArtist.value + '日間', reason: longestArtist.artist.songs.size + '曲の在籍を合算し、' + targetYear + '年内で最長の' + longestArtist.value + 'アーティスト日を記録しました。',
      relatedSongs: [...longestArtist.artist.songs.values()].sort((a, b) => b.days - a.days).slice(0, 3).map(song => relatedSong(song, song.days)), objective: true
    } : missingResult('longest_artist');

    const mostRegistered = byRegistrations[0];
    objectiveResults.most_registered_song = mostRegistered ? {
      id: 'most_registered_song', label: '最多登録楽曲賞', recipient: mostRegistered.song.title, recipientType: 'song', artist: mostRegistered.song.artist,
      metric: mostRegistered.value + '回', reason: targetYear + '年に' + mostRegistered.value + '回登録され、同一年で最も多く選び直されました。',
      relatedSongs: [relatedSong(mostRegistered.song, mostRegistered.song.days)], objective: true
    } : missingResult('most_registered_song', '対象年に登録された曲がありません。');

    const mostRegisteredArtist = byArtistRegistrations[0];
    objectiveResults.most_registered_artist = mostRegisteredArtist ? {
      id: 'most_registered_artist', label: '最多登録アーティスト賞', recipient: mostRegisteredArtist.artist.artist, recipientType: 'artist',
      metric: mostRegisteredArtist.value + '回', reason: targetYear + '年に合計' + mostRegisteredArtist.value + '回登録され、アーティスト別の登録回数で首位となりました。',
      relatedSongs: [...mostRegisteredArtist.artist.songs.values()].sort((a, b) => b.registrations - a.registrations || b.days - a.days).slice(0, 3).map(song => relatedSong(song, song.days)), objective: true
    } : missingResult('most_registered_artist', '対象年に登録されたアーティストがいません。');

    const rookie = rookieArtists[0];
    objectiveResults.rookie = rookie ? {
      id: 'rookie', label: '新人王', recipient: rookie.artist.artist, recipientType: 'artist',
      metric: rookie.value + '日間', reason: 'DataBank上で' + targetYear + '年に初登場し、' + rookie.artist.songs.size + '曲・合計' + rookie.value + '日間で新人アーティスト首位となりました。',
      relatedSongs: [...rookie.artist.songs.values()].sort((a, b) => b.days - a.days).slice(0, 3).map(song => relatedSong(song, song.days)), objective: true
    } : missingResult('rookie', 'この年にDataBankへ初登場したアーティストがいません。');

    const comeback = comebacks[0];
    objectiveResults.comeback = comeback ? {
      id: 'comeback', label: 'カムバック賞', recipient: comeback.song.title, recipientType: 'song', artist: comeback.song.artist,
      metric: comeback.value + '日ぶり', reason: '前回終了から' + comeback.value + '日の空白を経て' + targetYear + '年に再登録され、最長の復帰間隔を記録しました。',
      relatedSongs: [relatedSong(comeback.song, comeback.secondary)], objective: true
    } : missingResult('comeback', '過去の終了後にこの年へ再登録された曲がありません。');

    const longSeller = byRun[0];
    objectiveResults.long_seller = longSeller ? {
      id: 'long_seller', label: 'ロングセラー賞', recipient: longSeller.song.title, recipientType: 'song', artist: longSeller.song.artist,
      metric: longSeller.value + '日間連続', reason: '1回の登録で' + targetYear + '年内に' + longSeller.value + '日間連続在籍し、最長の連続記録となりました。',
      relatedSongs: [relatedSong(longSeller.song, longSeller.value)], objective: true
    } : missingResult('long_seller');

    const priorArtistDays = new Map();
    tracks.forEach(row => {
      const start = startDate(row);
      if (!start || start.getFullYear() >= targetYear) return;
      const key = normalize(row.artist);
      priorArtistDays.set(key, (priorArtistDays.get(key) || 0) + Number(row.days || 0));
    });
    const topArtistCandidates = artists.map(artist => ({
      recipient: artist.artist,
      artist: artist.artist,
      days: artist.days,
      songs: artist.songs.size,
      registrations: artist.registrations,
      activeMonths: artist.months.size,
      priorDays: priorArtistDays.get(normalize(artist.artist)) || 0,
      score: artist.days + artist.songs.size * 12 + artist.months.size * 8 + Math.min(100, Math.round((priorArtistDays.get(normalize(artist.artist)) || 0) / 5)),
      relatedSongs: [...artist.songs.values()].sort((a, b) => b.days - a.days).slice(0, 3).map(song => relatedSong(song, song.days))
    })).sort((a, b) => b.score - a.score || b.days - a.days).slice(0, 10);

    const songCandidates = bySongDays.slice(0, 10).map(item => ({
      recipient: item.song.title,
      title: item.song.title,
      artist: item.song.artist,
      days: item.song.days,
      registrations: item.song.registrations,
      img: item.song.img
    }));
    const discoveryCandidates = songs.filter(song => {
      const history = historyMap.get(songKey(song)) || [];
      return Math.min(...history.map(row => (startDate(row) || now).getFullYear())) === targetYear;
    }).sort((a, b) => b.days - a.days || b.registrations - a.registrations).slice(0, 10).map(song => ({
      recipient: song.title, title: song.title, artist: song.artist, days: song.days, img: song.img
    }));

    const annualSong = byAnnualScore[0];
    objectiveResults.song_of_year = annualSong ? {
      id: 'song_of_year', label: '年間総合楽曲賞', recipient: annualSong.song.title, recipientType: 'song', artist: annualSong.song.artist,
      metric: annualSong.value + 'pt',
      reason: targetYear + '年の在籍' + annualSong.song.days + '日間、登録' + annualSong.song.registrations + '回、登場' + annualSong.song.months.size + 'か月を公開基準で換算し、総合' + annualSong.value + '点で首位となりました。',
      relatedSongs: [relatedSong(annualSong.song, annualSong.song.days)], objective: true
    } : missingResult('song_of_year');

    const discovery = discoveryCandidates[0];
    objectiveResults.discovery = discovery ? {
      id: 'discovery', label: '最優秀発掘賞', recipient: discovery.title, recipientType: 'song', artist: discovery.artist,
      metric: discovery.days + '日間', reason: 'DataBank全履歴で' + targetYear + '年に初登場した曲のうち、同年の在籍が最長の' + discovery.days + '日間となりました。',
      relatedSongs: [relatedSong(discovery, discovery.days)], objective: true
    } : missingResult('discovery', 'この年に初登場した曲がありません。');

    return {
      year: targetYear,
      calculatedAt: now.toISOString(),
      objectiveResults,
      candidates: { topArtist: topArtistCandidates, songOfYear: songCandidates, discovery: discoveryCandidates },
      stats: { tracks: songs.length, artists: artists.length, rows: tracks.filter(row => overlapForYear(row, targetYear, now).days).length }
    };
  }

  function topArtistSelectionReason(rows, year, artistName, customReason) {
    if (String(customReason || '').trim()) return String(customReason).trim();
    const calculated = calculateAwards(rows, year);
    const candidate = calculated.candidates.topArtist.find(item => normalize(item.artist) === normalize(artistName));
    if (!candidate) {
      return year + '年のDataBankでは、' + artistName + 'の登録履歴を確認できませんでした。年間TOPアーティストは過去成績の表彰ではなく、次の一年にこれから聴く対象を定める制度です。数値から理由を捏造せず、今後深掘りしたい意図を選出理由として記録してください。';
    }
    const related = candidate.relatedSongs.map(song => '「' + song.title + '」' + song.days + '日間').join('、');
    const prior = candidate.priorDays
      ? '過年度にも累計' + candidate.priorDays + '日分の登録実績があり、単年だけではない継続性も確認できます。'
      : 'DataBank上で参照できる過年度実績はまだ少ないため、過去の実績については断定していません。';
    return year + '年のDataBankでは' + candidate.songs + '曲が登場し、合計' + candidate.days + '日間、' + candidate.activeMonths + 'か月にわたって在籍しました。' +
      (related ? '記録を支えた主な曲は' + related + 'です。' : '') + prior +
      'これらの数値は過去の接点を確認する参考情報であり、順位や実績を理由に選出するものではありません。年間TOPアーティストは、次の一年に意識して聴き、まだ記録されていない魅力を発見する対象として管理者が決定します。';
  }

  function mergeTopArtistTerms(saved) {
    const merged = {};
    Object.keys(DEFAULT_TOP_ARTIST_TERMS).forEach(year => {
      const base = DEFAULT_TOP_ARTIST_TERMS[year];
      const extra = saved && saved[year] ? saved[year] : {};
      const extraArtists = Array.isArray(extra.artists) ? extra.artists.filter(Boolean) : null;
      const inheritDecision = !!(base.artists.length && extraArtists && !extraArtists.length);
      const decidedAt = Date.parse(base.decidedAt || '');
      const updatedAt = Date.parse(extra.updatedAt || '');
      const sameDecision = !!(extraArtists && extraArtists.length === base.artists.length && extraArtists.every((artist, index) => normalize(artist) === normalize(base.artists[index])));
      const preferBaseDecision = inheritDecision || (base.artists.length && Number.isFinite(decidedAt) && Number.isFinite(updatedAt) && updatedAt < decidedAt);
      const preferBaseReasons = preferBaseDecision || (sameDecision && Number.isFinite(decidedAt) && (!Number.isFinite(updatedAt) || updatedAt < decidedAt));
      merged[year] = {
        ...base,
        ...extra,
        artists: preferBaseDecision ? base.artists.slice() : (extraArtists && extraArtists.length ? extraArtists : base.artists.slice()),
        note: preferBaseDecision ? base.note : (extra.note === undefined ? base.note : extra.note),
        reasons: preferBaseReasons ? { ...(extra.reasons || {}), ...(base.reasons || {}) } : { ...(base.reasons || {}), ...(extra.reasons || {}) }
      };
    });
    Object.keys(saved || {}).forEach(year => {
      if (merged[year]) return;
      const extra = saved[year] || {};
      merged[year] = { year: Number(year), artists: [], reasons: {}, ruleApplies: Number(year) >= RULE_START_YEAR, ...extra };
    });
    return merged;
  }

  function topTermForYear(state, year) {
    const terms = mergeTopArtistTerms(state && state.topArtistTerms);
    return terms[String(year)] || { year: Number(year), artists: [], reasons: {}, ruleApplies: Number(year) >= RULE_START_YEAR };
  }

  function isActive(row) {
    const raw = String(row && (row.removedDate || row.end || row.rawRem) || '').trim();
    return !raw || /^(?:active|0|--)$/i.test(raw);
  }

  function endingTopArtistWarning(rows, targetRow, term) {
    if (!term || !term.ruleApplies || !Array.isArray(term.artists) || !term.artists.length || !targetRow || !isActive(targetRow)) return '';
    const targetArtist = normalize(targetRow.artist);
    if (!term.artists.some(artist => normalize(artist) === targetArtist)) return '';
    const remaining = (rows || []).filter(row => row !== targetRow && isActive(row) && term.artists.some(artist => normalize(artist) === normalize(row.artist)));
    if (remaining.length) return '';
    return term.year + '年度の年間TOPアーティスト規定では「' + term.artists.join(' / ') + '」の曲を常時1曲以上登録する必要があります。この曲を終了すると在籍曲が0曲になります。';
  }

  function ensureTopArtistInPlaylist(selectedRows, activeRows, term, options) {
    const selected = Array.isArray(selectedRows) ? selectedRows.slice() : [];
    if (!term || !term.ruleApplies || !term.artists || !term.artists.length) return selected;
    const isTermArtist = row => term.artists.some(artist => normalize(artist) === normalize(row && row.artist));
    if (selected.some(isTermArtist)) return selected;
    const required = (activeRows || []).find(isTermArtist);
    if (!required) return selected;
    selected.unshift(required);
    const unique = selected.filter((row, index, list) => list.indexOf(row) === index);
    const limitMs = Number(options && options.limitMs) || 0;
    const duration = options && typeof options.duration === 'function' ? options.duration : row => Number(row && row.durationMs) || 0;
    if (limitMs) {
      let total = unique.reduce((sum, row) => sum + duration(row), 0);
      for (let index = unique.length - 1; index >= 0 && total > limitMs; index--) {
        if (unique[index] === required || isTermArtist(unique[index])) continue;
        total -= duration(unique[index]);
        unique.splice(index, 1);
      }
    }
    return unique;
  }

  function termCompliance(rows, year, state, now) {
    const term = topTermForYear(state, year);
    const cutoff = new Date(now || new Date());
    const yearStart = new Date(Number(year), 0, 1);
    const yearEnd = new Date(Number(year), 11, 31);
    const to = cutoff < yearEnd ? cutoff : yearEnd;
    const totalDays = to >= yearStart ? inclusiveDays(yearStart, to) : 0;
    if (!term.ruleApplies || !term.artists.length) return { ...term, status: term.artists.length ? 'exempt' : 'pending', coveredDays: 0, totalDays, percentage: 0, currentActive: 0 };
    const covered = new Set();
    let currentActive = 0;
    (rows || []).forEach(row => {
      if (!term.artists.some(artist => normalize(artist) === normalize(row.artist))) return;
      if (isActive(row)) currentActive++;
      const overlap = overlapForYear(row, year, to);
      if (!overlap.days) return;
      for (let day = dayNumber(overlap.start); day <= dayNumber(overlap.end); day++) covered.add(day);
    });
    const coveredDays = covered.size;
    return { ...term, status: coveredDays >= totalDays && currentActive ? 'compliant' : 'attention', coveredDays, totalDays, percentage: totalDays ? Math.round(coveredDays / totalDays * 100) : 0, currentActive };
  }

  return {
    RULE_START_YEAR,
    AWARD_DEFINITIONS,
    WANIMA_2027_REASON,
    DEFAULT_TOP_ARTIST_TERMS,
    normalize,
    songKey,
    parseDate,
    startDate,
    endDate,
    inclusiveDays,
    overlapForYear,
    calculateAwards,
    topArtistSelectionReason,
    mergeTopArtistTerms,
    topTermForYear,
    isActive,
    endingTopArtistWarning,
    ensureTopArtistInPlaylist,
    termCompliance
  };
});
