// Copia de seguridad en una CARPETA de la compu (por ejemplo, la misma carpeta de Instazaa).
// Adentro se crea "Instazaa-backup" con:
//   instazaa-datos.json  → respuestas, secuencias, etiquetas, contactos, seguimiento y ajustes
//   audios/…             → cada audio como archivo normal (se puede escuchar)
//   imagenes/…           → cada imagen como archivo normal
// Para recuperar todo se elige esa carpeta y Instazaa vuelve a cargar los archivos.
(function () {
  const IZ = globalThis.IZ;
  const FOLDER = 'Instazaa-backup';
  const DATA = 'instazaa-datos.json';
  const OURS = [DATA, 'audios', 'imagenes', 'archivos', 'LEEME.txt'];
  const EXT = {
    'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a',
    'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/aac': 'aac', 'audio/flac': 'flac', 'audio/opus': 'opus',
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'video/mp4': 'mp4'
  };
  const safe = (s) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 60) || 'archivo';
  const mimeOf = (u) => (u.slice(5, u.indexOf(',')).split(';')[0] || 'application/octet-stream');
  const extOf = (mime, name) => EXT[mime] || ((/\.(\w{2,5})$/.exec(name || '') || [])[1]) || 'bin';

  const LEEME = `COPIA DE SEGURIDAD DE INSTAZAA

Esta carpeta tiene todo lo de Instazaa:
- instazaa-datos.json: respuestas, secuencias, etiquetas, contactos, seguimiento y ajustes.
- audios/ e imagenes/: los archivos de tus respuestas.

Para recuperarlo: Instazaa → Ajustes → "Cargar backup" y elegí esta carpeta
(o la carpeta que la contiene).

No cambies los nombres de los archivos: Instazaa los busca por nombre.
Si actualizás Instazaa, no borres esta carpeta.
`;

  async function collect() {
    const all = await chrome.storage.local.get(null);
    const replies = all.replies || [];
    const data = {};
    const media = {};
    const files = [];
    const used = new Set();
    for (const [k, v] of Object.entries(all)) {
      if (!k.startsWith('media:')) { data[k] = v; continue; }
      if (!v || !v.dataUrl) continue;
      const id = k.slice(6);
      const owner = replies.find((r) => r.mediaId === id);
      const mime = (v.mime || mimeOf(v.dataUrl)).split(';')[0].trim();
      const dir = mime.startsWith('audio/') ? 'audios' : mime.startsWith('image/') ? 'imagenes' : 'archivos';
      const base = safe(owner ? owner.name : String(v.name || id).replace(/\.\w+$/, ''));
      const ext = extOf(mime, v.name);
      let name = `${base}.${ext}`;
      for (let n = 2; used.has(dir + '/' + name.toLowerCase()); n++) name = `${base} (${n}).${ext}`;
      used.add(dir + '/' + name.toLowerCase());
      const { dataUrl, ...meta } = v;
      media[id] = { ...meta, id, mime, file: dir + '/' + name };
      files.push({ dir, name, bytes: IZ.dataUrlToBytes(dataUrl) });
    }
    return {
      json: { app: 'instazaa', version: 2, createdAt: new Date().toISOString(), extVersion: chrome.runtime.getManifest().version, data, media },
      files,
      counts: { replies: replies.length, audios: files.filter((f) => f.dir === 'audios').length, imagenes: files.filter((f) => f.dir === 'imagenes').length }
    };
  }

  async function writeFile(dir, name, content) {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(content);
    await w.close();
  }

  // Guarda en `parent` (la carpeta que eligió la persona). Si eligió directamente
  // "Instazaa-backup", escribe ahí; si no, la crea adentro.
  async function saveTo(parent) {
    const target = parent.name === FOLDER ? parent : await parent.getDirectoryHandle(FOLDER, { create: true });
    const { json, files, counts } = await collect();
    // Borramos sólo lo nuestro del backup anterior (así no quedan audios viejos).
    for (const n of OURS) { try { await target.removeEntry(n, { recursive: true }); } catch (_) {} }
    const dirs = {};
    for (const f of files) {
      dirs[f.dir] = dirs[f.dir] || (await target.getDirectoryHandle(f.dir, { create: true }));
      await writeFile(dirs[f.dir], f.name, f.bytes);
    }
    await writeFile(target, 'LEEME.txt', LEEME);
    await writeFile(target, DATA, JSON.stringify(json, null, 1)); // último: si está, el backup está completo
    return { ...counts, folder: parent.name === FOLDER ? FOLDER : parent.name + '/' + FOLDER };
  }

  async function findData(dir) {
    try { return { dir, fh: await dir.getFileHandle(DATA) }; } catch (_) {}
    try { const sub = await dir.getDirectoryHandle(FOLDER); return { dir: sub, fh: await sub.getFileHandle(DATA) }; } catch (_) {}
    return null;
  }
  async function fileAt(dir, path) {
    const parts = path.split('/');
    let d = dir;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
    return (await d.getFileHandle(parts[parts.length - 1])).getFile();
  }

  // Lee un backup de la carpeta elegida. Devuelve lo que hay que guardar en chrome.storage.
  async function readFrom(picked) {
    const found = await findData(picked);
    if (!found) throw new Error(`En “${picked.name}” no hay un backup de Instazaa. Elegí la carpeta “${FOLDER}” (o la que la contiene).`);
    const json = JSON.parse(await (await found.fh.getFile()).text());
    if (json.app !== 'instazaa' || !json.data) throw new Error('Ese archivo no es un backup de Instazaa');
    const out = { ...json.data };
    const missing = [];
    for (const [id, m] of Object.entries(json.media || {})) {
      try {
        const f = await fileAt(found.dir, m.file);
        const { file, ...meta } = m;
        out['media:' + id] = { ...meta, id, dataUrl: await IZ.fileToDataUrl(new Blob([f], { type: m.mime || f.type })) };
      } catch (_) { missing.push(m.file); }
    }
    return { data: out, missing, createdAt: json.createdAt };
  }

  // Backup viejo (un solo .json con todo adentro) o el instazaa-datos.json suelto.
  async function readJsonFile(f) {
    const j = JSON.parse(await f.text());
    if (j.app !== 'instazaa' || !j.data) throw new Error('Ese archivo no es un backup de Instazaa');
    const missing = Object.values(j.media || {}).map((m) => m.file);
    return { data: j.data, missing, createdAt: j.createdAt };
  }

  IZ.backup = {
    FOLDER,
    canFolder: () => typeof window.showDirectoryPicker === 'function',
    // Deben llamarse directo desde el clic (el navegador lo exige para abrir el selector).
    pickAndSave: async () => saveTo(await window.showDirectoryPicker({ id: 'instazaa-backup', mode: 'readwrite', startIn: 'downloads' })),
    pickAndRead: async () => readFrom(await window.showDirectoryPicker({ id: 'instazaa-backup', mode: 'read', startIn: 'downloads' })),
    saveTo,
    readFrom,
    readJsonFile,
    collect
  };
})();
