module.exports = {
  id: 'whatsapp',
  getBadgeCode: `(() => {
    const unread = document.querySelectorAll('[data-testid="icon-unread-count"], span[aria-label*="unread"], span[aria-label*="não lida"]');
    let direct = 0;
    for (const el of unread) {
      const n = parseInt(String(el.textContent || '').replace(/\\D/g, ''), 10);
      if (Number.isFinite(n)) direct += n;
    }
    if (direct > 0) return { direct, indirect: 0 };
    const chats = document.querySelectorAll('[aria-label*="unread message"], [aria-label*="mensagem não lida"]');
    return { direct: chats.length, indirect: 0 };
  })()`,
};
