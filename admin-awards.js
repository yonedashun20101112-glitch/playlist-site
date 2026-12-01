(() => {
  'use strict';
  const engine = window.DSL_AWARDS_ENGINE;
  const bridge = window.DSL_ADMIN_BRIDGE;
  if (!engine || !bridge) return;

  const SUBJECTIVE_IDS = ['top_artist', 'song_of_year', 'distinguished', 'discovery'];
  const state = {
    tracks: bridge.getTracks(),
    year: 2026,
    data: { years: {}, topArtistTerms: {} },
    loaded: false,
    loading: false,
    dirty: false
  };

  const $ = id => document.getElementById(id);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

  function definition(id) { return engine.AWARD_DEFINITIONS.find(item => item.id === id); }
  function record() { return state.data.years && state.data.years[String(state.year)] || null; }
  function draftPayload(item) { return item && item.payload || {}; }
  function announcement(item) { return item && item.announcementSnapshot || null; }

  function defaultAnnouncement(year) {
    return String(year) + '-12-27T20:00';
  }

  function toLocalDateTime(value, fallback) {
    if (!value) return fallback;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return fallback;
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }

  function resultSource(item) {
    const snapshot = announcement(item);
    if (snapshot) return snapshot.subjectiveResults || {};
    return draftPayload(item).subjectiveResults || {};
  }

  function currentCalculation() {
    return engine.calculateAwards(state.tracks, state.year);
  }

  function updateGlobalState() {
    window.DSL_AWARDS_STATE = state.data;
    if (typeof bridge.renderPlaylists === 'function') bridge.renderPlaylists();
  }

  async function loadAwards() {
    if (state.loading || state.loaded || !localStorage.getItem('dslAdminDeviceSessionV1')) return;
    state.loading = true;
    try {
      const result = await bridge.api('getAwardsAdmin');
      state.data = {
        years: result.years && typeof result.years === 'object' ? result.years : {},
        topArtistTerms: result.topArtistTerms && typeof result.topArtistTerms === 'object' ? result.topArtistTerms : {}
      };
      state.loaded = true;
      state.dirty = false;
      updateGlobalState();
      renderAll();
    } catch (error) {
      const status = $('awardsAdminStatus');
      if (status) {
        status.className = 'diagnostic-message error';
        status.textContent = '表彰データAPIを利用できません。Apps Scriptを更新・再デプロイしてください。詳細: ' + error.message;
      }
      bridge.logError(error, 'DSL AWARDS読込');
    } finally {
      state.loading = false;
    }
  }

  function renderObjective(calculated, item) {
    const frozen = announcement(item) && announcement(item).objectiveResults || {};
    $('awardsCalculatedAt').textContent = frozen && Object.keys(frozen).length ? '発表値を固定済み' : '暫定集計';
    $('awardsObjectiveList').innerHTML = engine.AWARD_DEFINITIONS.filter(award => award.type === 'objective').map(award => {
      const live = calculated.objectiveResults[award.id];
      const result = frozen[award.id] || live;
      const changed = frozen[award.id] && live && (frozen[award.id].recipient !== live.recipient || frozen[award.id].metric !== live.metric);
      return '<article class="admin-award-row"><span class="admin-award-icon"><i class="fa-solid ' + award.icon + '"></i></span><div><small>' + esc(award.label) + '</small><b>' + esc(result.recipient) + '</b><p>' + esc(result.reason) + '</p>' + (changed ? '<em>現在値: ' + esc(live.recipient + ' / ' + live.metric) + '</em>' : '') + '</div><strong>' + esc(result.metric) + '</strong></article>';
    }).join('');
  }

  function candidateGroup(title, rows, formatter, target) {
    return '<section class="admin-candidate-group"><h3>' + esc(title) + '</h3>' + (rows.length ? rows.slice(0, 6).map((row, index) => '<button type="button" class="admin-candidate" data-candidate-target="' + target + '" data-candidate-recipient="' + esc(row.recipient || row.title || row.artist) + '" data-candidate-artist="' + esc(row.artist || '') + '"><span>' + (index + 1) + '</span><b>' + esc(row.recipient || row.title || row.artist) + '</b><small>' + esc(formatter(row)) + '</small></button>').join('') : '<p>候補なし</p>') + '</section>';
  }

  function renderCandidates(calculated) {
    $('awardsCandidateList').innerHTML =
      candidateGroup('TOPアーティスト審査資料', calculated.candidates.topArtist, row => row.days + '日 / ' + row.songs + '曲 / ' + row.activeMonths + 'か月', 'top_artist') +
      candidateGroup('年間最優秀楽曲候補', calculated.candidates.songOfYear, row => row.artist + ' / ' + row.days + '日', 'song_of_year') +
      candidateGroup('発掘賞候補', calculated.candidates.discovery, row => row.artist + ' / ' + row.days + '日', 'discovery');
  }

  function subjectiveEditor(award, value, calculated) {
    const topHints = award.id === 'top_artist'
      ? calculated.candidates.topArtist.slice(0, 3).map(item => item.artist).join(' / ')
      : award.id === 'song_of_year'
        ? calculated.candidates.songOfYear.slice(0, 3).map(item => item.title).join(' / ')
        : award.id === 'discovery'
          ? calculated.candidates.discovery.slice(0, 3).map(item => item.title).join(' / ')
          : '楽曲・アーティスト・出来事を自由に入力';
    const related = value.relatedSongs && value.relatedSongs[0] || {};
    return '<article class="subjective-editor" data-subjective="' + award.id + '"><header><span><i class="fa-solid ' + award.icon + '"></i></span><div><small>管理者選定</small><h3>' + esc(award.label) + '</h3></div></header>' +
      '<p class="subjective-criteria">' + esc(award.criteria) + '</p>' +
      '<label class="field"><span>受賞者・受賞対象</span><input data-award-field="recipient" value="' + esc(value.recipient || '') + '" placeholder="' + esc(topHints) + '"></label>' +
      '<div class="awards-publish-grid"><label class="field"><span>関連曲</span><input data-award-field="songTitle" value="' + esc(related.title || '') + '" placeholder="曲名"></label><label class="field"><span>関連アーティスト</span><input data-award-field="songArtist" value="' + esc(related.artist || value.artist || '') + '" placeholder="アーティスト"></label></div>' +
      '<label class="field"><span>選出理由</span><textarea data-award-field="reason" placeholder="事実と管理者判断を分けて記載">' + esc(value.reason || '') + '</textarea></label></article>';
  }

  function renderEditors(calculated, item) {
    const saved = resultSource(item);
    $('awardsSubjectiveEditors').innerHTML = SUBJECTIVE_IDS.map(id => subjectiveEditor(definition(id), saved[id] || {}, calculated)).join('');
    const payload = draftPayload(item);
    $('awardsAnnouncementAt').value = toLocalDateTime(item && item.announcementAt || payload.announcementAt, defaultAnnouncement(state.year));
    $('awardsPublicNote').value = item && item.publicNote || payload.publicNote || '';
  }

  function renderStatus(item) {
    const status = $('awardsAdminStatus');
    const revision = $('awardsRevision');
    if (!item) {
      status.className = 'diagnostic-message neutral';
      status.textContent = state.year + '年度は未保存です。客観賞は現在のDataBankから暫定集計されています。';
      revision.textContent = '未保存';
    } else {
      const labels = { draft: '下書き', published: '発表済み', corrected: '訂正版' };
      status.className = 'diagnostic-message ' + (item.status === 'draft' ? 'neutral' : 'success');
      status.textContent = labels[item.status] + ' / 更新 ' + new Date(item.updatedAt || item.publishedAt).toLocaleString('ja-JP') + (item.finalSnapshot ? ' / 12月31日確定値保存済み' : '');
      revision.textContent = 'Revision ' + Number(item.revision || 0);
    }
    $('awardsCorrect').disabled = !item || !/^(?:published|corrected)$/.test(item.status);
    const cutoff = new Date(state.year, 11, 31, 23, 59, 59);
    $('awardsFinalize').disabled = !item || !/^(?:published|corrected)$/.test(item.status) || new Date() < cutoff;
    $('awardsFinalize').title = new Date() < cutoff ? '12月31日の終了後に保存できます' : '';
  }

  function renderTermEditor() {
    const year = Number($('awardsTermYear').value || state.year + 1);
    const terms = engine.mergeTopArtistTerms(state.data.topArtistTerms || {});
    const term = terms[String(year)] || { year, artists: [], reasons: {}, note: '', ruleApplies: year >= engine.RULE_START_YEAR };
    $('awardsTermArtists').value = (term.artists || []).join('\n');
    $('awardsTermNote').value = term.note || '';
    $('awardsTermReasons').innerHTML = (term.artists || []).map(artist => {
      const custom = term.reasons && (term.reasons[artist] || term.reasons[engine.normalize(artist)]);
      const generated = engine.topArtistSelectionReason(state.tracks, year, artist, custom);
      return '<label class="field"><span>' + esc(artist) + 'の選出理由</span><textarea data-term-reason="' + esc(artist) + '">' + esc(generated) + '</textarea></label>';
    }).join('') || '<div class="diagnostic-message neutral">受賞アーティストを入力して「表示」を押すと、DataBankを根拠に選出理由を生成します。</div>';
    const compliance = engine.termCompliance(state.tracks, year, { topArtistTerms: terms }, new Date());
    $('awardsCompliance').className = 'diagnostic-message ' + (compliance.status === 'compliant' ? 'success' : 'neutral');
    $('awardsCompliance').textContent = !term.artists.length ? '受賞者未選出です。' : !term.ruleApplies ? '年間継続規定の適用外です。' : '規定判定: ' + compliance.coveredDays + '/' + compliance.totalDays + '日（' + compliance.percentage + '%）・現在の登録曲 ' + compliance.currentActive + '曲';
  }

  function renderAll() {
    if (!$('awardsObjectiveList')) return;
    const calculated = currentCalculation();
    const item = record();
    renderStatus(item);
    renderObjective(calculated, item);
    renderCandidates(calculated);
    renderEditors(calculated, item);
    renderTermEditor();
  }

  function readSubjectiveResults() {
    const results = {};
    document.querySelectorAll('[data-subjective]').forEach(editor => {
      const id = editor.dataset.subjective;
      const field = name => editor.querySelector('[data-award-field="' + name + '"]').value.trim();
      const recipient = field('recipient');
      const title = field('songTitle');
      const artist = field('songArtist');
      results[id] = {
        id,
        label: definition(id).label,
        recipient: recipient || '未選出',
        recipientType: id === 'top_artist' ? 'artist' : title ? 'song' : 'free',
        artist,
        metric: recipient ? '管理者選定' : '管理者確定待ち',
        reason: field('reason') || (recipient ? '選出理由は管理者確認中です。' : '管理者による確定まで未選出です。'),
        relatedSongs: title ? [{ title, artist, img: '', days: 0 }] : [],
        objective: false
      };
    });
    return results;
  }

  function payload() {
    const calculated = currentCalculation();
    return {
      year: state.year,
      announcementAt: $('awardsAnnouncementAt').value ? new Date($('awardsAnnouncementAt').value).toISOString() : '',
      publicNote: $('awardsPublicNote').value.trim(),
      objectiveResults: calculated.objectiveResults,
      subjectiveResults: readSubjectiveResults(),
      calculatedAt: calculated.calculatedAt,
      stats: calculated.stats,
      criteriaVersion: 1
    };
  }

  async function save(action, confirmation) {
    if (confirmation && !confirm(confirmation)) return;
    const button = action === 'saveAwardsDraft' ? $('awardsSaveDraft') : action === 'publishAwards' ? $('awardsPublish') : $('awardsCorrect');
    button.disabled = true;
    try {
      const result = await bridge.api(action, { year: state.year, payload: payload() });
      if (result.record) state.data.years[String(state.year)] = result.record;
      if (result.topArtistTerm) state.data.topArtistTerms[String(result.topArtistTerm.year)] = result.topArtistTerm;
      state.dirty = false;
      updateGlobalState();
      renderAll();
      bridge.toast(action === 'saveAwardsDraft' ? '表彰下書きを保存しました。' : action === 'publishAwards' ? 'DSL AWARDSを公開しました。' : '公開内容を訂正しました。');
    } catch (error) {
      bridge.toast(error.message, 'error');
      bridge.logError(error, 'DSL AWARDS保存');
    } finally {
      button.disabled = false;
    }
  }

  async function finalize() {
    if (!confirm('12月31日時点の年間確定値として保存します。発表時点の受賞結果は変更しません。')) return;
    const button = $('awardsFinalize');
    button.disabled = true;
    try {
      const calculated = currentCalculation();
      const result = await bridge.api('finalizeAwards', { year: state.year, finalSnapshot: { objectiveResults: calculated.objectiveResults, calculatedAt: calculated.calculatedAt, stats: calculated.stats } });
      state.data.years[String(state.year)] = result.record;
      renderAll();
      bridge.toast('年間確定値を保存しました。');
    } catch (error) {
      bridge.toast(error.message, 'error');
      bridge.logError(error, 'DSL AWARDS確定');
    } finally {
      button.disabled = false;
    }
  }

  function refreshTermReasonFields() {
    const year = Number($('awardsTermYear').value);
    const artists = $('awardsTermArtists').value.split(/\r?\n|、|,/).map(value => value.trim()).filter(Boolean);
    const current = engine.mergeTopArtistTerms(state.data.topArtistTerms || {})[String(year)] || {};
    state.data.topArtistTerms[String(year)] = { ...current, year, artists };
    renderTermEditor();
  }

  async function saveTerm() {
    const year = Number($('awardsTermYear').value);
    const artists = $('awardsTermArtists').value.split(/\r?\n|、|,/).map(value => value.trim()).filter(Boolean);
    const reasons = {};
    document.querySelectorAll('[data-term-reason]').forEach(textarea => { reasons[textarea.dataset.termReason] = textarea.value.trim(); });
    const term = {
      year,
      artists,
      reasons,
      note: $('awardsTermNote').value.trim(),
      retroactive: year === 2025,
      ruleApplies: year >= engine.RULE_START_YEAR,
      sourceAwardYear: year >= engine.RULE_START_YEAR ? year - 1 : null
    };
    try {
      const result = await bridge.api('saveTopArtistTerm', { term });
      state.data.topArtistTerms[String(year)] = result.term;
      updateGlobalState();
      renderTermEditor();
      bridge.toast(year + '年度のTOPアーティスト情報を保存しました。');
    } catch (error) {
      bridge.toast(error.message, 'error');
      bridge.logError(error, 'TOPアーティスト保存');
    }
  }

  function bind() {
    $('awardsAdminYear').onchange = event => { state.year = Number(event.target.value); state.dirty = false; renderAll(); };
    $('awardsSaveDraft').onclick = () => save('saveAwardsDraft');
    $('awardsPublish').onclick = () => save('publishAwards', 'この内容を発表し、発表時点の集計値を固定しますか？');
    $('awardsCorrect').onclick = () => save('correctAwards', '公開済みの表彰内容を訂正しますか？訂正履歴としてRevisionが増えます。');
    $('awardsFinalize').onclick = finalize;
    $('awardsLoadTerm').onclick = refreshTermReasonFields;
    $('awardsTermYear').onchange = renderTermEditor;
    $('awardsSaveTerm').onclick = saveTerm;
    $('awardsCandidateList').onclick = event => {
      const candidate = event.target.closest('[data-candidate-recipient]');
      if (!candidate) return;
      const target = document.querySelector('[data-subjective="' + candidate.dataset.candidateTarget + '"]');
      if (!target) return;
      target.querySelector('[data-award-field="recipient"]').value = candidate.dataset.candidateRecipient;
      if (candidate.dataset.candidateTarget !== 'top_artist') {
        target.querySelector('[data-award-field="songTitle"]').value = candidate.dataset.candidateRecipient;
        target.querySelector('[data-award-field="songArtist"]').value = candidate.dataset.candidateArtist || '';
      }
      state.dirty = true;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    $('view-awards').addEventListener('input', () => { state.dirty = true; });
  }

  window.addEventListener('dsl-admin-data', event => {
    state.tracks = event.detail && event.detail.tracks || bridge.getTracks();
    if (!state.dirty) renderAll();
    loadAwards();
  });

  bind();
  renderAll();
  loadAwards();
})();
