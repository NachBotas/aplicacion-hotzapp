// Seguimiento de conversaciones de Instagram (desde la lista de chats).
//
// Por cada chat se guarda la secuencia de mensajes que vimos: [hora, ¿mío?].
// - Al abrir Instazaa por primera vez se toma una "foto" de la lista (con la hora
//   aproximada que muestra Instagram: "3 h", "1 d"…).
// - Después, cada vez que cambia la vista previa de un chat, se registra un
//   mensaje nuevo con la hora exacta.
// - Los mensajes que mandás con Instazaa se registran al instante.
(function () {
  const IZ = globalThis.IZ;
  const ig = IZ.ig;
  const MIN = 60000;
  const DAY = 86400000;
  let data = { meta: { start: 0 }, chats: {} };
  let dirty = false;
  const seen = {}; // última vista previa de cada fila en esta sesión

  async function load() {
    const r = await chrome.storage.local.get('iztrack');
    data = r.iztrack && r.iztrack.chats ? r.iztrack : { meta: { start: 0 }, chats: {} };
    if (!data.meta.start) { data.meta.start = Date.now(); dirty = true; }
  }
  async function flush() {
    if (!dirty) return;
    dirty = false;
    const cutoff = Date.now() - 90 * DAY;
    for (const c of Object.values(data.chats)) {
      c.ev = c.ev.filter((e) => e[0] >= cutoff).slice(-300);
    }
    await chrome.storage.local.set({ iztrack: data });
  }

  const chat = (name) => (data.chats[name] ||= { first: 0, ev: [] });
  function add(name, t, mine) {
    if (!name || !t) return;
    const c = chat(name);
    const last = c.ev[c.ev.length - 1];
    if (last && last[1] === (mine ? 1 : 0) && Math.abs(last[0] - t) < 1500) return;
    c.ev.push([t, mine ? 1 : 0]);
    c.ev.sort((a, b) => a[0] - b[0]);
    if (!c.first || t < c.first) c.first = t;
    if (!c.seenAt) c.seenAt = Date.now();
    dirty = true;
  }

  function scan() {
    const rows = ig.listRows();
    for (const r of rows) {
      const prev = seen[r.name];
      seen[r.name] = { preview: r.preview, unread: r.unread };
      if (!prev) {
        // primera vez en esta sesión: sólo si no teníamos nada de este chat
        const c = data.chats[r.name];
        if (!c || !c.ev.length) add(r.name, r.at || Date.now(), r.mine);
        continue;
      }
      const changed = prev.preview !== r.preview || (!prev.unread && r.unread);
      if (changed) add(r.name, Date.now(), r.mine);
    }
    return rows;
  }

  // ---------- consultas ----------
  const contact = (n) => (IZ.app && IZ.app.state.contacts[n]) || {};
  const excluded = (n) => !!contact(n).notClient;
  function isDone(n, ev) {
    const d = contact(n).doneAt;
    return !!d && !ev.some((e) => !e[1] && e[0] > d);
  }

  // Te escribieron y todavía no respondiste
  function waiting() {
    const out = [];
    for (const [n, c] of Object.entries(data.chats)) {
      if (excluded(n) || !c.ev.length) continue;
      const ev = c.ev;
      if (ev[ev.length - 1][1]) continue;
      if (isDone(n, ev)) continue;
      // si la habías marcado como terminada, cuenta desde el mensaje nuevo
      const doneAt = contact(n).doneAt || 0;
      let since = ev[ev.length - 1][0];
      for (let i = ev.length - 1; i >= 0 && !ev[i][1] && ev[i][0] > doneAt; i--) since = ev[i][0];
      out.push({ name: n, since, wait: Date.now() - since });
    }
    return out.sort((a, b) => b.wait - a.wait);
  }

  // Le escribiste y no te contesta hace más de X minutos
  function followups(minMs) {
    const out = [];
    for (const [n, c] of Object.entries(data.chats)) {
      if (excluded(n) || !c.ev.length) continue;
      const last = c.ev[c.ev.length - 1];
      if (!last[1] || isDone(n, c.ev)) continue;
      const wait = Date.now() - last[0];
      if (wait >= minMs && wait <= 30 * DAY) out.push({ name: n, since: last[0], wait });
    }
    return out.sort((a, b) => a.wait - b.wait);
  }

  // Nueva = la conversación apareció después de instalar Instazaa
  const isNewChat = (c) => c.first > (data.meta.start || 0);

  function compute(from, to) {
    const res = { total: 0, nuevas: 0, nuevasCliente: 0, nuevasMias: 0, existentes: 0, conMsgCliente: 0, respondidas: 0, recibidos: 0, enviados: 0, rts: [], excluidos: 0, chats: [] };
    for (const [n, c] of Object.entries(data.chats)) {
      const inP = c.ev.filter((e) => e[0] >= from && e[0] <= to);
      if (!inP.length) continue;
      if (excluded(n)) { res.excluidos++; continue; }
      res.total++;
      const nueva = isNewChat(c) && c.first >= from && c.first <= to;
      if (nueva) { res.nuevas++; if (c.ev[0][1]) res.nuevasMias++; else res.nuevasCliente++; } else res.existentes++;
      const rec = inP.filter((e) => !e[1]).length;
      res.recibidos += rec;
      res.enviados += inP.length - rec;
      const firstIn = inP.find((e) => !e[1]);
      let answered = null;
      if (firstIn) {
        res.conMsgCliente++;
        answered = inP.some((e) => e[1] && e[0] >= firstIn[0]);
        if (answered) res.respondidas++;
      }
      let ws = null;
      for (const [t, m] of c.ev) {
        if (t > to) break;
        if (!m) { if (ws === null) ws = t; } else if (ws !== null) { if (t >= from) res.rts.push(t - ws); ws = null; }
      }
      res.chats.push({ name: n, nueva, recibidos: rec, enviados: inP.length - rec, answered, last: inP[inP.length - 1][0] });
    }
    res.avgRt = res.rts.length ? res.rts.reduce((a, b) => a + b, 0) / res.rts.length : null;
    return res;
  }

  // Lo mandé yo desde Instazaa
  function markSent(name) { add(name, Date.now(), true); flush(); }

  IZ.track = { load, flush, scan, waiting, followups, compute, markSent, get data() { return data; } };
})();
