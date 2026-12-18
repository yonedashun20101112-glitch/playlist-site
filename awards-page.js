(() => {
  'use strict';
  const engine = window.DSL_AWARDS_ENGINE;
  if (!engine || window.DSL_AWARDS_PAGE_INSTALLED) return;
  window.DSL_AWARDS_PAGE_INSTALLED = true;

  const STORAGE_KEY = 'dslAwardsPublicV1';
  const currentYear = new Date().getFullYear();
  let selectedYear = Math.max(2025, currentYear);
  let publicData = readStored();

  function byId(id) { return document.getElementById(id); }
  function html(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]); }
  function rows() { return typeof tracks !== 'undefined' && Array.isArray(tracks) ? tracks : []; }
  function readStored() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      return value && typeof value === 'object' ? value : { years: {}, topArtistTerms: {} };
    } catch (error) {
      return { years: {}, topArtistTerms: {} };
    }
  }
  function saveStored() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(publicData)); } catch (error) {}
  }

  function installAwardsUI() {
    const nav = document.querySelector('.nav-scroll');
    const main = document.querySelector('main');
    if (nav && !byId('tab-awards')) {
      const button = document.createElement('button');
      button.id = 'tab-awards';
      button.className = 'btn nav-tab px-4 py-2 rounded-lg text-zinc-300 whitespace-nowrap';
      button.dataset.scene = 'awards';
      button.innerHTML = '<i class="fa-solid fa-trophy mr-1.5"></i>表彰';
      nav.insertBefore(button, byId('tab-topartists'));
    }
    if (main && !byId('scene-awards')) {
      const section = document.createElement('section');
      section.id = 'scene-awards';
      section.className = 'scene awards-page';
      main.insertBefore(section, byId('scene-topartists'));
    }
    installHomeAwardTeaser();
    installRankingAwardTeaser();
  }

  function installHomeAwardTeaser() {
    if (byId('homeAwardsTeaser')) return;
    const home = byId('scene-home');
    const chronical = home && home.querySelector('.chronical-card');
    const anchor = chronical || (home && home.firstElementChild);
    if (!home || !anchor) return;
    const teaser = document.createElement('button');
    teaser.id = 'homeAwardsTeaser';
    teaser.type = 'button';
    teaser.className = 'btn home-awards-teaser';
    teaser.dataset.awardsOpen = '1';
    anchor.insertAdjacentElement('afterend', teaser);
  }

  function installRankingAwardTeaser() {
    if (byId('rankingAwardsTeaser')) return;
    const area = byId('rankingArea');
    if (!area) return;
    const teaser = document.createElement('button');
    teaser.id = 'rankingAwardsTeaser';
    teaser.type = 'button';
    teaser.className = 'btn ranking-awards-teaser';
    teaser.dataset.awardsOpen = '1';
    area.parentElement.insertBefore(teaser, area);
  }

  function awardYears() {
    const years = new Set([2025, 2026]);
    Object.keys(publicData.years || {}).forEach(year => years.add(Number(year)));
    if (currentYear >= 2025) years.add(currentYear);
    return [...years].filter(Number.isFinite).sort((left, right) => right - left);
  }

  function recordForYear(year) {
    return publicData.years && publicData.years[String(year)] || null;
  }

  function announcementSnapshot(record) {
    if (!record) return null;
    return record.announcementSnapshot || record.snapshot || null;
  }

  function storedResults(record) {
    const snapshot = announcementSnapshot(record);
    if (!snapshot) return {};
    return { ...(snapshot.objectiveResults || {}), ...(snapshot.subjectiveResults || {}) };
  }

  function artistSongsForAward(year, artist) {
    const songs = new Map();
    rows().forEach(row => {
      if (engine.normalize(row.artist) !== engine.normalize(artist)) return;
      const overlap = engine.overlapForYear(row, year, new Date());
      if (!overlap.days) return;
      const key = engine.songKey(row);
      const song = songs.get(key) || { title: row.title, artist: row.artist, img: row.img || '', days: 0 };
      song.days += overlap.days;
      if (!song.img && row.img) song.img = row.img;
      songs.set(key, song);
    });
    return [...songs.values()].sort((left, right) => right.days - left.days).slice(0, 3);
  }

  function decidedTopArtistResult(calculated) {
    const term = engine.topTermForYear(publicData, Number(calculated.year) + 1);
    if (!term.artists.length || Number(term.sourceAwardYear) !== Number(calculated.year)) return null;
    const reasons = term.artists.map(artist => {
      const custom = term.reasons && (term.reasons[artist] || term.reasons[engine.normalize(artist)]);
      return engine.topArtistSelectionReason(rows(), calculated.year, artist, custom);
    });
    const relatedSongs = term.artists.flatMap(artist => artistSongsForAward(calculated.year, artist)).slice(0, 3);
    return {
      id: 'top_artist',
      label: 'TOPアーティスト賞',
      recipient: term.artists.join(' / '),
      recipientType: 'artist',
      metric: term.year + '年度任期決定',
      reason: reasons.join('\n\n'),
      relatedSongs,
      objective: false
    };
  }

  function resultFor(definition, calculated, record) {
    const saved = storedResults(record)[definition.id];
    if (saved && saved.recipient) return { ...saved, id: definition.id, label: definition.label, objective: definition.type === 'objective' };
    if (definition.id === 'top_artist') {
      const decided = decidedTopArtistResult(calculated);
      if (decided) return decided;
    }
    if (definition.type === 'objective') return calculated.objectiveResults[definition.id];
    return {
      id: definition.id,
      label: definition.label,
      recipient: '未選出',
      recipientType: 'none',
      metric: '管理者確定待ち',
      reason: '管理画面で受賞者と選出理由が確定されるまで公開されません。',
      relatedSongs: [],
      objective: false
    };
  }

  function statusMeta(year, record) {
    if (record && record.status === 'corrected') return { label: '訂正版', className: 'corrected', note: '公開後の訂正を反映しています。' };
    if (record && record.status === 'published') return { label: '発表済み', className: 'published', note: '発表時点の集計値で固定されています。' };
    const nextTerm = engine.topTermForYear(publicData, Number(year) + 1);
    if (nextTerm.artists.length && Number(nextTerm.sourceAwardYear) === Number(year)) return { label: 'TOPアーティスト決定', className: 'published', note: nextTerm.year + '年度TOPアーティストを発表済みです。その他の表彰は確定まで暫定表示です。' };
    if (Number(year) < currentYear) return { label: '遡及集計', className: 'retroactive', note: 'DataBankの保存履歴から客観賞を遡って集計しています。主観賞は未選出です。' };
    return { label: '集計中', className: 'draft', note: '12月下旬の発表まで暫定値です。受賞結果としてはまだ確定していません。' };
  }

  function coverMarkup(song, className) {
    const image = song && song.img && song.img !== '0' ? '<img src="' + html(song.img) + '" alt="" loading="lazy">' : '<span><i class="fa-solid fa-music"></i></span>';
    return '<div class="' + className + '">' + image + '</div>';
  }

  function relatedMarkup(result) {
    const songs = Array.isArray(result.relatedSongs) ? result.relatedSongs.filter(Boolean).slice(0, 3) : [];
    if (!songs.length) return '';
    return '<div class="award-related">' + songs.map(song =>
      '<button class="btn award-related-song" data-song-title="' + html(song.title) + '" data-song-artist="' + html(song.artist) + '">' +
      coverMarkup(song, 'award-related-cover') + '<span><b>' + html(song.title) + '</b><small>' + html(song.artist) + (song.days ? ' / ' + song.days + '日間' : '') + '</small></span></button>'
    ).join('') + '</div>';
  }

  function topAwardMarkup(result, year, status) {
    const selected = result && result.recipient && !/^(?:未選出|該当なし)$/.test(result.recipient);
    const song = result && result.relatedSongs && result.relatedSongs[0];
    return '<section class="awards-crown ' + (selected ? 'is-selected' : 'is-pending') + '">' +
      '<div class="awards-crown-copy"><span class="awards-edition">DSL AWARDS ' + year + '</span><div class="awards-crown-icon"><i class="fa-solid fa-crown"></i></div>' +
      '<p>最高賞</p><h3>TOPアーティスト賞</h3><strong>' + html(result.recipient) + '</strong><span class="awards-metric">' + html(result.metric || status.label) + '</span>' +
      '<p class="awards-reason">' + html(result.reason) + '</p></div>' +
      coverMarkup(song, 'awards-crown-cover') + '</section>';
  }

  function awardTile(definition, result) {
    const song = result.relatedSongs && result.relatedSongs[0];
    const selectable = song && song.title && song.artist;
    return '<article class="award-tile ' + (definition.type === 'objective' ? 'objective' : 'subjective') + '">' +
      '<div class="award-tile-head"><span class="award-icon"><i class="fa-solid ' + definition.icon + '"></i></span><div><small>' + (definition.type === 'objective' ? 'DataBank自動集計' : '管理者選定') + '</small><h4>' + html(definition.label) + '</h4></div></div>' +
      '<div class="award-winner">' + (song ? coverMarkup(song, 'award-winner-cover') : '') + '<div><b>' + html(result.recipient) + '</b>' + (result.artist ? '<span>' + html(result.artist) + '</span>' : '') + '<strong>' + html(result.metric || '--') + '</strong></div></div>' +
      '<p class="award-tile-reason">' + html(result.reason) + '</p>' + relatedMarkup(result) +
      '<details class="award-criteria"><summary>選出基準</summary><p>' + html(definition.criteria) + '</p></details>' +
      (selectable ? '<button class="btn award-open-song" data-song-title="' + html(song.title) + '" data-song-artist="' + html(song.artist) + '">曲の詳細 <i class="fa-solid fa-arrow-right"></i></button>' : '') + '</article>';
  }

  function topArtistTermsMarkup() {
    const terms = engine.mergeTopArtistTerms(publicData.topArtistTerms || {});
    const years = Object.keys(terms).map(Number).filter(year => year <= Math.max(currentYear + 1, 2027)).sort((left, right) => right - left);
    return '<section class="awards-terms"><header><div><small>ANNUAL TOP ARTIST</small><h3>年間TOPアーティスト制度</h3></div><p>受賞翌年の1月1日から12月31日まで任期を務めます。</p></header><div class="awards-term-strip">' + years.map(year => {
      const term = terms[String(year)];
      const artists = term.artists || [];
      const compliance = engine.termCompliance(rows(), year, publicData, new Date());
      const badge = !artists.length ? '選出予定' : term.ruleApplies ? (compliance.status === 'compliant' ? '規定遵守中' : '要確認') : '継続規定対象外';
      return '<article class="award-term"><div class="award-term-year"><b>' + year + '</b><span>年度</span></div><div class="award-term-copy"><span class="award-term-badge ' + html(compliance.status) + '">' + badge + '</span><h4>' + (artists.length ? artists.map(html).join(' / ') : '未選出') + '</h4><p>' + html(term.note || '') + '</p>' + artists.map(artist => {
        const custom = term.reasons && (term.reasons[artist] || term.reasons[engine.normalize(artist)]);
        const reason = engine.topArtistSelectionReason(rows(), year, artist, custom);
        return '<details><summary>' + html(artist) + 'の選出理由</summary><p>' + html(reason) + '</p></details>';
      }).join('') + '</div></article>';
    }).join('') + '</div></section>';
  }

  function renderAwards() {
    const area = byId('scene-awards');
    if (!area) return;
    const years = awardYears();
    if (!years.includes(selectedYear)) selectedYear = years[0];
    const record = recordForYear(selectedYear);
    const calculated = engine.calculateAwards(rows(), selectedYear);
    const status = statusMeta(selectedYear, record);
    const results = {};
    engine.AWARD_DEFINITIONS.forEach(definition => { results[definition.id] = resultFor(definition, calculated, record); });
    const final = record && record.finalSnapshot;
    const tabs = years.map(year => '<button class="btn awards-year-tab ' + (year === selectedYear ? 'active' : '') + '" data-awards-year="' + year + '">' + year + '</button>').join('');
    const cards = engine.AWARD_DEFINITIONS.filter(definition => definition.id !== 'top_artist').map(definition => awardTile(definition, results[definition.id])).join('');
    area.innerHTML = '<header class="awards-header"><div><span>DAILY SOUND LOG</span><h2>DSL AWARDS</h2><p>一年の記録を、数字と選択の両方からたたえる年間表彰です。</p></div><div class="awards-year-tabs">' + tabs + '</div></header>' +
      '<div class="awards-status-row"><span class="awards-status ' + status.className + '"><i class="fa-solid fa-circle"></i>' + status.label + '</span><p>' + status.note + '</p>' + (final ? '<span class="awards-final"><i class="fa-solid fa-lock"></i>12月31日確定値あり</span>' : '') + '</div>' +
      topAwardMarkup(results.top_artist, selectedYear, status) +
      '<div class="awards-grid">' + cards + '</div>' + topArtistTermsMarkup();
  }

  function renderTeasers() {
    const year = Math.max(2025, currentYear);
    const calculated = engine.calculateAwards(rows(), year);
    const longest = calculated.objectiveResults.longest_song;
    const nextTerm = engine.topTermForYear(publicData, year + 1);
    const topArtistDecided = nextTerm.artists.length && Number(nextTerm.sourceAwardYear) === year;
    const home = byId('homeAwardsTeaser');
    if (home) home.innerHTML = '<span class="home-awards-mark"><i class="fa-solid fa-trophy"></i></span><span class="home-awards-copy"><small>DSL AWARDS ' + year + '</small><b>' + (topArtistDecided ? nextTerm.year + '年度TOPアーティスト決定' : recordForYear(year) ? '年間表彰を公開中' : '年間表彰を集計中') + '</b><span>' + html(topArtistDecided ? nextTerm.artists.join(' / ') + 'の選出理由を公開しました' : longest && longest.recipient !== '該当なし' ? '現在の最長登録候補「' + longest.recipient + '」' : '一年の記録から受賞候補を選出します') + '</span></span><i class="fa-solid fa-arrow-right"></i>';
    const ranking = byId('rankingAwardsTeaser');
    if (ranking) ranking.innerHTML = '<span><i class="fa-solid fa-crown"></i></span><div><small>ランキングの先にある年間表彰</small><b>DSL AWARDSを見る</b><p>客観集計と管理者選定を分け、選出基準まで公開しています。</p></div><i class="fa-solid fa-arrow-right"></i>';
  }

  function applyTopArtistTerms() {
    const terms = engine.mergeTopArtistTerms(publicData.topArtistTerms || {});
    try {
      if (typeof TOP_ARTISTS !== 'undefined') {
        Object.keys(terms).forEach(year => {
          if (terms[year].artists && terms[year].artists.length) TOP_ARTISTS[year] = terms[year].artists.slice();
        });
      }
    } catch (error) {}
  }

  async function fetchAwards() {
    try {
      const endpoint = typeof GAS_URL !== 'undefined' ? GAS_URL : '';
      if (!endpoint) return;
      const response = await fetch(endpoint + '?action=getAwards', { cache: 'no-store' });
      const result = await response.json();
      if (result.status !== 'success') return;
      publicData = {
        years: result.years && typeof result.years === 'object' ? result.years : {},
        topArtistTerms: result.topArtistTerms && typeof result.topArtistTerms === 'object' ? result.topArtistTerms : {}
      };
      window.DSL_AWARDS_STATE = publicData;
      saveStored();
      applyTopArtistTerms();
      renderAwards();
      renderTeasers();
      if (typeof isSceneActive === 'function' && isSceneActive('topartists') && typeof renderTopArtists === 'function') renderTopArtists();
    } catch (error) {
      window.DSL_AWARDS_STATE = publicData;
    }
  }

  window.DSL_AWARDS_STATE = publicData;
  installAwardsUI();
  applyTopArtistTerms();

  try {
    if (typeof topArtistLead === 'function') {
      topArtistLead = function (stat) {
        const term = engine.topTermForYear(publicData, stat.year);
        const custom = term.reasons && (term.reasons[stat.artist] || term.reasons[engine.normalize(stat.artist)]);
        return html(engine.topArtistSelectionReason(rows(), Number(stat.year), stat.artist, custom));
      };
    }
  } catch (error) {}

  if (typeof switchScene === 'function') {
    const previousSwitchScene = switchScene;
    switchScene = function (scene) {
      const tab = byId('tab-awards');
      if (tab) tab.className = 'btn nav-tab px-4 py-2 rounded-lg text-zinc-300 whitespace-nowrap';
      previousSwitchScene(scene);
      if (scene === 'awards') requestAnimationFrame(renderAwards);
    };
  }

  if (typeof renderAll === 'function') {
    const previousRenderAll = renderAll;
    renderAll = function () {
      previousRenderAll();
      renderTeasers();
      if (typeof isSceneActive === 'function' && isSceneActive('awards')) renderAwards();
    };
  }

  document.addEventListener('click', event => {
    const yearButton = event.target.closest('[data-awards-year]');
    if (yearButton) {
      selectedYear = Number(yearButton.dataset.awardsYear);
      renderAwards();
      return;
    }
    const open = event.target.closest('[data-awards-open]');
    if (open && typeof switchScene === 'function') switchScene('awards');
  });

  renderAwards();
  renderTeasers();
  fetchAwards();
})();
