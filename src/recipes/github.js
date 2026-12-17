module.exports = {
  id: 'github',
  getBadgeCode: `(() => {
    const el =
      document.querySelector('.mail-status.unread') ||
      document.querySelector('a[href="/notifications"] .Counter') ||
      document.querySelector('[data-target="notification-indicator.badge"]');
    if (!el) return { direct: 0, indirect: 0 };
    const n = parseInt(String(el.textContent || '').replace(/\\D/g, ''), 10);
    return { direct: Number.isFinite(n) ? n : el.classList.contains('unread') ? 1 : 0, indirect: 0 };
  })()`,
};
