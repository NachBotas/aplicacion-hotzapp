// Lectura de la planilla de la campaña.
// Se baja como .xlsx (así vienen también los links con texto, tipo "Abrir video",
// que en CSV se pierden) y se interpreta con las columnas que use cada uno:
// Mensaje · Fecha · Hora · Tipo de envío · Contenido · Archivo · Link (Drive) · Para · Pausa · Si se atrasa · ¿Subido?
(function () {
  const HZ = globalThis.HZ;
  const dec = new TextDecoder();

  // ---------------- ZIP ----------------
  async function inflateRaw(u8) {
    const ds = new DecompressionStream('deflate-raw');
    return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer());
  }
  async function readZip(ab) {
    const u8 = new Uint8Array(ab);
    const dv = new DataView(ab);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('El archivo no es una planilla válida');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const out = new Map();
    for (let n = 0; n < count; n++) {
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true);
      const xlen = dv.getUint16(p + 30, true);
      const clen = dv.getUint16(p + 32, true);
      const lho = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + xlen + clen;
      if (name.endsWith('/')) continue;
      const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
      const raw = u8.subarray(start, start + csize);
      out.set(name, method === 8 ? await inflateRaw(raw) : raw);
    }
    return out;
  }

  // ---------------- XLSX ----------------
  const ent = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()]);
  const attr = (tag, name) => { const m = new RegExp('\\s' + name + '="([^"]*)"').exec(tag); return m ? ent(m[1]) : null; };
  const texts = (xml) => {
    let s = '';
    const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g;
    let m;
    // sin el texto fonético (<rPh>)
    xml = xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '');
    while ((m = re.exec(xml))) s += m[1] ? ent(m[1]) : '';
    return s;
  };
  const colIndex = (ref) => {
    const L = /^[A-Z]+/.exec(ref)[0];
    let n = 0;
    for (const ch of L) n = n * 26 + ch.charCodeAt(0) - 64;
    return n - 1;
  };
  const relsOf = (files, path) => {
    const x = files.get(path);
    const out = {};
    if (!x) return out;
    for (const m of dec.decode(x).matchAll(/<Relationship\b[^>]*>/g)) out[attr(m[0], 'Id')] = attr(m[0], 'Target');
    return out;
  };

  // → { sheets:[nombres], name, cells: [[{v, link}]] }
  async function readXlsx(ab, wantedName) {
    const files = await readZip(ab);
    const get = (p) => (files.get(p) ? dec.decode(files.get(p)) : '');
    const wb = get('xl/workbook.xml');
    const wbRels = relsOf(files, 'xl/_rels/workbook.xml.rels');
    const sheets = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: attr(m[0], 'name'), rid: attr(m[0], 'r:id') }));
    if (!sheets.length) throw new Error('La planilla no tiene hojas');
    const pick = sheets.find((s) => wantedName && HZ.norm(s.name) === HZ.norm(wantedName)) || sheets[0];
    let target = wbRels[pick.rid] || 'worksheets/sheet1.xml';
    target = target.replace(/^\/?xl\//, '').replace(/^\//, '');
    const path = 'xl/' + target;
    const xml = get(path);
    const shared = [...get('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
    // links de celdas enteras
    const sRels = relsOf(files, path.replace(/worksheets\//, 'worksheets/_rels/') + '.rels');
    const links = {};
    for (const m of xml.matchAll(/<hyperlink\b[^>]*>/g)) {
      const rid = attr(m[0], 'r:id');
      if (rid && sRels[rid]) links[attr(m[0], 'ref').split(':')[0]] = sRels[rid];
    }
    const rows = [];
    for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const r = +attr(rm[0], 'r') - 1;
      const row = (rows[r] = []);
      for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tag = '<c ' + cm[1] + '>';
        const ref = attr(tag, 'r');
        const t = attr(tag, 't');
        const inner = cm[2] || '';
        const vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
        let v = null;
        if (t === 's') v = shared[+vm[1]] ?? '';
        else if (t === 'inlineStr') v = texts(inner);
        else if (t === 'b') v = vm && vm[1] === '1';
        else if (t === 'str' || t === 'e') v = vm ? ent(vm[1]) : '';
        else if (vm) v = +vm[1];
        let link = links[ref] || null;
        const f = /<f>([\s\S]*?)<\/f>/.exec(inner);
        if (!link && f) { const h = /HYPERLINK\(\s*"([^"]+)"/i.exec(ent(f[1])); if (h) link = h[1]; }
        if (!link && typeof v === 'string' && /^https?:\/\//.test(v.trim())) link = v.trim();
        row[colIndex(ref)] = { v, link };
      }
    }
    return { sheets: sheets.map((s) => s.name), name: pick.name, cells: rows };
  }

  // ---------------- interpretar ----------------
  const COLS = [
    ['datetime', (h) => /^fecha (y|\/) hora|^fecha hora|^dia y hora/.test(h)],
    ['date', (h) => /^fecha|^dia$/.test(h)],
    ['time', (h) => /^hora|^horario/.test(h)],
    ['type', (h) => /tipo/.test(h)],
    ['text', (h) => /^contenido|^texto|caption|^mensaje \(|^copy/.test(h)],
    ['link', (h) => /^link|drive|^url|^enlace/.test(h)],
    ['file', (h) => /^archivo|^nombre del archivo/.test(h)],
    ['to', (h) => /^para$|^destino|^grupo|^a quien/.test(h)],
    ['pause', (h) => /^pausa|^espera/.test(h)],
    ['late', (h) => /atras/.test(h)],
    ['checked', (h) => /subido|^activo|^listo|^aprobado|^enviar\??$/.test(h)],
    ['label', (h) => /^mensaje|^nombre|^#|^n(ro|°|º)?$/.test(h)]
  ];
  const headName = (v) => HZ.norm(String(v ?? '').replace(/[^\p{L}\p{N}\s()/#°º?]/gu, ' '));

  function findHeader(cells) {
    for (let r = 0; r < Math.min(cells.length, 15); r++) {
      const row = cells[r] || [];
      const map = {};
      row.forEach((c, i) => {
        if (!c || typeof c.v !== 'string') return;
        const h = headName(c.v);
        const k = COLS.find(([key, test]) => !(key in map) && test(h));
        if (k) map[k[0]] = i;
      });
      const hasWhen = 'datetime' in map || ('date' in map && 'time' in map);
      if (hasWhen && ('type' in map || 'text' in map)) return { r, map };
    }
    return null;
  }

  const pad = (n) => String(n).padStart(2, '0');
  // número de Excel/Sheets → fecha local
  const serialParts = (n) => {
    const d = new Date(Math.round((n - 25569) * 86400000));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
  };
  function parseDate(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') { const p = serialParts(v); return { y: p.y, m: p.m, d: p.d, min: v % 1 ? p.min : null }; }
    const s = String(v).trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ t](\d{1,2})[:.](\d{2}))?/i.exec(s);
    if (m) return { y: +m[1], m: +m[2], d: +m[3], min: m[4] ? +m[4] * 60 + +m[5] : null };
    m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?(?:\s+(\d{1,2})[:.](\d{2}))?/.exec(s);
    if (m) {
      let y = m[3] ? +m[3] : new Date().getFullYear();
      if (y < 100) y += 2000;
      return { y, m: +m[2], d: +m[1], min: m[4] ? +m[4] * 60 + +m[5] : null };
    }
    return null;
  }
  function parseTime(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return Math.round((v % 1) * 1440) % 1440;
    const s = HZ.norm(v);
    const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/.exec(s);
    if (!m) return null;
    let h = +m[1];
    if (m[3] && /p/.test(m[3]) && h < 12) h += 12;
    if (m[3] && /a/.test(m[3]) && h === 12) h = 0;
    if (h > 23) return null;
    return h * 60 + (+m[2] || 0);
  }
  function parseType(v, hasLink) {
    const s = HZ.norm(v);
    if (/encuesta|poll/.test(s)) return { type: 'poll' };
    if (/audio|voz|nota/.test(s)) return { type: /archivo|mp3|adjunto/.test(s) ? 'audio' : 'voice' };
    if (/video/.test(s)) return { type: 'video' };
    if (/foto|imagen|image|flyer|captura/.test(s)) return { type: 'image' };
    if (/document|pdf|archivo/.test(s)) return { type: 'document' };
    if (/texto|mensaje|text/.test(s)) return { type: 'text' };
    return { type: hasLink ? 'auto' : 'text' };
  }
  // "¿Pregunta?\nOpciones (una): A / B (14 votos) / C"
  function parsePoll(text) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const oi = lines.findIndex((l) => /^opci(o|ó)n(es)?\b/i.test(l));
    let name, opts, selectable = 1;
    if (oi >= 0) {
      name = lines.slice(0, oi).join('\n');
      const head = lines[oi];
      if (/varias|m(u|ú)ltiple|multiple/i.test(head)) selectable = 0;
      const rest = [head.replace(/^[^:]*:/, '')].concat(lines.slice(oi + 1)).join(' / ');
      opts = rest.split(/\s*\/\s*|\s*;\s*|\s*\|\s*/);
    } else {
      name = lines[0] || '';
      opts = lines.slice(1);
    }
    const choices = opts.map((o) => o.replace(/^[-•*\d.)\s]+/, '').replace(/\(\s*\d+\s*votos?\s*\)/gi, '').trim()).filter(Boolean);
    return { name: name.trim(), choices: choices.slice(0, 12), selectable };
  }

  function parseRows(sheet) {
    const head = findHeader(sheet.cells);
    if (!head) throw new Error('No encontré los títulos de las columnas. Tiene que haber al menos “Fecha”, “Hora” y “Tipo de envío” (o “Contenido”).');
    const { r: hr, map } = head;
    const rows = [];
    const seen = {};
    for (let r = hr + 1; r < sheet.cells.length; r++) {
      const row = sheet.cells[r];
      if (!row) continue;
      const cell = (k) => (k in map ? row[map[k]] : null);
      const val = (k) => { const c = cell(k); return c && c.v != null ? c.v : ''; };
      const str = (k) => (typeof val(k) === 'string' ? val(k) : val(k) === '' ? '' : String(val(k)));
      const text = str('text').replace(/\r\n/g, '\n').trim();
      const linkCell = cell('link') || cell('file');
      const link = (linkCell && linkCell.link) || '';
      const typeRaw = str('type');
      if (!text && !link && !typeRaw && !str('date') && !str('datetime')) continue; // fila vacía
      if (/^\s*ejemplo/i.test(str('label'))) continue; // filas de ejemplo de la plantilla: nunca se mandan
      const problems = [];
      let when = null;
      if ('datetime' in map) when = parseDate(val('datetime'));
      else {
        const d = parseDate(val('date'));
        const t = parseTime(val('time'));
        if (d) when = { ...d, min: t ?? d.min };
      }
      let at = null;
      if (!when) problems.push('Falta la fecha');
      else if (when.min == null) problems.push('Falta la hora');
      else at = new Date(when.y, when.m - 1, when.d, Math.floor(when.min / 60), when.min % 60).getTime();
      let { type } = parseType(typeRaw, !!link);
      const fileId = HZ.driveIdOf(link);
      if (type === 'auto') {
        const n = HZ.norm(str('file') || link);
        type = /\.(ogg|opus|mp3|m4a|wav|aac)\b/.test(n) ? 'voice' : /\.(mp4|mov|3gp|webm)\b/.test(n) ? 'video' : /\.(jpe?g|png|webp|gif)\b/.test(n) ? 'image' : 'document';
      }
      const needsFile = ['voice', 'audio', 'image', 'video', 'document'].includes(type);
      if (needsFile && !link) problems.push('Falta el link de Drive del archivo');
      else if (needsFile && !fileId) problems.push('El link del archivo no es de Google Drive');
      if (type === 'text' && !text) problems.push('El mensaje está vacío');
      let poll = null;
      if (type === 'poll') {
        poll = parsePoll(text);
        if (!poll.name || poll.choices.length < 2) problems.push('La encuesta necesita la pregunta y al menos 2 opciones (“Opciones: A / B”)');
      }
      const late = HZ.norm(str('late'));
      const checkedV = val('checked');
      const checked = 'checked' in map ? checkedV === true || /^(true|si|sí|x|ok|listo|1|verdadero)$/i.test(String(checkedV).trim()) : null;
      const label = str('label').trim() || `Fila ${r + 1}`;
      const base = [at, type, text, fileId, poll && poll.choices.join('|')].join('¦');
      seen[base] = (seen[base] || 0) + 1;
      rows.push({
        key: HZ.hash(base) + (seen[base] > 1 ? '-' + seen[base] : ''),
        row: r + 1,
        label,
        at,
        type,
        text: type === 'poll' ? '' : text,
        poll,
        fileId,
        fileName: str('file').trim() || '',
        link,
        to: str('to').split(/\n|;/).map((s) => s.trim()).filter(Boolean),
        pause: Math.max(0, Math.min(600, parseFloat(str('pause')) || 0)),
        sendLate: /enviar|mandar|si|igual/.test(late) && !/no/.test(late),
        checked,
        problems
      });
    }
    return { rows, hasChecked: 'checked' in map, columns: Object.keys(map) };
  }

  HZ.sheet = { readXlsx, parseRows, parsePoll, parseDate, parseTime };
})();
