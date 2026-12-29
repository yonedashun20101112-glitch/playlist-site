(() => {
  const selected = list => Array.from(list.querySelectorAll('input:checked'));
  const key = (year, t) => JSON.stringify([year, Number(t.sourceIndex), t.title, t.artist, t.regDate]);

  function refreshCount(list) {
    const n = selected(list).length;
    const label = document.getElementById('registrationEndSelectionCount');
    const button = document.getElementById('inlineEndTracksButton');
    if (label) label.textContent = n + '曲選択中';
    if (button && !button.disabled) button.textContent = n + '曲を登録終了';
  }

  function render(list, year, tracks) {
    const rows = tracks.filter(t => String(t.year) === year && t.removedDate === 'Active');
    const keys = rows.map(t => key(year, t));
    const signature = JSON.stringify(keys);
    if (list.dataset.signature !== signature) {
      const checked = new Set(selected(list).map(input => input.dataset.key));
      const fragment = document.createDocumentFragment();
      rows.forEach((t, index) => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = t.title + '|||' + t.artist;
        input.dataset.key = keys[index];
        input.dataset.row = String(t.sourceIndex);
        input.checked = checked.has(keys[index]);
        const caption = document.createElement('span');
        caption.textContent = t.title + ' / ' + t.artist + '（' + t.rawReg + '登録）';
        label.append(input, caption);
        fragment.append(label);
      });
      list.replaceChildren(rows.length ? fragment : '登録中の曲はありません');
      list.dataset.signature = signature;
    }
    refreshCount(list);
  }

  function clear(list) {
    selected(list).forEach(input => { input.checked = false; });
    refreshCount(list);
  }
  window.DSL_END_SELECTION = { selected, key, render, clear, refreshCount };
})();
