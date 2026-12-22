(() => {
  'use strict';
  const engine = window.DSL_AWARDS_ENGINE;
  const bridge = window.DSL_ADMIN_BRIDGE;
  if (!engine || !bridge) return;

  const currentYear = new Date().getFullYear();
  const state = {
    tracks: bridge.getTracks(),
    year: Math.max(2025, currentYear),
    data: { years: {}, topArtistTerms: {} },
    loaded: false,
    loading: false,
    termDirty: false
  };

  const $ = id => document.getElementById(id);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

  function updateGlobalState() {
    window.DSL_AWARDS_STATE = state.data;
    if (typeof bridge.renderPlaylists === 'function') bridge.renderPlaylists();
  }

  function availableAwardYears() {
    const years = new Set([2025, 2026, currentYear]);
    state.tracks.forEach(track => {
      const year = Number(track.year);
      if (Number.isFinite(year) && year >= 2025) years.add(year);
    });
    return [...years].sort((left, right) => right - left);
  }

  function populateAwardYears() {
    const select = $('awardsAdminYear');
    if (!select) return;
    const years = availableAwardYears();
    if (!years.includes(state.year)) state.year = years[0];
    select.innerHTML = years.map(year => '<option value="' + year + '"' + (year === state.year ? ' selected' : '') + '>' + year + '</option>').join('');
  }

  function populateTermYears() {
    const select = $('awardsTermYear');
    if (!select || select.options.length) return;
    const terms = engine.mergeTopArtistTerms(state.data.topArtistTerms || {});
    const years = new Set([2025, 2026, 2027, currentYear + 1]);
    Object.keys(terms).forEach(year => years.add(Number(year)));
    select.innerHTML = [...years].filter(Number.isFinite).sort((left, right) => right - left).map(year => '<option value="' + year + '"' + (year === currentYear + 1 ? ' selected' : '') + '>' + year + '</option>').join('');
  }

  function currentCalculation() {
    return engine.calculateAwards(state.tracks, state.year);
  }

  function renderObjective(calculated) {
    $('awardsCalculatedAt').textContent = '自動集計 ' + new Date(calculated.calculatedAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
    $('awardsObjectiveList').innerHTML = engine.AWARD_DEFINITIONS.filter(award => award.type === 'objective').map(award => {
      const result = calculated.objectiveResults[award.id];
      return '<article class="admin-award-row"><span class="admin-award-icon"><i class="fa-solid ' + award.icon + '"></i></span><div><small>' + esc(award.label) + '</small><b>' + esc(result.recipient) + '</b><p>' + esc(result.reason) + '</p></div><strong>' + esc(result.metric) + '</strong></article>';
    }).join('');
  }

  function renderStatus(calculated, errorMessage) {
    const status = $('awardsAdminStatus');
    status.className = 'diagnostic-message ' + (errorMessage ? 'error' : 'success');
    status.textContent = errorMessage || (state.year + '年度を' + calculated.stats.rows + '行から自動集計しました。手動で受賞者を登録する項目はありません。');
  }

  function termForYear(year) {
    const terms = engine.mergeTopArtistTerms(state.data.topArtistTerms || {});
    return terms[String(year)] || { year, artists: [], reasons: {}, note: '', ruleApplies: year >= engine.RULE_START_YEAR };
  }

  function renderTermEditor(draft) {
    populateTermYears();
    const year = Number($('awardsTermYear').value || currentYear + 1);
    const term = draft || termForYear(year);
    $('awardsTermArtists').value = (term.artists || []).join('\n');
    $('awardsTermNote').value = term.note || '';
    $('awardsTermReasons').innerHTML = (term.artists || []).map(artist => {
      const custom = term.reasons && (term.reasons[artist] || term.reasons[engine.normalize(artist)]);
      const referenceYear = Math.max(2025, year - 1);
      const reason = engine.topArtistSelectionReason(state.tracks, referenceYear, artist, custom);
      return '<label class="field"><span>' + esc(artist) + 'の選出理由</span><textarea data-term-reason="' + esc(artist) + '" placeholder="次の一年に何を聴き、何を発見したいかを記録">' + esc(reason) + '</textarea></label>';
    }).join('') || '<div class="diagnostic-message neutral">アーティスト名を入力して「入力欄を更新」を押すと、選出理由欄を表示します。</div>';
    const compliance = engine.termCompliance(state.tracks, year, { topArtistTerms: { [String(year)]: term } }, new Date());
    $('awardsCompliance').className = 'diagnostic-message ' + (compliance.status === 'compliant' ? 'success' : 'neutral');
    $('awardsCompliance').textContent = !(term.artists || []).length
      ? '次年度TOPアーティストは未選出です。'
      : year > currentYear
        ? '任期開始前です。年間継続規定は' + year + '年1月1日から判定します。'
      : !term.ruleApplies
        ? '年間継続規定の適用外です。'
        : '規定判定: ' + compliance.coveredDays + '/' + compliance.totalDays + '日（' + compliance.percentage + '%）・現在の登録曲 ' + compliance.currentActive + '曲';
  }

  function renderAll(errorMessage) {
    if (!$('awardsObjectiveList')) return;
    populateAwardYears();
    const calculated = currentCalculation();
    renderObjective(calculated);
    renderStatus(calculated, errorMessage);
    if (!state.termDirty) renderTermEditor();
  }

  function currentReasonValues() {
    const reasons = {};
    document.querySelectorAll('[data-term-reason]').forEach(textarea => { reasons[textarea.dataset.termReason] = textarea.value.trim(); });
    return reasons;
  }

  function refreshTermReasonFields() {
    const year = Number($('awardsTermYear').value);
    const artists = $('awardsTermArtists').value.split(/\r?\n|、|,/).map(value => value.trim()).filter(Boolean);
    renderTermEditor({
      ...termForYear(year),
      year,
      artists,
      reasons: currentReasonValues(),
      note: $('awardsTermNote').value.trim()
    });
    state.termDirty = true;
  }

  async function saveTerm() {
    const year = Number($('awardsTermYear').value);
    const artists = $('awardsTermArtists').value.split(/\r?\n|、|,/).map(value => value.trim()).filter(Boolean);
    if (!artists.length) return bridge.toast('選出アーティストを入力してください。', 'error');
    const reasons = currentReasonValues();
    artists.forEach(artist => {
      if (!reasons[artist]) reasons[artist] = engine.topArtistSelectionReason(state.tracks, Math.max(2025, year - 1), artist, '');
    });
    const term = {
      year,
      artists,
      reasons,
      note: $('awardsTermNote').value.trim(),
      retroactive: year === 2025,
      ruleApplies: year >= engine.RULE_START_YEAR,
      sourceAwardYear: year >= engine.RULE_START_YEAR ? year - 1 : null
    };
    const button = $('awardsSaveTerm');
    button.disabled = true;
    try {
      const result = await bridge.api('saveTopArtistTerm', { term });
      state.data.topArtistTerms[String(year)] = result.term;
      state.termDirty = false;
      updateGlobalState();
      renderTermEditor();
      bridge.toast(year + '年度の年間TOPアーティストを保存しました。');
    } catch (error) {
      bridge.toast(error.message, 'error');
      bridge.logError(error, 'TOPアーティスト保存');
    } finally {
      button.disabled = false;
    }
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
      updateGlobalState();
      renderAll();
    } catch (error) {
      state.loaded = true;
      renderAll('TOPアーティスト保存データを取得できません。自動表彰はDataBankから表示しています。詳細: ' + error.message);
      bridge.logError(error, '年間方針読込');
    } finally {
      state.loading = false;
    }
  }

  $('awardsAdminYear').onchange = event => { state.year = Number(event.target.value); renderAll(); };
  $('awardsTermYear').onchange = () => { state.termDirty = false; renderTermEditor(); };
  $('awardsLoadTerm').onclick = refreshTermReasonFields;
  $('awardsSaveTerm').onclick = saveTerm;
  $('view-awards').addEventListener('input', event => {
    if (event.target.closest('.awards-term-editor-panel')) state.termDirty = true;
  });

  window.addEventListener('dsl-admin-data', event => {
    state.tracks = event.detail && event.detail.tracks || bridge.getTracks();
    renderAll();
    loadAwards();
  });

  renderAll();
  loadAwards();
})();
