module.exports = {
  id: 'discord',
  getBadgeCode: `(() => {
    const pills = document.querySelectorAll('[class*="numberBadge"], [class*="lowerBadge"] span');
    let direct = 0;
    for (const el of pills) {
      const n = parseInt(String(el.textContent || '').replace(/\\D/g, ''), 10);
      if (Number.isFinite(n)) direct += n;
    }
    const mentions = document.querySelectorAll('[class*="mention"][class*="badge"], div[class*="unreadMentionsBar"]');
    if (!direct && mentions.length) direct = mentions.length;
    return { direct, indirect: 0 };
  })()`,
};
