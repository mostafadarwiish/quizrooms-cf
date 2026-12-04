import geo from './6-geo.json';
import science from './7-science.json';
import living from './8-living.json';
import nature from './9-nature.json';
import history from './10-history.json';
import art from './11-art.json';
import MEDB from './12-med.json';
import INDEX from './3-index.html';
import APPJS from './4-app.txt';
import CSS from './5-style.txt';
const MAX_PLAYERS = 10;
const CATS = { all: 'كل المجالات', science: 'طب وعلوم', living: 'كائنات حية', geo: 'جغرافيا', nature: 'طبيعة', history: 'تاريخ', art: 'فن وترفيه', med: 'تخصصات طبية' };
const SUBS = { mix: 'Mix', anatomy: 'Anatomy', physiology: 'Physiology', pathology: 'Pathology', pharmacology: 'Pharmacology', microbiology: 'Microbiology', biochemistry: 'Biochemistry', cardiology: 'Cardiology', neurology: 'Neurology', pediatrics: 'Pediatrics', internal: 'Internal Medicine', surgery: 'General Surgery', obgyn: 'Obstetrics & Gynecology', psychiatry: 'Psychiatry', dermatology: 'Dermatology', orthopedics: 'Orthopedics', ent: 'ENT (Otolaryngology)', radiology: 'Radiology', anesthesia: 'Anesthesia', immunology: 'Immunology', emergency: 'Emergency Medicine' };
const BANK = { geo, science, living, nature, history, art };
const MED = MEDB;
const rint = n => { const b = new Uint32Array(1); const lim = Math.floor(4294967296 / n) * n; do { crypto.getRandomValues(b); } while (b[0] >= lim); return b[0] % n; };
const rhex = () => { const b = new Uint8Array(8); crypto.getRandomValues(b); return [...b].map(x => x.toString(16).padStart(2, '0')).join(''); };
const rooms = new Map();
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  for (;;) {
    let c = ''; for (let i = 0; i < 5; i++) c += ALPHA[rint(ALPHA.length)];
    if (!rooms.has(c)) return c;
  }
}
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rint(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
const cleanName = s => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);

function cleanSubs(s) { const a = (Array.isArray(s) ? s : []).filter((x, i, arr) => SUBS[x] && arr.indexOf(x) === i); if (!a.length || a.includes('mix')) return ['mix']; return a.slice(0, 5); }
function pickQuestions(cat, diff, n, subs) {
  let pool = [];
  if (cat === 'med') {
    const sl = cleanSubs(subs).filter(k => k === 'mix' || (MED[k] && MED[k].length));
    const specs = sl[0] !== 'mix' && sl.length ? sl : Object.keys(MED).filter(k => MED[k].length);
    for (const c of specs) {
      let p = MED[c].filter(q => q.d === diff);
      if (p.length < 50) p = MED[c];
      p = shuffle(p.slice()).slice(0, specs.length === 1 ? n : Math.ceil(n / specs.length) + 2);
      pool = pool.concat(p);
    }
  } else {
    const cats = cat === 'all' ? Object.keys(BANK) : [cat];
    for (const c of cats) {
      let p = BANK[c].filter(q => q.d === diff);
      if (p.length < 50) p = BANK[c];
      p = shuffle(p.slice()).slice(0, cat === 'all' ? Math.ceil(n / cats.length) + 2 : n);
      pool = pool.concat(p);
    }
  }
  pool = shuffle(pool);
  const seenQ = new Set(); pool = pool.filter(q => !seenQ.has(q.q) && seenQ.add(q.q)).slice(0, n);
  return pool.map(q => {
    const correct = q.c[0];
    const ch = shuffle(q.c.slice());
    return { q: q.q, ch, a: ch.indexOf(correct) };
  });
}

function pub(room) {
  return {
    code: room.code, cat: room.cat, catName: CATS[room.cat], subs: room.subs, subName: room.cat === 'med' ? room.subs.map(x => SUBS[x]).join(' + ') : '', diff: room.diff, n: room.n, time: room.time,
    state: room.state, host: room.host,
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, score: p.score, online: !!p.ws, ready: p.ready }))
  };
}
function bcast(room, o) { for (const p of room.players.values()) send(p.ws, o); }
function bcastState(room) { bcast(room, { t: 'room', room: pub(room) }); }

