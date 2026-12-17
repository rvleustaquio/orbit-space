module.exports = {
  id: 'slack',
  getBadgeCode: `(() => {
    const activity = document.querySelectorAll(
      '.p-channel_sidebar__channel--unread:not(.p-channel_sidebar__channel--muted)'
    );
    const badges = document.querySelectorAll(
      '.p-channel_sidebar__badge, .c-mention_badge, [data-qa="channel_sidebar_channel_unread"]'
    );
    let direct = 0;
    for (const el of badges) {
      const n = parseInt(String(el.textContent || '').replace(/\\D/g, ''), 10);
      if (Number.isFinite(n) && n > 0) direct += n;
    }
    const indirect = Math.max(0, activity.length - (direct > 0 ? 1 : 0));
    return { direct, indirect };
  })()`,
};
