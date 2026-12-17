module.exports = {
  id: 'telegram',
  getBadgeCode: `(() => {
    const badges = document.querySelectorAll(
      '.Badge.unread:not(.muted), .dialog-subtitle-badge:not(.is-muted), .rp .badge:not(.is-muted)'
    );
    let direct = 0;
    for (const el of badges) {
      const n = parseInt(String(el.textContent || '').replace(/\\D/g, ''), 10);
      if (Number.isFinite(n)) direct += n;
      else direct += 1;
    }
    return { direct, indirect: 0 };
  })()`,
};