function startQuestion(room) {
  const q = room.qs[room.i];
  room.state = 'question';
  room.qStart = Date.now();
  room.answers = new Map();
  for (const p of room.players.values()) p.last = null;
  bcastState(room);
  bcast(room, { t: 'q', i: room.i, total: room.qs.length, q: q.q, ch: q.ch, time: room.time, left: room.time * 1000 });
  clearTimeout(room.timer);
  room.timer = setTimeout(() => reveal(room), room.time * 1000 + 300);
}
function reveal(room) {
  if (room.state !== 'question') return;
  clearTimeout(room.timer);
  room.state = 'reveal';
  const q = room.qs[room.i];
  const res = {};
  for (const p of room.players.values()) {
    const a = room.answers.get(p.id);
    let gain = 0;
    if (a && a.k === q.a) gain = 500 + Math.round(500 * Math.max(0, 1 - a.ms / (room.time * 1000)));
    p.score += gain;
    res[p.id] = { k: a ? a.k : -1, gain };
  }
  bcastState(room);
  bcast(room, { t: 'reveal', a: q.a, res, last: room.i === room.qs.length - 1 });
  room.timer = setTimeout(() => next(room), 5000);
}
function next(room) {
  if (room.state !== 'reveal') return;
  room.i++;
  if (room.i >= room.qs.length) {
    room.state = 'done'; bcastState(room);
    bcast(room, { t: 'done', board: [...room.players.values()].sort((a, b) => b.score - a.score).map(p => ({ id: p.id, name: p.name, score: p.score })) });
    return;
  }
  startQuestion(room);
}
function removePlayer(room, id) {
  const p = room.players.get(id); if (!p) return;
  room.players.delete(id);
  if (!room.players.size) { clearTimeout(room.timer); rooms.delete(room.code); return; }
  if (room.host === id) room.host = [...room.players.values()].find(x => x.ws)?.id || [...room.players.keys()][0];
  bcastState(room);
  bcast(room, { t: 'sys', text: p.name + ' غادر الغرفة' });
  if (room.state === 'question' && [...room.players.values()].every(x => room.answers.has(x.id) || !x.ws)) reveal(room);
}

