// IAQ filters (function node "IAQ filters", Flow 1). Added 2026-12-16.
// Sits between "IAQ state" and the uibuilder node: every state msg (1 s) it adds airflow through each
// filter (runtime x estimated CFM, in cubic feet) and attaches msg.payload.filters for the pages.
// Also takes page commands from uibuilder port 1: {cmd:'filter', id:'oa'|'ea'|'dh', action:'check'|'replace', soil:1|2|3}
// Life model:
//   - until a filter has one fully logged cycle: due = 60 days after install
//   - after a logged replacement (soil 1 light / 2 moderate / 3 heavy) the cycle's air volume, scaled by
//     1.3 / 1.0 / 0.75, becomes the target volume (blended 50/50 with the previous target). Life remaining
//     = (target - volume so far) / average daily volume. The first cycle after logging started is not
//     learned from (the filter's real start date is unknown).
//   - "checked, not soiled yet" sets life remaining to exactly 30 days from now (Joel, 2026-12-16), stored as
//     f.checkDue so it does not change the learned target. Cleared by the next replacement.
// State persisted to FILE (every 5 min + on each command). Libs: fs.
const FILE = '/home/joel/.node-red/iaq/filters.json';
const DAY = 86400000, DEFAULT_DAYS = 60, CHECK_DAYS = 30, TWO_SPEED = false;
const SPECS = {
    oa: { name: 'Outdoor air', cabinet: 'Aprilaire 1410', media: 'Aprilaire 416', merv: 16, size: '16x25x4', where: 'Outdoor air duct, before the ERV' },
    ea: { name: 'Exhaust air', cabinet: 'Aprilaire 1410', media: 'Aprilaire 413', merv: 13, size: '16x25x4', where: 'Exhaust air upstream of the ERV (keeps the core clean)' },
    dh: { name: 'Dehum return', cabinet: 'Aprilaire 1210', media: 'Aprilaire 216', merv: 16, size: '20x25x4', where: 'Dehumidifier return plenum, house air only (ERV air is already filtered)' },
};
const SOIL = { 1: 1.3, 2: 1.0, 3: 0.75 };
const now = Date.now();
let F = context.get('F');
if (!F) {
    try { F = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { F = {}; }
    for (const id in SPECS) if (!F[id]) F[id] = { since: now, vol: 0, extDays: 0, target: null, known: false, lastRate: null, log: [] };
    context.set('F', F);
}
// --- activity log (2026-12-16): who asked for what, read by the Activity tab (history API ?activity=1) ---
// One JSON line per action in ~/.node-red/iaq/activity/activity-YYYY-MM.jsonl:
//   {t, who, ip, via, type, target?, minutes?, action?, soil?, changes?:[[field, before, after], ...]}
// who = the device name set in Settings > Display on that device (sent as payload.who), else "Device <ip>".
// ip comes from uibuilder (msg._uib, "Include msg._uib" on). The local page has no login, so this names a device, not a person.
const ACT_DIR = '/home/joel/.node-red/iaq/activity/';
function act(e) {
    try {
        const d = new Date(e.t);
        fs.mkdirSync(ACT_DIR, { recursive: true });
        fs.appendFileSync(ACT_DIR + 'activity-' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '.jsonl', JSON.stringify(e) + '\n');
    } catch (err) { node.warn('activity log: ' + err.message); }
}
function whoOf(m) {
    const c = m.payload || {}, u = m._uib || {};
    const name = typeof c.who === 'string' ? c.who.replace(/[^\w .'()&:-]/g, '').trim().slice(0, 40) : '';
    const ip = String(u.ip || '').replace(/^::ffff:/, '');
    return { who: name || (ip ? 'Device ' + ip : 'Unknown device'), ip, via: 'page' };
}
function save() { try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(F)); fs.renameSync(FILE + '.tmp', FILE); context.set('saved', now); } catch (e) { node.warn('filters save: ' + e.message); } }

// --- commands from the page ---
if (msg.topic === 'iaq/cmd' || (msg.payload && msg.payload.cmd)) {
    const c = msg.payload || {};
    if (c.cmd !== 'filter' || !SPECS[c.id]) return null;
    const f = F[c.id], days = (now - f.since) / DAY;
    const rate = days >= 1 ? f.vol / days : f.lastRate;
    if (c.action === 'check') {
        f.checkDue = now + CHECK_DAYS * DAY;
        f.log.push({ t: now, type: 'check', days: +days.toFixed(1), vol: Math.round(f.vol) });
    } else if (c.action === 'replace' && SOIL[c.soil]) {
        let learned = null;
        if (f.known && f.vol > 0) {
            const implied = f.vol * SOIL[c.soil];
            learned = f.target === null ? Math.round(implied) : Math.round(0.5 * f.target + 0.5 * implied);
            f.target = learned;
            if (days >= 1) f.lastRate = f.vol / days;
        }
        f.log.push({ t: now, type: 'replace', soil: c.soil, days: +days.toFixed(1), vol: Math.round(f.vol), learned });
        Object.assign(f, { since: now, vol: 0, extDays: 0, known: true, checkDue: null });
    } else return null;
    act({ t: now, ...whoOf(msg), type: 'filter', target: c.id, action: c.action, soil: c.action === 'replace' ? c.soil : undefined });
    if (f.log.length > 200) f.log = f.log.slice(-200);
    save();
    node.status({ text: `${c.id} ${c.action} ${new Date(now).toLocaleString()}` });
    return null;
}

// --- state tick: integrate airflow ---
const s = msg.payload;
if (!s || !s.relays) return msg;
const R = s.relays;
const erv = R.erv.on ? ((TWO_SPEED && !R.vent.on) ? 90 : 180) : 0;
const mixFlow = erv ? (R.esa.on && R.mix.on ? erv / 2 : (!R.esa.on && R.mix.on ? erv : 0)) : 0;
const dh = ((R.dehum.on || R.blower.on) && R.dsa.on) ? Math.max(0, 400 - mixFlow) : 0;
const cfm = { oa: erv, ea: erv, dh };
const last = context.get('last') || now;
const dtMin = Math.min(5000, Math.max(0, now - last)) / 60000;
context.set('last', now);
const out = {};
for (const id in SPECS) {
    const f = F[id];
    f.vol += cfm[id] * dtMin;
    const days = (now - f.since) / DAY;
    const rate = days >= 1 ? f.vol / days : f.lastRate;
    let remaining, basis;
    if (f.checkDue) { remaining = (f.checkDue - now) / DAY; basis = 'checked'; }
    else if (f.target !== null && rate) { remaining = (f.target - f.vol) / rate; basis = 'learned'; }
    else { remaining = DEFAULT_DAYS + f.extDays - days; basis = 'default'; }
    out[id] = Object.assign({}, SPECS[id], {
        since: f.since, days: +days.toFixed(2), vol: Math.round(f.vol), cfm: cfm[id], remaining: +remaining.toFixed(1),
        dueAt: Math.round(now + remaining * DAY), basis, target: f.target, extDays: f.extDays, known: f.known,
        avgCfm: days > 0 ? Math.round(f.vol / (days * 1440)) : null, log: f.log.slice(-60),
    });
}
if (now - (context.get('saved') || 0) > 5 * 60000) save();
s.filters = out;
return msg;
