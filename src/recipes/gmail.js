module.exports = {
  id: 'gmail',
  getBadgeCode: `(() => {
    const nodes = document.querySelectorAll('.bsU, span.aP3');
    let total = 0;
    for (const el of nodes) {
      const raw = String(el.textContent || '').trim().replace(/,/g, '');
      if (!raw) continue;
      if (/\\d+K\\+?/i.test(raw)) {
        total += Math.round(parseFloat(raw) * 1000);
        continue;
      }
      const n = parseInt(raw.replace(/\\D/g, ''), 10);
      if (Number.isFinite(n)) total += n;
    }
    return { direct: total, indirect: 0 };
  })()`,
};