function onConn(ws) {
  ws.pid = null; ws.room = null; ws.rl = { n: 0, t: Date.now() };
  ws.addEventListener('message', ev => { const raw = ev.data;
    const now = Date.now();
    if (now - ws.rl.t > 5000) ws.rl = { n: 0, t: now };
    if (++ws.rl.n > 40) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    const room = ws.room;
    switch (m.t) {
      case 'create': {
        if (ws.room) return;
        const name = cleanName(m.name); if (!name) return send(ws, { t: 'err', text: 'اكتب اسمك الأول' });
        if (!CATS[m.cat]) return;
        if (rooms.size > 2000) return send(ws, { t: 'err', text: 'السيرفر مزدحم، جرب بعد شوية' });
        const diff = m.diff === 'h' ? 'h' : 'e';
        const n = [5, 10, 15, 20, 30].includes(m.n) ? m.n : 10;
        const time = [10, 15, 20, 30].includes(m.time) ? m.time : 20;
        const code = newCode();
        const id = rhex();
        const r = { code, cat: m.cat, subs: cleanSubs(m.subs), diff, n, time, state: 'lobby', players: new Map(), host: id, qs: [], i: 0, answers: new Map(), chat: [] };
        r.players.set(id, { id, name, score: 0, ws });
        rooms.set(code, r);
        ws.pid = id; ws.room = r;
        send(ws, { t: 'joined', id, code, token: id + '.' + code });
        bcastState(r);
        break;
      }
      case 'join': {
        if (ws.room) return;
        const name = cleanName(m.name); if (!name) return send(ws, { t: 'err', text: 'اكتب اسمك الأول' });
        const r = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!r) return send(ws, { t: 'err', text: 'الكود ده مش موجود' });
        if (r.state !== 'lobby') return send(ws, { t: 'err', text: 'اللعبة بدأت بالفعل' });
        if (r.players.size >= MAX_PLAYERS) return send(ws, { t: 'err', text: 'الغرفة مكتملة (10 لاعبين)' });
        if ([...r.players.values()].some(p => p.name === name)) return send(ws, { t: 'err', text: 'الاسم ده مستخدم في الغرفة' });
        const id = rhex();
        r.players.set(id, { id, name, score: 0, ws });
        ws.pid = id; ws.room = r;
        send(ws, { t: 'joined', id, code: r.code, token: id + '.' + r.code });
        send(ws, { t: 'chathist', msgs: r.chat });
        bcastState(r);
        bcast(r, { t: 'sys', text: name + ' انضم للغرفة' });
        break;
      }
      case 'resume': {
        const [id, code] = String(m.token || '').split('.');
        const r = rooms.get(code); const p = r && r.players.get(id);
        if (!p) return send(ws, { t: 'gone' });
        if (p.ws && p.ws !== ws) { p.ws.room = null; try { p.ws.close(); } catch {} }
        p.ws = ws; ws.pid = id; ws.room = r;
        send(ws, { t: 'joined', id, code, token: m.token });
        send(ws, { t: 'chathist', msgs: r.chat });
        bcastState(r);
        if (r.state === 'question') {
          const q = r.qs[r.i];
          send(ws, { t: 'q', i: r.i, total: r.qs.length, q: q.q, ch: q.ch, time: r.time, left: Math.max(0, r.qStart + r.time * 1000 - Date.now()), answered: r.answers.has(id) ? r.answers.get(id).k : -1 });
        } else if (r.state === 'reveal') {
          const q = r.qs[r.i];
          send(ws, { t: 'q', i: r.i, total: r.qs.length, q: q.q, ch: q.ch, time: r.time, left: 0, answered: r.answers.has(id) ? r.answers.get(id).k : -1 });
          const res = {}; for (const pl of r.players.values()) { const a = r.answers.get(pl.id); res[pl.id] = { k: a ? a.k : -1, gain: 0 }; }
          send(ws, { t: 'reveal', a: q.a, res, last: r.i === r.qs.length - 1 });
        } else if (r.state === 'done') {
          send(ws, { t: 'done', board: [...r.players.values()].sort((a, b) => b.score - a.score).map(x => ({ id: x.id, name: x.name, score: x.score })) });
        }
        break;
      }
      case 'start': {
        if (!room || room.host !== ws.pid || room.state !== 'lobby') return;
        if (room.players.size < 2 && !m.solo) return send(ws, { t: 'err', text: 'محتاج لاعبين اتنين على الأقل (أو ابدأ لوحدك للتجربة)' });
        room.qs = pickQuestions(room.cat, room.diff, room.n, room.subs);
        if (!room.qs.length) return send(ws, { t: 'err', text: 'مفيش أسئلة في المجال ده' });
        room.i = 0;
        bcast(room, { t: 'sys', text: 'المضيف بدأ اللعبة!' });
        startQuestion(room);
        break;
      }
      case 'answer': {
        if (!room || room.state !== 'question' || room.answers.has(ws.pid)) return;
        const q = room.qs[room.i]; const k = m.k | 0;
        if (k < 0 || k >= q.ch.length) return;
        const ms = Date.now() - room.qStart;
        if (ms > room.time * 1000 + 400) return;
        room.answers.set(ws.pid, { k, ms });
        send(ws, { t: 'ack', k });
        bcast(room, { t: 'answered', count: room.answers.size, id: ws.pid });
        if ([...room.players.values()].every(x => room.answers.has(x.id) || !x.ws)) reveal(room);
        break;
      }
      case 'skip': {
        if (room && room.host === ws.pid && room.state === 'reveal') next(room);
        break;
      }
      case 'again': {
        if (!room || room.host !== ws.pid || room.state !== 'done') return;
        room.state = 'lobby'; room.i = 0; room.qs = [];
        for (const p of room.players.values()) p.score = 0;
        bcastState(room); bcast(room, { t: 'lobby' });
        break;
      }
      case 'settings': {
        if (!room || room.host !== ws.pid || room.state !== 'lobby') return;
        if (CATS[m.cat]) room.cat = m.cat;
        if (m.subs) room.subs = cleanSubs(m.subs);
        if (m.diff === 'e' || m.diff === 'h') room.diff = m.diff;
        if ([5, 10, 15, 20, 30].includes(m.n)) room.n = m.n;
        if ([10, 15, 20, 30].includes(m.time)) room.time = m.time;
        bcastState(room);
        break;
      }
      case 'kick': {
        if (!room || room.host !== ws.pid || room.state !== 'lobby' || m.id === ws.pid) return;
        const p = room.players.get(m.id); if (!p) return;
        send(p.ws, { t: 'kicked' }); if (p.ws) p.ws.room = null;
        removePlayer(room, m.id);
        break;
      }
      case 'chat': {
        if (!room) return;
        const p = room.players.get(ws.pid); if (!p) return;
        const text = String(m.text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200);
        if (!text) return;
        if (now - (p.lastChat || 0) < 700) return;
        p.lastChat = now;
        const msg = { id: p.id, name: p.name, text, ts: now };
        room.chat.push(msg); if (room.chat.length > 60) room.chat.shift();
        bcast(room, { t: 'chat', ...msg });
        break;
      }
      case 'leave': {
        if (!room) return;
        const r = room; ws.room = null;
        removePlayer(r, ws.pid); ws.pid = null;
        send(ws, { t: 'left' });
        break;
      }
    }
  });
  ws.addEventListener('close', () => {
    const r = ws.room; if (!r) return;
    const p = r.players.get(ws.pid); if (!p || p.ws !== ws) return;
    p.ws = null;
    if (r.state === 'lobby') {
      // grace period for reconnect
      setTimeout(() => { const q = r.players.get(p.id); if (q && !q.ws && rooms.has(r.code)) removePlayer(r, p.id); }, 30000);
    } else {
      setTimeout(() => { const q = r.players.get(p.id); if (q && !q.ws && rooms.has(r.code) && ![...r.players.values()].some(x => x.ws)) { clearTimeout(r.timer); rooms.delete(r.code); } }, 120000);
      if (r.host === p.id) { const nh = [...r.players.values()].find(x => x.ws); if (nh) r.host = nh.id; }
      if (r.state === 'question' && [...r.players.values()].every(x => r.answers.has(x.id) || !x.ws)) reveal(r);
    }
    bcastState(r);
  });
}

