(() => {
  const PSE = (globalThis.PSE ||= {});
  const dec = new TextDecoder(), enc = new TextEncoder();
  function read(b) {
    const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let p = 0;
    const need = n => { if (n < 0 || p + n > b.length) throw new Error('NBT data is cut short'); };
    const u8 = () => { need(1); return b[p++]; };
    const num = (get, n) => { need(n); const v = d[get](p); p += n; return v; };
    const str = () => { const n = num('getUint16', 2); need(n); const s = dec.decode(b.subarray(p, p + n)); p += n; return s; };
    function val(t) {
      switch (t) {
        case 1: return { t, v: num('getInt8', 1) };
        case 2: return { t, v: num('getInt16', 2) };
        case 3: return { t, v: num('getInt32', 4) };
        case 4: return { t, v: num('getBigInt64', 8) };
        case 5: return { t, v: num('getFloat32', 4) };
        case 6: return { t, v: num('getFloat64', 8) };
        case 7: { const n = num('getInt32', 4); need(n); const v = b.slice(p, p + n); p += n; return { t, v }; }
        case 8: return { t, v: str() };
        case 9: { const it = u8(), n = num('getInt32', 4), v = []; for (let i = 0; i < n; i++) v.push(val(it)); return { t, it, v }; }
        case 10: { const v = {}; for (let k; (k = u8()); ) { const name = str(); v[name] = val(k); } return { t, v }; }
        case 11: { const n = num('getInt32', 4), v = []; for (let i = 0; i < n; i++) v.push(num('getInt32', 4)); return { t, v }; }
        case 12: { const n = num('getInt32', 4), v = []; for (let i = 0; i < n; i++) v.push(num('getBigInt64', 8)); return { t, v }; }
        default: throw new Error('Unknown NBT tag ' + t + ' at byte ' + p);
      }
    }
    const t = u8(), name = str(), tag = val(t);
    return { name, tag, end: p };
  }
  function write(name, tag) {
    let buf = new Uint8Array(4096), d = new DataView(buf.buffer), p = 0;
    const room = n => {
      if (p + n <= buf.length) return;
      const nb = new Uint8Array(Math.max(buf.length * 2, p + n)); nb.set(buf); buf = nb; d = new DataView(buf.buffer);
    };
    const num = (set, n, v) => { room(n); d[set](p, v); p += n; };
    const raw = x => { room(x.length); buf.set(x, p); p += x.length; };
    const str = s => { const x = enc.encode(s); num('setUint16', 2, x.length); raw(x); };
    function val(g) {
      const v = g.v;
      switch (g.t) {
        case 1: return num('setInt8', 1, v);
        case 2: return num('setInt16', 2, v);
        case 3: return num('setInt32', 4, v);
        case 4: return num('setBigInt64', 8, BigInt(v));
        case 5: return num('setFloat32', 4, v);
        case 6: return num('setFloat64', 8, v);
        case 7: num('setInt32', 4, v.length); return raw(v);
        case 8: return str(v);
        case 9: num('setUint8', 1, g.it); num('setInt32', 4, v.length); return v.forEach(val);
        case 10: for (const k in v) { num('setUint8', 1, v[k].t); str(k); val(v[k]); } return num('setUint8', 1, 0);
        case 11: num('setInt32', 4, v.length); return v.forEach(x => num('setInt32', 4, x));
        case 12: num('setInt32', 4, v.length); return v.forEach(x => num('setBigInt64', 8, x));
      }
    }
    num('setUint8', 1, tag.t); str(name); val(tag);
    return buf.slice(0, p);
  }
  const clamp = (lo, hi) => x => Math.min(hi, Math.max(lo, Math.round(Number(x) || 0)));
  const cb = clamp(-128, 127), cs = clamp(-32768, 32767), ci = clamp(-2147483648, 2147483647);
  PSE.nbt = {
    read, write,
    B: x => ({ t: 1, v: cb(x) }), S: x => ({ t: 2, v: cs(x) }), I: x => ({ t: 3, v: ci(x) }),
    L: x => ({ t: 4, v: BigInt(x) }), F: x => ({ t: 5, v: +x }), D: x => ({ t: 6, v: +x }),
    Str: x => ({ t: 8, v: String(x) }), C: v => ({ t: 10, v }),
    List: (it, v) => ({ t: 9, it, v }),
  };
})();
