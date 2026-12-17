/* Reading and writing the zips the converter takes and gives. Part of the Legacy Forge converter, GPLv3, see LICENSE.txt. */
(() => {
  const PSE = (globalThis.PSE ||= {});
  async function read(b) {
    const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let end = b.length - 22;
    while (end >= 0 && d.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('That is not a zip. Put your decrypted save in a .zip and pick that.');
    const out = [];
    let p = d.getUint32(end + 16, true);
    for (let n = d.getUint16(end + 10, true); n > 0; n--) {
      if (p + 46 > b.length || d.getUint32(p, true) !== 0x02014b50) throw new Error('That zip is damaged. Make it again.');
      const len = d.getUint16(p + 28, true), path = new TextDecoder().decode(b.subarray(p + 46, p + 46 + len));
      const at = d.getUint32(p + 42, true), size = d.getUint32(p + 20, true), method = d.getUint16(p + 10, true);
      if (d.getUint16(p + 8, true) & 1) throw new Error('That zip has a password on it. Pick one without a password.');
      p += 46 + len + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
      if (path.endsWith('/')) continue;
      const start = at + 30 + d.getUint16(at + 26, true) + d.getUint16(at + 28, true), raw = b.subarray(start, start + size);
      try {
        out.push({ path, bytes: method === 0 ? raw.slice() : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) });
      } catch { throw new Error('That zip is damaged. Make it again.'); }
    }
    return out;
  }
  const crcs = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc32 = b => { let c = ~0; for (const x of b) c = crcs[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  // Files are stored as they are: save files are already compressed.
  function make(files) {
    const parts = [], central = [];
    let at = 0;
    for (const f of files) {
      const name = new TextEncoder().encode(f.path), local = new Uint8Array(30 + name.length), c = new Uint8Array(46 + name.length);
      const l = new DataView(local.buffer), d = new DataView(c.buffer), crc = crc32(f.bytes);
      l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(12, 0x21, true);
      l.setUint32(14, crc, true); l.setUint32(18, f.bytes.length, true); l.setUint32(22, f.bytes.length, true);
      l.setUint16(26, name.length, true); local.set(name, 30);
      d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(14, 0x21, true);
      d.setUint32(16, crc, true); d.setUint32(20, f.bytes.length, true); d.setUint32(24, f.bytes.length, true);
      d.setUint16(28, name.length, true); d.setUint32(42, at, true); c.set(name, 46);
      parts.push(local, f.bytes); central.push(c);
      at += local.length + f.bytes.length;
    }
    const size = central.reduce((s, c) => s + c.length, 0), end = new Uint8Array(22), e = new DataView(end.buffer);
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, size, true); e.setUint32(16, at, true);
    const all = [...parts, ...central, end], out = new Uint8Array(at + size + 22);
    let p = 0;
    for (const x of all) { out.set(x, p); p += x.length; }
    return out;
  }
  PSE.lcezip = { read, make };
})();