export class Hub {
  constructor(state, env) { this.state = state; }
  async fetch(req) {
    const pair = new WebSocketPair();
    const server = pair[1];
    server.accept();
    onConn(server);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
}
const H = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' };
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.headers.get('Upgrade') === 'websocket') {
      return env.HUB.get(env.HUB.idFromName('main')).fetch(req);
    }
    const p = url.pathname;
    if (p === '/health') return new Response('ok');
    if (p === '/api/info') {
      const counts = {};
      for (const k in BANK) counts[k] = { e: BANK[k].filter(x => x.d === 'e').length, h: BANK[k].filter(x => x.d === 'h').length };
      counts.med = {}; for (const k in MED) counts.med[k] = { e: MED[k].filter(x => x.d === 'e').length, h: MED[k].filter(x => x.d === 'h').length };
      return Response.json({ cats: CATS, subs: SUBS, counts });
    }
    if (p === '/app.js') return new Response(APPJS, { headers: { ...H, 'content-type': 'text/javascript; charset=utf-8' } });
    if (p === '/style.css') return new Response(CSS, { headers: { ...H, 'content-type': 'text/css; charset=utf-8' } });
    if (p === '/' || p === '/index.html') return new Response(INDEX, { headers: H });
    return new Response('not found', { status: 404 });
  }
};
