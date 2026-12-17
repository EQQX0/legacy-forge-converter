/* Converts Minecraft Legacy Console Edition worlds between consoles.
 *
 * This file is a JavaScript port of the save-format handling in LegacyEditor
 * (https://github.com/zugebot/LegacyEditor), Copyright (C) 2023-2024 Jerrin Shirks.
 * Ported and modified for Legacy Forge by EQQX2, December 2026.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It comes WITHOUT ANY WARRANTY. See LICENSE.
 */
(() => {
  const PSE = (globalThis.PSE ||= {}), N = PSE.nbt;
  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  const inflate = (b, kind = 'deflate') => pipe(b, new DecompressionStream(kind));
  const deflate = (b, kind = 'deflate') => pipe(b, new CompressionStream(kind));
  const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const join = parts => {
    const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
    let p = 0;
    for (const x of parts) { out.set(x, p); p += x.length; }
    return out;
  };

  const CONSOLES = {
    ps4: { label: 'PS4', little: true, split: true },
    switch: { label: 'Nintendo Switch', little: true, split: true },
    wiiu: { label: 'Wii U', little: false },
    vita: { label: 'PS Vita', little: true },
    rpcs3: { label: 'PS3 (RPCS3 emulator)', little: false, raw: true },
  };

  // Chunk data: a byte of 255 starts a run.
  function rle(a) {
    const o = [];
    for (let i = 0; i < a.length;) {
      const v = a[i];
      let n = 1;
      while (i + n < a.length && a[i + n] === v && n < 256) n++;
      if (v === 255) { o.push(255, n - 1); if (n >= 4) o.push(255); }
      else if (n >= 4) o.push(255, n - 1, v);
      else for (let k = 0; k < n; k++) o.push(v);
      i += n;
    }
    return Uint8Array.from(o);
  }
  function unrle(a, size) {
    const o = new Uint8Array(size);
    let p = 0;
    for (let i = 0; i < a.length && p < size;) {
      const c = a[i++];
      if (c !== 255) { o[p++] = c; continue; }
      const n = a[i++], v = n >= 3 ? a[i++] : 255;
      o.fill(v, p, p + n + 1); p += n + 1;
    }
    return o;
  }
  // Runs of zero bytes. PS4 and Switch allow long runs; the Vita stops at 255.
  function zerosIn(a, size, long) {
    const o = new Uint8Array(size);
    let p = 0;
    for (let i = 0; i < a.length && p < size;) {
      const c = a[i++];
      if (c) { o[p++] = c; continue; }
      let n = a[i++];
      if (!n && long) { n = ((a[i] << 8) | a[i + 1]) + 256; i += 2; }
      p += n;
    }
    return o;
  }
  function zerosOut(a, long) {
    const o = [], most = long ? 65791 : 255;
    for (let i = 0; i < a.length;) {
      if (a[i]) { o.push(a[i++]); continue; }
      let n = 0;
      while (i + n < a.length && !a[i + n] && n < most) n++;
      i += n;
      if (n < 256) o.push(0, n); else o.push(0, 0, (n - 256) >> 8, (n - 256) & 255);
    }
    return Uint8Array.from(o);
  }

  function readListing(b, le) {
    const d = view(b);
    if (b.length < 12) return null;
    const off = d.getUint32(0, le), count = d.getUint32(4, le), oldest = d.getUint16(8, le), latest = d.getUint16(10, le);
    if (latest < 2 || latest > 13 || oldest > latest || off < 12 || count > 32768 || off + count * 144 > b.length) return null;
    const files = [];
    for (let i = 0; i < count; i++) {
      const e = off + i * 144, size = d.getUint32(e + 128, le), at = d.getUint32(e + 132, le);
      if (at + size > b.length) return null;
      let name = '';
      for (let k = 0; k < 64; k++) { const c = d.getUint16(e + k * 2, le); if (!c) break; name += String.fromCharCode(c); }
      files.push({ name, time: d.getBigUint64(e + 136, le), bytes: b.slice(at, at + size) });
    }
    return { versions: [oldest, latest], files };
  }
  function writeListing(versions, files, le) {
    const body = files.reduce((s, f) => s + f.bytes.length, 0);
    const out = new Uint8Array(12 + body + files.length * 144), d = view(out);
    d.setUint32(0, 12 + body, le); d.setUint32(4, files.length, le); d.setUint16(8, versions[0], le); d.setUint16(10, versions[1], le);
    let p = 12, q = 12 + body;
    for (const f of files) {
      if (f.name.length > 63) throw new Error('A file in this world has a name too long to convert: ' + f.name);
      out.set(f.bytes, p);
      for (let k = 0; k < f.name.length; k++) d.setUint16(q + k * 2, f.name.charCodeAt(k), le);
      d.setUint32(q + 128, f.bytes.length, le); d.setUint32(q + 132, p, le); d.setBigUint64(q + 136, BigInt(f.time || 0), le);
      p += f.bytes.length; q += 144;
    }
    return out;
  }

  const REGION = [/^r\.(-?\d+)\.(-?\d+)\.mcr$/, /^DIM-1\/?r\.(-?\d+)\.(-?\d+)\.mcr$/, /^DIM1\/r\.(-?\d+)\.(-?\d+)\.mcr$/], DIMS = [0, -1, 1];
  const OLD_PREFIX = { 0: '', '-1': 'DIM-1', 1: 'DIM1/' };
  const ENTITY_FILE = { 0: 'entities.dat', '-1': 'DIM-1entities.dat', 1: 'DIM1/entities.dat' };
  const SPLIT_NAME = /^GAMEDATA_000([012])([0-9a-f]{2})([0-9a-f]{2})$/i;

  async function readRegion(b, dim, con, chunks, bad) {
    const le = con.little, d = view(b), ps3 = con === CONSOLES.rpcs3, head = ps3 ? 12 : 8;
    for (let i = 0; i < 1024 && i * 4 + 4 <= b.length; i++) {
      const entry = d.getUint32(i * 4, le), p = (entry >>> 8) * 4096;
      if (!(entry & 255) || !p) continue;
      if (p + head > b.length) { bad.n++; continue; }
      const word = d.getUint32(p, le), size = word & 0x0fffffff, plain = d.getUint32(p + 4, le);
      if (!size || !plain) continue;
      try {
        let raw = await inflate(b.subarray(p + head, p + head + size), ps3 ? 'deflate-raw' : 'deflate');
        if (word >>> 31) raw = unrle(raw, plain);
        const v = view(raw), version = v.getUint16(0);
        if (version !== 12 && version !== 13) throw new Error('old');
        const at = version === 13 ? 4 : 2;
        chunks.push({ dim, x: v.getInt32(at), z: v.getInt32(at + 4), time: i * 4 + 4100 <= b.length ? d.getUint32(4096 + i * 4, le) : 0, raw });
      } catch { bad.n++; }
    }
  }
  async function writeRegion(list, con) {
    const le = con.little, ps3 = con === CONSOLES.rpcs3, head = ps3 ? 12 : 8, parts = [];
    let sector = 2;
    for (const [slot, c] of list) {
      const stage = con.split ? c.raw : rle(c.raw);
      let z = await deflate(stage, ps3 ? 'deflate-raw' : 'deflate');
      const n = Math.ceil((z.length + head) / 4096);
      if (n > 255) throw new Error(`The chunk at ${c.x}, ${c.z} is too big to convert.`);
      const s = new Uint8Array(n * 4096), d = view(s);
      d.setUint32(0, (z.length | 0x40000000 | (con.split ? 0 : 0x80000000)) >>> 0, le);
      d.setUint32(4, c.raw.length, le);
      if (ps3) d.setUint32(8, stage.length, le);
      s.set(z, head);
      parts.push({ slot, sector, n, s, time: c.time || 0 }); sector += n;
    }
    const out = new Uint8Array(sector * 4096), d = view(out);
    for (const x of parts) {
      d.setUint32(x.slot * 4, ((x.sector << 8) | x.n) >>> 0, le);
      d.setUint32(4096 + x.slot * 4, x.time, le);
      out.set(x.s, x.sector * 4096);
    }
    return out;
  }

  // The NBT at the end of a chunk: chests, signs, and on the older consoles the mobs.
  function chunkTag(raw) {
    for (let i = raw.length - 4; i > 8; i--) {
      if (raw[i] !== 10 || raw[i + 1] || raw[i + 2]) continue;
      try { const r = N.read(raw.subarray(i)); if (i + r.end === raw.length && r.tag.v.TileEntities) return { at: i, tag: r.tag }; } catch { /* not the start */ }
    }
    return null;
  }
  function withMobs(raw, list) {
    const t = chunkTag(raw);
    if (!t) return null;
    if (list.length) t.tag.v.Entities = N.List(10, list); else delete t.tag.v.Entities;
    return join([raw.subarray(0, t.at), N.write('', t.tag)]);
  }
  // The older consoles only know worlds up to 54 chunks across.
  function fitLevel(f) {
    let r;
    try { r = N.read(f.bytes); } catch { return f; }
    const d = r.tag.v.Data?.v;
    if (!d?.XZSize || d.XZSize.v <= 54) return f;
    d.XZSize = N.I(54);
    if (d.HellScale) d.HellScale = N.I(3);
    return { ...f, bytes: N.write(r.name, r.tag) };
  }
  function readMobs(b, dim, out) {
    const d = view(b);
    let p = 4;
    for (let n = b.length >= 4 ? d.getInt32(0) : 0; n > 0; n--) {
      const r = N.read(b.subarray(p + 8)), root = r.tag.v[''] || r.tag;
      out.push({ dim, x: d.getInt32(p), z: d.getInt32(p + 4), list: root.v.Entities?.v || [] });
      p += 8 + r.end;
    }
  }
  function writeMobs(list) {
    const parts = [new Uint8Array(4)];
    view(parts[0]).setInt32(0, list.length);
    for (const e of list) {
      const at = new Uint8Array(8);
      view(at).setInt32(0, e.x); view(at).setInt32(4, e.z);
      parts.push(at, N.write('', N.C({ Entities: N.List(10, e.list) })));
    }
    return join(parts);
  }

  async function findMain(files) {
    for (const f of files) {
      const b = f.bytes, base = f.path.split(/[/\\]/).pop();
      if (b.length < 16 || /^GAMEDATA_/i.test(base)) continue;
      let l = readListing(b, false);
      if (l) return { console: 'rpcs3', f, l };
      const d = view(b);
      if (d.getUint32(0, true) === 0 && b[8] === 0x78) {
        try {
          l = readListing(await inflate(b.subarray(8)), true);
          if (l) return { console: /\.dat$/i.test(base) ? 'switch' : 'ps4', f, l };
        } catch { /* not this one */ }
      }
      if (d.getUint32(0) === 0 && b[8] === 0x78) {
        try { l = readListing(await inflate(b.subarray(8)), false); if (l) return { console: 'wiiu', f, l }; } catch { /* not this one */ }
      }
      const size = d.getUint32(4, true);
      if (d.getUint32(0, true) === 0 && size > 12 && size < 512 * 1024 * 1024 && /\.bin$/i.test(base)) {
        l = readListing(zerosIn(b.subarray(8), size, false), true);
        if (l) return { console: 'vita', f, l };
      }
    }
    throw new Error('I could not find a Minecraft console world in that. Drop a zip with the decrypted save in it, such as the folder with GAMEDATA.');
  }
  function findThumb(files) {
    for (const f of files) {
      if (!/(^|[/\\])(THUMB|THUMBDATA\.bin)$|\.ext$/i.test(f.path)) continue;
      for (let i = 0; i + 8 < f.bytes.length && i < 1024; i++)
        if (f.bytes[i] === 0x89 && f.bytes[i + 1] === 0x50 && f.bytes[i + 2] === 0x4e && f.bytes[i + 3] === 0x47) return f.bytes.slice(i);
    }
    return null;
  }

  async function read(input) {
    const found = await findMain(input), con = CONSOLES[found.console], bad = { n: 0 };
    const world = { console: found.console, versions: found.l.versions, thumb: findThumb(input), name: '', files: [], chunks: [], entities: [], unreadable: 0 };
    for (const f of found.l.files) {
      const r = REGION.findIndex(re => re.test(f.name));
      const mob = Object.keys(ENTITY_FILE).find(k => ENTITY_FILE[k] === f.name);
      if (r >= 0) { if (!con.split) await readRegion(f.bytes, DIMS[r], con, world.chunks, bad); }
      else if (mob !== undefined) readMobs(f.bytes, +mob, world.entities);
      else world.files.push(f);
    }
    if (con.split) {
      for (const f of input) {
        const m = SPLIT_NAME.exec(f.path.split(/[/\\]/).pop());
        if (!m || f.bytes.length < 4) continue;
        await readRegion(zerosIn(f.bytes.subarray(4), view(f.bytes).getUint32(0, true), true), DIMS[+m[1]], con, world.chunks, bad);
      }
      if (!world.chunks.length) throw new Error('I found the world but not its blocks. Add the GAMEDATA_ files too: on PS4 they are in the folder ending in .1');
    } else {
      // Mobs come out of their chunks here, so every console is handled the same from now on.
      for (const c of world.chunks) {
        const list = chunkTag(c.raw)?.tag.v.Entities?.v;
        if (!list?.length) continue;
        world.entities.push({ dim: c.dim, x: c.x, z: c.z, list });
        c.raw = withMobs(c.raw, []);
      }
    }
    world.unreadable = bad.n;
    return world;
  }

  const stamp = () => new Date().toISOString().replace(/\D/g, '').slice(2, 14);
  function header(world, target) {
    const thumb = world.thumb || new Uint8Array(0), name = (world.name || 'Converted world').slice(0, 100);
    if (target === 'wiiu') {
      const h = new Uint8Array(256), d = view(h);
      for (let i = 0; i < name.length; i++) d.setUint16(i * 2, name.charCodeAt(i));
      return join([h, thumb]);
    }
    if (target === 'switch') {
      const h = new Uint8Array(520), d = view(h);
      for (let i = 0; i < name.length; i++) d.setUint16(i * 4, name.charCodeAt(i), true);
      d.setBigUint64(512, BigInt(Math.floor(Date.now() / 1000)), true);
      return join([h, thumb]);
    }
    return thumb;
  }
  const crcs = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc32 = b => { let c = ~0; for (const x of b) c = crcs[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  function paramSfo(folder, name) {
    const enc = new TextEncoder(), text = (s, max) => ({ fmt: 0x0204, b: enc.encode(s + '\0'), max });
    const int = n => { const b = new Uint8Array(4); view(b).setUint32(0, n, true); return { fmt: 0x0404, b, max: 4 }; };
    const keys = {
      '*GAMEDATA': int(0), '*ICON0.PNG': int(0), '*METADATA': int(1), '*THUMB': int(0),
      ACCOUNT_ID: { fmt: 0x0004, b: enc.encode('0'.repeat(16)), max: 16 }, ATTRIBUTE: int(0), CATEGORY: text('SD', 4), DETAIL: text(' ', 1024),
      PARAMS: { fmt: 0x0004, b: new Uint8Array(1024), max: 1024 }, PARAMS2: { fmt: 0x0004, b: new Uint8Array(12), max: 12 }, PARENTAL_LEVEL: int(0),
      RPCS3_BLIST: text('ICON0.PNG/METADATA/THUMB/GAMEDATA', 64), SAVEDATA_DIRECTORY: text(folder, 64), SAVEDATA_LIST_PARAM: text('0', 8),
      SUB_TITLE: text(name, 128), TITLE: text('Minecraft: PlayStation®3 Edition', 128),
    };
    const names = Object.keys(keys), keyTable = enc.encode(names.join('\0') + '\0');
    const keyAt = 20 + names.length * 16, dataAt = keyAt + Math.ceil(keyTable.length / 4) * 4;
    const out = new Uint8Array(dataAt + names.reduce((s, k) => s + keys[k].max, 0)), d = view(out);
    out.set([0, 0x50, 0x53, 0x46]); d.setUint32(4, 0x101, true); d.setUint32(8, keyAt, true); d.setUint32(12, dataAt, true); d.setUint32(16, names.length, true);
    out.set(keyTable, keyAt);
    let k = 0, p = 0;
    names.forEach((n, i) => {
      const e = keys[n], at = 20 + i * 16, b = e.b.subarray(0, e.max);
      d.setUint16(at, k, true); d.setUint16(at + 2, e.fmt, true); d.setUint32(at + 4, b.length, true); d.setUint32(at + 8, e.max, true); d.setUint32(at + 12, p, true);
      out.set(b, dataAt + p);
      k += enc.encode(n).length + 1; p += e.max;
    });
    return out;
  }

  // Files named after accounts on the source console mean nothing on another one.
  const isPlayer = name => name.startsWith('players/') || (!name.includes('/') && !/^(level\.dat|.*\.mcr|.*entities\.dat|.*\.grf)$/.test(name));
  const DROP = { chunks: 0, players: 0 };

  async function write(world, target, progress = () => {}) {
    const con = CONSOLES[target], dropped = { ...DROP }, same = !world.console || world.console === target;
    let files = world.files;
    if (world.console && !same) {
      dropped.players = files.filter(f => isPlayer(f.name)).length;
      files = files.filter(f => !isPlayer(f.name) && f.name !== 'data/largeMapDataMappings.dat' && !f.name.endsWith('.grf'));
    } else files = [...files];
    if (!con.split) files = files.map(f => (f.name === 'level.dat' ? fitLevel(f) : f));
    const mobs = new Map(world.entities.map(e => [`${e.dim}:${e.x}:${e.z}`, e]));
    const regions = new Map();
    for (const c of world.chunks) {
      // The older consoles hold 54 by 54 chunks around the middle of the world.
      if (!con.split && (c.x < -27 || c.x > 26 || c.z < -27 || c.z > 26)) { dropped.chunks++; continue; }
      const bits = con.split ? 4 : 5, rx = c.x >> bits, rz = c.z >> bits, mask = (1 << bits) - 1;
      const name = con.split
        ? 'GAMEDATA_000' + DIMS.indexOf(c.dim) + [rx, rz].map(n => (n & 255).toString(16).padStart(2, '0')).join('')
        : `${OLD_PREFIX[c.dim]}r.${rx}.${rz}.mcr`;
      let raw = c.raw;
      const here = mobs.get(`${c.dim}:${c.x}:${c.z}`);
      if (!con.split && here?.list.length) raw = withMobs(raw, here.list) || raw;
      if (!regions.has(name)) regions.set(name, []);
      regions.get(name).push([(c.x & mask) + (c.z & mask) * 32, { ...c, raw }]);
    }
    const external = [], now = BigInt(Date.now());
    let done = 0;
    for (const [name, list] of regions) {
      list.sort((a, b) => a[0] - b[0]);
      const bytes = await writeRegion(list, con);
      if (con.split) {
        const packed = zerosOut(bytes, true), size = new Uint8Array(4);
        view(size).setUint32(0, bytes.length, true);
        external.push({ path: name, bytes: join([size, packed]) });
      } else files.push({ name, time: now, bytes });
      progress(++done / regions.size);
    }
    if (con.split) for (const dim of DIMS)
      files.push({ name: ENTITY_FILE[dim], time: now, bytes: writeMobs(world.entities.filter(e => e.dim === dim)) });

    const listing = writeListing(world.versions, files, con.little), head = new Uint8Array(8), h = view(head);
    const at = stamp(), thumb = header(world, target);
    let out;
    if (target === 'ps4' || target === 'switch') {
      h.setUint32(4, listing.length, true);
      const main = join([head, await deflate(listing)]);
      out = target === 'ps4'
        ? [{ path: 'GAMEDATA', bytes: main }, { path: 'THUMB', bytes: thumb }, ...external]
        : [{ path: at + '.dat', bytes: main }, { path: at + '.ext', bytes: thumb }, ...external.map(f => ({ path: `${at}.sub/${f.path}`, bytes: f.bytes }))];
    } else if (target === 'wiiu') {
      h.setUint32(4, listing.length);
      out = [{ path: at, bytes: join([head, await deflate(listing)]) }, { path: at + '.ext', bytes: thumb }];
    } else if (target === 'vita') {
      h.setUint32(4, listing.length, true);
      const dir = `PCSE00491--${at}/`;
      out = [{ path: dir + 'GAMEDATA.bin', bytes: join([head, zerosOut(listing, false)]) }, { path: dir + 'THUMBDATA.bin', bytes: thumb }];
    } else {
      const folder = 'BLUS31426--' + at, meta = new Uint8Array(20), m = view(meta);
      [3, listing.length, thumb.length, crc32(listing), crc32(thumb)].forEach((v, i) => m.setUint32(i * 4, v));
      out = [['GAMEDATA', listing], ['THUMB', thumb], ['ICON0.PNG', thumb], ['METADATA', meta], ['PARAM.SFO', paramSfo(folder, world.name || 'Converted world')]]
        .map(([n, bytes]) => ({ path: `${folder}/${n}`, bytes }));
    }
    return { files: out, dropped };
  }

  PSE.lce = { read, write, rle, unrle, consoles: CONSOLES };
})();
