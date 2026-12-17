// IAQ guest gate (function node "IAQ guest gate", Flow 1). Added 2026-12-16.
// Sits between the guest page (uibuilder "IAQ guest page", url iaqg) and "IAQ settings & commands".
// Nothing a guest sends reaches the controller except through here. Rules:
//   - manual demands: capped at 5 min. If a longer demand is already running on that target, it is left alone.
//   - cancel: only a demand a guest started (matched by its start time).
//   - dehumidification settings (rh/dp/mix): applied, then put back to the pre-guest values 5 min after the
//     guest's last change to that group ("System (guest revert)" in the activity log).
//   - min vent and filter commands: refused (view-only for guests).
// Also runs on a 10 s tick (inject, topic 'tick') to do due reverts, and sends {topic:'iaq/guest'} to the guest
// page with the pending reverts so the page can show countdowns. Pending reverts survive a restart (FILE).
// Output 1 -> "IAQ settings & commands". Output 2 -> guest uibuilder node. Libs: fs.
// "who": from the internet, the email from the Cloudflare Access login, verified on connect by the uibuilder
// connection guard (configs/pi/uibuilder/sioMiddleware.js) and shared through global 'iaqGuests', plus the name
// the guest typed. On the home network: the typed name, else the IP (msg._uib).
const IAQ_DIR = (env.get('HOME') || '/home/pi') + '/.node-red/iaq/';   // the Node-RED user's home (2026-12-17)
const FILE = IAQ_DIR + 'guest.json', CAP = 5, REVERT_MS = 5 * 60000;
const now = Date.now();
let G = context.get('G');
if (!G) { try { G = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { G = {}; } G.reverts = G.reverts || {}; G.started = G.started || {}; context.set('G', G); }
const save = () => { try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(G)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { node.warn('guest save: ' + e.message); } };
const IAQ = flow.get('IAQ') || { settings: {}, manual: {} };
const clone = o => JSON.parse(JSON.stringify(o));
const notice = extra => ({ topic: 'iaq/guest', payload: Object.assign({ reverts: Object.entries(G.reverts).map(([g, r]) => ({ group: g, due: r.due, to: r.orig })), now }, extra || {}) });
const out = [];

if (msg.topic === 'tick') {
    let changed = false;
    for (const g of Object.keys(G.reverts)) {
        const r = G.reverts[g];
        if (r.due > now) continue;
        out.push({ payload: { cmd: 'settings', [g]: r.orig, who: 'System (guest revert)' }, via: 'guest' });
        delete G.reverts[g]; changed = true;
    }
    for (const t of Object.keys(G.started)) { const m = IAQ.manual && IAQ.manual[t]; if (!m || Math.abs(m.at - G.started[t]) > 5000 || !(m.until > now)) { delete G.started[t]; changed = true; } }
    if (changed) save();
    node.status({ text: Object.keys(G.reverts).length + ' revert(s) pending' });
    return [out.length ? out : null, notice()];
}

const c = msg.payload || {}, u = msg._uib || {};
const name = typeof c.who === 'string' ? c.who.replace(/[^\w .'()&-]/g, '').trim().slice(0, 40) : '';
const ip = String(u.ip || '').replace(/^::ffff:/, '');
const gm = global.get('iaqGuests'), login = gm && u._socketId ? gm.get(u._socketId) : null;   // verified Cloudflare Access login
const who = 'Guest: ' + (login ? (name ? name + ' <' + login.email + '>' : login.email) : (name || ip || 'unknown'));
const fwd = p => ({ payload: Object.assign(p, { who }), _uib: msg._uib, via: 'guest' });
const refuse = text => [null, Object.assign(notice({ refused: text }), { _socketId: u._socketId })];

if (c.cmd === 'manual') {
    const cur = IAQ.manual && IAQ.manual[c.target];
    if (cur && cur.until > now + CAP * 60000) return refuse('A longer manual demand is already running on that; it was left as is.');
    const min = Math.min(CAP, Math.max(1, Math.round(Number(c.minutes) || CAP)));
    G.started[c.target] = now; save();   // the settings node stamps its own at = Date.now(); matched within 5 s
    return [fwd({ cmd: 'manual', target: c.target, minutes: min }), notice()];
}
if (c.cmd === 'cancel') {
    const cur = IAQ.manual && IAQ.manual[c.target], st = G.started[c.target];
    if (!cur || !st || Math.abs(cur.at - st) > 5000) return refuse('Guests can only cancel a demand a guest started.');
    delete G.started[c.target]; save();
    return [fwd({ cmd: 'cancel', target: c.target }), notice()];
}
if (c.cmd === 'settings') {
    const p = { cmd: 'settings' };
    for (const g of ['rh', 'dp', 'mix']) {
        if (!c[g] || typeof c[g] !== 'object') continue;
        if (!G.reverts[g]) G.reverts[g] = { orig: clone((IAQ.settings || {})[g] || {}) };
        G.reverts[g].due = now + REVERT_MS;
        p[g] = c[g];
    }
    save();
    return [fwd(p), notice()];
}
return refuse(c.cmd === 'minvent' ? 'Ventilation settings are view-only for guests.' : c.cmd === 'filter' ? 'Filter records are view-only for guests.' : 'Not available to guests.');
