import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const DIR = process.env.DOCS_DIR || path.join(os.homedir(), 'Documents', 'LocalDocs');
const PORT = +process.env.PORT || 5170;
fs.mkdirSync(DIR, { recursive: true });

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const safeId = (s) => /^[\w-]{1,64}$/.test(s) ? s : null;
const file = (id) => path.join(DIR, id + '.json');
const VDIR = path.join(DIR, '.versions');
const snap = (id, force) => {
  if (!fs.existsSync(file(id))) return null;
  const d = path.join(VDIR, id); fs.mkdirSync(d, { recursive: true });
  const all = fs.readdirSync(d).sort();
  if (!force && all.length && Date.now() - parseInt(all[all.length - 1]) < 5 * 60e3) return null;
  const name = Date.now() + '.json'; fs.copyFileSync(file(id), path.join(d, name));
  all.push(name); while (all.length > 60) fs.rmSync(path.join(d, all.shift()), { force: true });
  return name;
};
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const readBody = (req) => new Promise((ok, no) => { const c = []; let n = 0; req.on('data', (d) => { n += d.length; if (n > 50e6) { no(new Error('big')); req.destroy(); } else c.push(d); }); req.on('end', () => ok(Buffer.concat(c).toString())); });

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const v = url.pathname.match(/^\/api\/versions\/([\w-]+)(?:\/(\d+))?$/);
    if (v && safeId(v[1])) {
      const d = path.join(VDIR, v[1]);
      if (!v[2] && req.method === 'GET') return send(res, 200, fs.existsSync(d) ? fs.readdirSync(d).sort().reverse().map((f) => { const j = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); return { ts: parseInt(f), title: j.title, size: j.html.length }; }) : []);
      if (!v[2] && req.method === 'POST') { snap(v[1], true); return send(res, 200, { ok: true }); }
      if (v[2] && req.method === 'GET') { const f = path.join(d, v[2] + '.json'); return fs.existsSync(f) ? send(res, 200, fs.readFileSync(f)) : send(res, 404, { error: 'not found' }); }
    }
    const m = url.pathname.match(/^\/api\/docs(?:\/([\w-]+))?$/);
    if (m) {
      const id = m[1] && safeId(m[1]);
      if (!m[1] && req.method === 'GET') {
        const list = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => {
          const d = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
          const txt = String(d.html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
          return { id: d.id, title: d.title, updated: d.updated, preview: txt.slice(0, 240), words: txt ? txt.split(' ').length : 0, driveId: d.driveId || null };
        }).sort((a, b) => b.updated - a.updated);
        return send(res, 200, list);
      }
      if (!id) return send(res, 400, { error: 'bad id' });
      if (req.method === 'GET') return fs.existsSync(file(id)) ? send(res, 200, fs.readFileSync(file(id))) : send(res, 404, { error: 'not found' });
      if (req.method === 'PUT') {
        const d = JSON.parse(await readBody(req));
        const doc = { id, title: String(d.title || 'Без названия'), html: String(d.html || ''), updated: Date.now(), driveId: d.driveId || null, meta: d.meta && typeof d.meta === 'object' ? d.meta : {} };
        snap(id, false);
        fs.writeFileSync(file(id), JSON.stringify(doc));
        return send(res, 200, { ok: true, updated: doc.updated });
      }
      if (req.method === 'DELETE') { fs.rmSync(file(id), { force: true }); fs.rmSync(path.join(VDIR, id), { recursive: true, force: true }); return send(res, 200, { ok: true }); }
    }
    let p = url.pathname === '/' ? '/index.html' : url.pathname;
    const f = path.join(root, 'dist', path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (f.startsWith(path.join(root, 'dist')) && fs.existsSync(f) && fs.statSync(f).isFile())
      return send(res, 200, fs.readFileSync(f), types[path.extname(f)] || 'application/octet-stream');
    send(res, 404, 'not found', 'text/plain');
  } catch (e) { send(res, 500, { error: String(e.message || e) }); }
}).listen(PORT, '127.0.0.1', () => console.log(`LocalDocs: http://localhost:${PORT}  (файлы: ${DIR})`));
