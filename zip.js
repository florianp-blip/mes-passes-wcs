/* Mes passes WCS — fichiers .zip sans compression, pour les sauvegardes (écriture et lecture) */
(function (g) {
  const T = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; }
  async function crc32(blob, onp) {
    let c = 0xFFFFFFFF; const S = 4 << 20;
    for (let o = 0; o < blob.size; o += S) {
      const u = new Uint8Array(await blob.slice(o, o + S).arrayBuffer());
      for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ (c >>> 8);
      if (onp) onp(Math.min(blob.size, o + S));
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function dos(d) { return { t: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), d: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() }; }
  // files : [{name, blob}] -> Blob .zip
  async function make(files, onp) {
    const enc = new TextEncoder(), parts = [], cd = [], now = dos(new Date());
    const total = files.reduce((a, f) => a + f.blob.size, 0) || 1; let off = 0, done = 0;
    for (const f of files) {
      const nm = enc.encode(f.name), sz = f.blob.size;
      const crc = await crc32(f.blob, b => onp && onp((done + b) / total)); done += sz;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, now.t, true); h.setUint16(12, now.d, true); h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true);
      h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
      parts.push(h.buffer, nm, f.blob);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, now.t, true); c.setUint16(14, now.d, true); c.setUint32(16, crc, true); c.setUint32(20, sz, true); c.setUint32(24, sz, true);
      c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
      cd.push(c.buffer, nm);
      off += 30 + nm.length + sz;
    }
    if (off > 0xFFFFFFFF) throw Object.assign(new Error('Sauvegarde trop grosse (plus de 4 Go).'), { code: 'too_big' });
    const cdSize = cd.reduce((a, x) => a + x.byteLength, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...cd, e.buffer], { type: 'application/zip' });
  }
  // file (Blob) -> [{name, size, method, blob}]
  async function read(file) {
    const tail = Math.min(file.size, 65557), buf = new DataView(await file.slice(file.size - tail).arrayBuffer());
    let p = -1;
    for (let i = buf.byteLength - 22; i >= 0; i--) if (buf.getUint32(i, true) === 0x06054b50) { p = i; break; }
    if (p < 0) throw Object.assign(new Error('Ce fichier n’est pas un .zip.'), { code: 'not_zip' });
    const n = buf.getUint16(p + 10, true), cdSize = buf.getUint32(p + 12, true), cdOff = buf.getUint32(p + 16, true);
    const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer()), dec = new TextDecoder(), out = [];
    let q = 0;
    for (let k = 0; k < n; k++) {
      if (cd.getUint32(q, true) !== 0x02014b50) throw Object.assign(new Error('Fichier .zip abîmé.'), { code: 'bad_zip' });
      const method = cd.getUint16(q + 10, true), size = cd.getUint32(q + 24, true), nl = cd.getUint16(q + 28, true),
        xl = cd.getUint16(q + 30, true), cl = cd.getUint16(q + 32, true), lo = cd.getUint32(q + 42, true);
      const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + q + 46, nl));
      const lh = new DataView(await file.slice(lo, lo + 30).arrayBuffer());
      const start = lo + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
      out.push({ name, size, method, blob: file.slice(start, start + size) });
      q += 46 + nl + xl + cl;
    }
    return out;
  }
  g.WCSZip = { make, read };
})(window);
