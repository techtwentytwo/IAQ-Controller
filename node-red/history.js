// IAQ runtime history API (function node between http-in GET /iaqapi/history and http-response).
// Added 2026-12-16. Query: ?k=rl.erv,rl.vent&from=<ms>&to=<ms>  (max 6 keys, max 400 days).
// Returns {from, to, series:{k:{initial, events:[[t,v],...]}}}; initial = last value before 'from'
// (searched up to 13 months back), null if never seen. Reads the logger's monthly JSONL files.
// Libs: fs.
const IAQ_DIR = (env.get('HOME') || '/home/pi') + '/.node-red/iaq/';   // the Node-RED user's home (2026-12-17)
const DIR = IAQ_DIR + 'events/';
const q = (msg.req && msg.req.query) || {};
// ?activity=1&from=<ms>&to=<ms>: the Activity tab. Page actions (activity-YYYY-MM.jsonl, written by the settings
// and filters nodes) merged with wired calls starting/ending (in.* keys from the equipment log), newest first,
// at most 1000 entries. Added 2026-12-16. Also served at /iaqgapi/history for the guest page (guest entries only).
if (q.activity) {
    const to = Number(q.to) || Date.now(), from = Number(q.from) || to - 7 * 86400000;
    if (!(from < to) || to - from > 400 * 86400000) { msg.statusCode = 400; msg.payload = { error: 'bad query' }; return msg; }
    const ADIR = IAQ_DIR + 'activity/', WIRED = /^in\.(z[1-6]|all|dcv|dehum)$/;
    const mk = d => d.getFullYear() * 12 + d.getMonth(), ym = m => Math.floor(m / 12) + '-' + String(m % 12 + 1).padStart(2, '0');
    const lines = f => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch (e) { return []; } };
    const out = [];
    for (let m = mk(new Date(from)); m <= mk(new Date(to)); m++) {
        for (const l of lines(ADIR + 'activity-' + ym(m) + '.jsonl')) { try { const o = JSON.parse(l); if (o.t >= from && o.t <= to) out.push(o); } catch (e) { } }
        for (const l of lines(DIR + 'events-' + ym(m) + '.jsonl')) {
            try { const o = JSON.parse(l); if (!o.boot && WIRED.test(o.k) && o.t >= from && o.t <= to) out.push({ t: o.t, who: 'Wired input', via: 'wired', type: 'wired', target: o.k.slice(3), on: !!o.v }); } catch (e) { }
        }
    }
    // the guest page (GET /iaqgapi/history) sees guest entries and guest reverts only, never the household's
    const guest = /^\/iaqgapi\//.test((msg.req && (msg.req.originalUrl || msg.req.url)) || '');
    if (guest) for (let i = out.length - 1; i >= 0; i--) if (out[i].via !== 'guest') out.splice(i, 1);
    out.sort((a, b) => b.t - a.t);
    msg.statusCode = 200; msg.headers = { 'Cache-Control': 'no-store' };
    msg.payload = { from, to, entries: out.slice(0, 1000), more: out.length > 1000 };
    return msg;
}
const keys = String(q.k || '').split(',').filter(k => /^[a-z0-9.]{2,20}$/i.test(k)).slice(0, 6);
const to = Number(q.to) || Date.now(), from = Number(q.from);
if (!keys.length || !(from < to) || to - from > 400 * 86400000) { msg.statusCode = 400; msg.payload = { error: 'bad query' }; return msg; }
const mkey = d => d.getFullYear() * 12 + d.getMonth();
const fname = m => DIR + 'events-' + Math.floor(m / 12) + '-' + String(m % 12 + 1).padStart(2, '0') + '.jsonl';
function read(m) {
    let txt; try { txt = fs.readFileSync(fname(m), 'utf8'); } catch (e) { return []; }
    const ev = [];
    for (const line of txt.split('\n')) {
        if (!line) continue;
        try { const o = JSON.parse(line); if (keys.includes(o.k)) ev.push(o); } catch (e) { }
    }
    return ev;
}
const series = {}; keys.forEach(k => series[k] = { initial: null, events: [] });
const m0 = mkey(new Date(from)), m1 = mkey(new Date(to));
for (let m = m0; m <= m1; m++) {
    for (const o of read(m)) {
        if (o.t < from) series[o.k].initial = o.v;
        else if (o.t <= to) series[o.k].events.push([o.t, o.v]);
    }
}
for (let m = m0 - 1; m >= m0 - 13 && keys.some(k => series[k].initial === null); m--) {
    const ev = read(m);
    for (const k of keys) if (series[k].initial === null) {
        for (let i = ev.length - 1; i >= 0; i--) if (ev[i].k === k) { series[k].initial = ev[i].v; break; }
    }
}
msg.statusCode = 200;
msg.headers = { 'Cache-Control': 'no-store' };
msg.payload = { from, to, series };
return msg;
