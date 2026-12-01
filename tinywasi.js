// tinywasi.js — minimal in-memory WASI (preview1) for running CDP command-line
// programs inside a Web Worker. Only implements what the CDP binaries import.
// Written for this app; no external dependencies.

const ERR = { SUCCESS: 0, BADF: 8, INVAL: 28, NOENT: 44, EXIST: 20, ISDIR: 31, NOSYS: 52 };
const FT = { CHAR: 2, DIR: 3, FILE: 4 };
const ALL_RIGHTS = 0x1fffffffn;

export class MemFS {
  constructor() { this.files = new Map(); } // name -> { data: Uint8Array, size: number }
  norm(p) { return p.replace(/^\.\//, '').replace(/^\/+/, ''); }
  write(name, bytes) { this.files.set(this.norm(name), { data: bytes.slice(), size: bytes.length }); }
  read(name) { const f = this.files.get(this.norm(name)); return f ? f.data.subarray(0, f.size) : null; }
  has(name) { return this.files.has(this.norm(name)); }
  remove(name) { return this.files.delete(this.norm(name)); }
  ensure(f, cap) {
    if (cap <= f.data.length) return;
    let n = Math.max(cap, f.data.length * 2, 65536);
    const d = new Uint8Array(n); d.set(f.data.subarray(0, f.size)); f.data = d;
  }
}

class Exit { constructor(code) { this.code = code; } }

export function runWasi(module, fs, args, onOutput) {
  let mem;
  const view = () => new DataView(mem.buffer);
  const u8 = () => new Uint8Array(mem.buffer);
  const dec = new TextDecoder(), enc = new TextEncoder();
  const str = (p, l) => dec.decode(u8().slice(p, p + l));
  // fds: 0,1,2 stdio; 3 = preopened "." dir; 4+ files
  const fds = new Map([[0, { kind: 'stdio' }], [1, { kind: 'stdio' }], [2, { kind: 'stdio' }], [3, { kind: 'dir' }]]);
  let nextFd = 4;
  const argBytes = args.map(a => enc.encode(a + '\0'));

  const wasi = {
    args_sizes_get(cPtr, sPtr) { const v = view(); v.setUint32(cPtr, argBytes.length, true); v.setUint32(sPtr, argBytes.reduce((s, b) => s + b.length, 0), true); return 0; },
    args_get(argvPtr, bufPtr) { const v = view(), m = u8(); for (const b of argBytes) { v.setUint32(argvPtr, bufPtr, true); argvPtr += 4; m.set(b, bufPtr); bufPtr += b.length; } return 0; },
    environ_sizes_get(cPtr, sPtr) { const v = view(); v.setUint32(cPtr, 0, true); v.setUint32(sPtr, 0, true); return 0; },
    environ_get() { return 0; },
    clock_time_get(id, prec, ptr) { view().setBigUint64(ptr, BigInt(Math.round(performance.now() * 1e6)), true); return 0; },
    proc_exit(code) { throw new Exit(code); },
    fd_prestat_get(fd, ptr) { if (fd !== 3) return ERR.BADF; const v = view(); v.setUint8(ptr, 0); v.setUint32(ptr + 4, 1, true); return 0; },
    fd_prestat_dir_name(fd, p, l) { if (fd !== 3) return ERR.BADF; u8()[p] = 46; return 0; },
    fd_fdstat_get(fd, ptr) {
      const f = fds.get(fd); if (!f) return ERR.BADF; const v = view();
      v.setUint8(ptr, f.kind === 'stdio' ? FT.CHAR : f.kind === 'dir' ? FT.DIR : FT.FILE);
      v.setUint16(ptr + 2, 0, true); v.setBigUint64(ptr + 8, ALL_RIGHTS, true); v.setBigUint64(ptr + 16, ALL_RIGHTS, true); return 0;
    },
    fd_fdstat_set_flags() { return 0; },
    path_open(dirfd, dirflags, pPtr, pLen, oflags, rb, ri, fdflags, outPtr) {
      const name = fs.norm(str(pPtr, pLen));
      if (name === '' || name === '.') { const fd = nextFd++; fds.set(fd, { kind: 'dir' }); view().setUint32(outPtr, fd, true); return 0; }
      let f = fs.files.get(name);
      if (!f) { if (!(oflags & 1)) return ERR.NOENT; f = { data: new Uint8Array(65536), size: 0 }; fs.files.set(name, f); }
      else if ((oflags & 1) && (oflags & 4)) return ERR.EXIST;
      if (oflags & 8) f.size = 0;
      const fd = nextFd++; fds.set(fd, { kind: 'file', f, pos: 0, append: !!(fdflags & 1) });
      view().setUint32(outPtr, fd, true); return 0;
    },
    fd_close(fd) { return fds.delete(fd) ? 0 : ERR.BADF; },
    fd_read(fd, iovs, n, outPtr) {
      const h = fds.get(fd); if (!h) return ERR.BADF;
      const v = view(), m = u8(); let total = 0;
      if (h.kind !== 'file') { v.setUint32(outPtr, 0, true); return 0; }
      for (let i = 0; i < n; i++) {
        const b = v.getUint32(iovs + i * 8, true), l = v.getUint32(iovs + i * 8 + 4, true);
        const k = Math.max(0, Math.min(l, h.f.size - h.pos)); m.set(h.f.data.subarray(h.pos, h.pos + k), b);
        h.pos += k; total += k; if (k < l) break;
      }
      v.setUint32(outPtr, total, true); return 0;
    },
    fd_write(fd, iovs, n, outPtr) {
      const h = fds.get(fd); if (!h) return ERR.BADF;
      const v = view(), m = u8(); let total = 0;
      for (let i = 0; i < n; i++) {
        const b = v.getUint32(iovs + i * 8, true), l = v.getUint32(iovs + i * 8 + 4, true);
        if (h.kind === 'stdio') { onOutput && onOutput(dec.decode(m.slice(b, b + l)), fd); }
        else if (h.kind === 'file') {
          if (h.append) h.pos = h.f.size;
          fs.ensure(h.f, h.pos + l); h.f.data.set(m.subarray(b, b + l), h.pos);
          h.pos += l; if (h.pos > h.f.size) h.f.size = h.pos;
        }
        total += l;
      }
      v.setUint32(outPtr, total, true); return 0;
    },
    fd_seek(fd, off, whence, outPtr) {
      const h = fds.get(fd); if (!h || h.kind !== 'file') return ERR.BADF;
      off = Number(off); let p = whence === 0 ? off : whence === 1 ? h.pos + off : h.f.size + off;
      if (p < 0) return ERR.INVAL; h.pos = p; view().setBigUint64(outPtr, BigInt(p), true); return 0;
    },
    fd_tell(fd, outPtr) { const h = fds.get(fd); if (!h || h.kind !== 'file') return ERR.BADF; view().setBigUint64(outPtr, BigInt(h.pos), true); return 0; },
    fd_filestat_set_size(fd, size) {
      const h = fds.get(fd); if (!h || h.kind !== 'file') return ERR.BADF;
      size = Number(size); fs.ensure(h.f, size); if (size > h.f.size) h.f.data.fill(0, h.f.size, size); h.f.size = size; return 0;
    },
    path_filestat_get(fd, flags, pPtr, pLen, buf) {
      const name = fs.norm(str(pPtr, pLen)); const v = view();
      for (let i = 0; i < 64; i += 8) v.setBigUint64(buf + i, 0n, true);
      if (name === '' || name === '.') { v.setUint8(buf + 16, FT.DIR); return 0; }
      const f = fs.files.get(name); if (!f) return ERR.NOENT;
      v.setUint8(buf + 16, FT.FILE); v.setBigUint64(buf + 24, 1n, true); v.setBigUint64(buf + 32, BigInt(f.size), true); return 0;
    },
    fd_filestat_get(fd, buf) {
      const h = fds.get(fd); if (!h) return ERR.BADF; const v = view();
      for (let i = 0; i < 64; i += 8) v.setBigUint64(buf + i, 0n, true);
      v.setUint8(buf + 16, h.kind === 'file' ? FT.FILE : h.kind === 'dir' ? FT.DIR : FT.CHAR);
      if (h.kind === 'file') { v.setBigUint64(buf + 24, 1n, true); v.setBigUint64(buf + 32, BigInt(h.f.size), true); }
      return 0;
    },
    fd_readdir(fd, buf, len, cookie, outPtr) { view().setUint32(outPtr, 0, true); return 0; },
    random_get(ptr, len) { const m = u8(); for (let o = 0; o < len; o += 65536) crypto.getRandomValues(m.subarray(ptr + o, ptr + Math.min(len, o + 65536))); return 0; },
    sched_yield() { return 0; },
    fd_sync() { return 0; },
    fd_datasync() { return 0; },
    poll_oneoff() { return ERR.NOSYS; },
    path_unlink_file(fd, pPtr, pLen) { return fs.remove(str(pPtr, pLen)) ? 0 : ERR.NOENT; },
    path_remove_directory() { return ERR.NOENT; },
  };

  // anything not implemented above answers "not supported" instead of failing to load
  for (const imp of WebAssembly.Module.imports(module))
    if (imp.module === 'wasi_snapshot_preview1' && !wasi[imp.name]) wasi[imp.name] = () => ERR.NOSYS;
  const instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi });
  mem = instance.exports.memory;
  try { instance.exports._start(); return 0; }
  catch (e) { if (e instanceof Exit) return e.code; throw e; }
}
