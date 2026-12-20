/** Badge via title + IndexedDB model-storage (mesma ideia do Ferdium). */
module.exports = {
  id: 'whatsapp',
  getBadgeCode: `(async () => {
    const fromTitle = () => {
      const cleaned = String(document.title || '')
        .replace(/[\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069]/g, '')
        .trim();
      const m = cleaned.match(/^\\((\\d+)\\+?\\)/);
      return m ? Math.min(99, parseInt(m[1], 10)) : 0;
    };

    const fromDom = () => {
      let total = 0;
      const nodes = document.querySelectorAll(
        '[data-testid="icon-unread-count"], span[data-testid="icon-unread-count"] span, ' +
          '#pane-side span[aria-label*="unread"], #pane-side span[aria-label*="não lida"], ' +
          '#pane-side span[aria-label*="nao lida"]'
      );
      for (const el of nodes) {
        const n = parseInt(String(el.textContent || '').replace(/\\D/g, ''), 10);
        if (Number.isFinite(n) && n > 0) total += n;
      }
      return total;
    };

    const fromIdb = () =>
      new Promise((resolve) => {
        let settled = false;
        const done = (direct, indirect, ok = true) => {
          if (settled) return;
          settled = true;
          resolve({ direct, indirect, ok });
        };
        const fail = () => done(0, 0, false);
        try {
          if (!window.indexedDB || typeof indexedDB.databases !== 'function') {
            fail();
            return;
          }
          const timer = setTimeout(fail, 800);
          indexedDB.databases().then((databases) => {
            const has = (databases || []).some((d) => d && d.name === 'model-storage');
            if (!has) {
              clearTimeout(timer);
              fail();
              return;
            }
            const request = indexedDB.open('model-storage');
            request.onerror = () => {
              clearTimeout(timer);
              fail();
            };
            request.onsuccess = () => {
              try {
                const db = request.result;
                if (!db.objectStoreNames.contains('chat')) {
                  clearTimeout(timer);
                  db.close();
                  fail();
                  return;
                }
                const txn = db.transaction('chat', 'readonly');
                const store = txn.objectStore('chat');
                const query = store.getAll();
                query.onerror = () => {
                  clearTimeout(timer);
                  db.close();
                  fail();
                };
                query.onsuccess = (event) => {
                  let direct = 0;
                  let indirect = 0;
                  for (const chat of event.target.result || []) {
                    const count = Number(chat.unreadCount) || 0;
                    if (count <= 0 || chat.archive) continue;
                    if (chat.muteExpiration || chat.isAutoMuted) indirect += count;
                    else direct += count;
                  }
                  clearTimeout(timer);
                  db.close();
                  done(direct, indirect);
                };
              } catch (e) {
                clearTimeout(timer);
                fail();
              }
            };
          }).catch(() => {
            clearTimeout(timer);
            fail();
          });
        } catch (e) {
          fail();
        }
      });

    // IndexedDB updates as soon as a chat is read; the title lags behind it.
    const idb = await fromIdb();
    if (idb.ok) return { direct: idb.direct, indirect: idb.indirect };

    const titleCount = fromTitle();
    if (titleCount > 0) return { direct: titleCount, indirect: 0 };

    const domCount = fromDom();
    return { direct: domCount, indirect: 0 };
  })()`,
};
