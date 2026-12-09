// Puente en la página (world: MAIN): Whazaa Webinars le pide a WA-JS que mande
// los mensajes de la campaña a los grupos elegidos, aunque no estén abiertos.
// Usa su propio canal ("__wz") para no mezclarse con Whazaa si están las dos.
(() => {
  if (window.__wzBridge) return;
  window.__wzBridge = true;

  const W = () => window.WPP;
  const ready = () => !!(W() && W().isReady);
  const ser = (x) => (typeof x === 'string' ? x : x && x._serialized);
  const titleOf = (c) =>
    c.formattedTitle || c.name || (c.contact && (c.contact.name || c.contact.formattedName || c.contact.pushname)) || (c.id && c.id.user) || '';
  const SEND = { createChat: true, waitForAck: false, markIsRead: false };

  // Algunas versiones de WhatsApp Web no tienen UserPrefs.getMeLidUserOrThrow y
  // WA-JS falla al mandar. La recreamos con las funciones equivalentes.
  function patchUserPrefs() {
    try {
      const U = W() && W().whatsapp && W().whatsapp.UserPrefs;
      if (!U || typeof U.getMeLidUserOrThrow === 'function') return;
      const pick = (...n) => n.map((k) => U[k]).find((f) => typeof f === 'function');
      const lid = pick('getMaybeMeLidUser', 'getMeLidUser', 'getMaybeMeLid');
      const pn = pick('getMaybeMePnUser', 'getMaybeMeUser', 'getMeUser');
      Object.defineProperty(U, 'getMeLidUserOrThrow', {
        configurable: true,
        writable: true,
        value() {
          const l = lid && lid.call(U);
          if (l) return l;
          const p = pn && pn.call(U);
          if (p) return p;
          throw new Error('WhatsApp no informa tu usuario todavía');
        }
      });
    } catch (_) {}
  }

  const M = {
    status() {
      if (ready()) patchUserPrefs();
      let auth = null;
      try { auth = ready() && W().conn && W().conn.isAuthenticated ? !!W().conn.isAuthenticated() : null; } catch (_) {}
      return { ready: ready(), auth, version: W() && W().version };
    },
    async groups() {
      const list = await W().chat.list();
      return list
        .filter((c) => c.isGroup || (c.id && c.id.server === 'g.us'))
        .map((c) => ({ id: ser(c.id), name: titleOf(c), t: c.t || 0 }))
        .sort((a, b) => b.t - a.t);
    },
    activeChat() {
      const c = W().chat.getActiveChat();
      return c ? { id: ser(c.id), name: titleOf(c), group: !!c.isGroup } : null;
    },
    async presence(chatId, kind, ms) {
      if (kind === 'recording') await W().chat.markIsRecording(chatId, ms);
      else if (kind === 'composing') await W().chat.markIsComposing(chatId, ms);
      else await W().chat.markIsPaused(chatId);
      return true;
    },
    async sendText(chatId, text) {
      await W().chat.sendTextMessage(chatId, text, { ...SEND, linkPreview: false });
      return true;
    },
    async sendFile(chatId, dataUrl, opts) {
      await W().chat.sendFileMessage(chatId, dataUrl, { ...SEND, ...opts });
      return true;
    },
    async sendPoll(chatId, name, choices, opts) {
      await W().chat.sendCreatePollMessage(chatId, name, choices, { ...SEND, ...opts });
      return true;
    }
  };

  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data || e.data.__wz !== 'rpc') return;
    const { id, method, args } = e.data;
    try {
      if (!Object.prototype.hasOwnProperty.call(M, method)) throw new Error('método desconocido');
      if (method !== 'status' && !ready()) throw new Error('WhatsApp Web todavía está cargando');
      if (method !== 'status') patchUserPrefs();
      const result = await M[method](...(args || []));
      window.postMessage({ __wz: 'rpcres', id, ok: true, result }, '*');
    } catch (err) {
      window.postMessage({ __wz: 'rpcres', id, ok: false, error: String((err && err.message) || err) }, '*');
    }
  });
})();
