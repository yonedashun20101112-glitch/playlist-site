const DSL_YEAR_RESET = (() => {
  const boundary = Date.parse('2027-01-01T00:00:00+09:00');
  const started = (now = Date.now()) => now >= boundary;
  const legacy = year => ['2025', '2026'].includes(String(year));
  function endDate(year, end, now) {
    return started(now) && legacy(year) && (!end || end === '0' || end === 'Active')
      ? '2026/12/31' : end;
  }
  return { boundary, started, endDate };
})();
if (typeof module !== 'undefined') module.exports = DSL_YEAR_RESET;
