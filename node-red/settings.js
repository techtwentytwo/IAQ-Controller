// IAQ settings & commands (function node, Flow 1). Added 2026-12-16.
// Holds setpoints, the mixing toggle and manual demands in flow 'IAQ', persisted to FILE so a
// Node-RED restart keeps them (manual demands store absolute end times).
// Inputs: topic 'load' (inject once at start) or a command from the status page (uibuilder port 1):
// Also from Home Assistant via the "IAQ API" node (msg.via 'ha', who 'Home Assistant'), 2026-12-17.
//   {cmd:'manual', target:'z1'..'z6'|'exh'|'vent'|'comp'|'blower', minutes:1-1440}
//   {cmd:'cancel', target}
//   {cmd:'settings', rh:{on,sp,db}, dp:{on,sp,db}, mix:{on,start,stop,minRun,afterComp}}
//   {cmd:'minvent', useCalc, override, floor, bedrooms, ervCfm, bd:{on, cfm50, wsf, h, aext}}
// Min vent: sets flow MinVentMin (minutes of ERV runtime per 60-min period, read by the existing
// 'set MinVentSec...' node). ASHRAE 62.2-2019: Qtot = 0.03*floor + 7.5*(bedrooms+1); with blower door,
// Qinf = 0.052*CFM50*wsf*(H/8.2)^0.4 and Qfan = Qtot - Qinf*Aext (balanced ERV, phi = 1).
// minutes = ceil(60*Qfan/ervCfm), limited to 1..60. Applied on load only if a min vent setting was saved
// (otherwise the existing 'set MinVentMin to 15' start-up inject stays in charge).
// Libs: fs, path (function node "Setup" tab).
const IAQ_DIR = (env.get('HOME') || '/home/pi') + '/.node-red/iaq/';   // the Node-RED user's home (2026-12-17)
const FILE = IAQ_DIR + 'settings.json';
// --- activity log (2026-12-16): who asked for what, read by the Activity tab (history API ?activity=1) ---
// One JSON line per action in ~/.node-red/iaq/activity/activity-YYYY-MM.jsonl:
//   {t, who, ip, via, type, target?, minutes?, action?, soil?, changes?:[[field, before, after], ...]}
// who = the device name set in Settings > Display on that device (sent as payload.who), else "Device <ip>".
// ip comes from uibuilder (msg._uib, "Include msg._uib" on). The local page has no login, so this names a device, not a person.
const ACT_DIR = IAQ_DIR + 'activity/';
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
    return { who: name || (ip ? 'Device ' + ip : 'Unknown device'), ip, via: m.via === 'guest' ? 'guest' : m.via === 'ha' ? 'ha' : 'page' };   // 'ha' = Home Assistant (IAQ API node, 2026-12-17)
}

const DEF = { settings: { rh: { on: true, sp: 55, db: 2 }, dp: { on: false, sp: 55, db: 1 },
    mix: { on: false, start: 4, stop: 2, minRun: 10, afterComp: 15 } }, manual: {} };
const TARGETS = ['z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'exh', 'vent', 'comp', 'blower'];
const LIM = { rh: { sp: [30, 70], db: [1, 10] }, dp: { sp: [35, 70], db: [0.5, 5] },
    mix: { start: [1, 15], stop: [0, 14], minRun: [0, 60], afterComp: [0, 60] } };
const MV = { floor: [300, 20000, 1], bedrooms: [0, 12, 1], ervCfm: [70, 220, 1], override: [1, 60, 1] };
const BD = { cfm50: [100, 10000, 1], wsf: [0.1, 1, 0.01], h: [8, 60, 0.5], aext: [0.1, 1, 0.01] };
// 62.2-2025 Section 4.1.4 filtration credit (from Addendum a to 62.2-2022): Qtot x 0.8 on days when
// MERV 13+ recirculating filters reach every bedroom + living area and PRF = 1 + 8.8 x FADRa >= 2.1,
// FADRa = 0.85 x (recirc CFM x daily fan runtime fraction) / floor area.
const FC = { tons: [0.5, 50, 0.25], cfmPerTon: [200, 500, 1], cfm: [100, 20000, 1], runtimePct: [1, 100, 1] };
function fcCalc(m) {
    const f = m.fc;
    if (!f || !f.on) return { applies: false };
    const recirc = f.mode === 'tons' ? f.tons * f.cfmPerTon : f.cfm;
    const fadr = 0.85 * recirc * (f.runtimePct / 100) / m.floor;
    const prf = 1 + 8.8 * fadr;
    const needPct = Math.ceil(100 * ((2.1 - 1) / 8.8) * m.floor / (0.85 * recirc));
    return { applies: !!(f.merv13 && f.coverage && prf >= 2.1), recirc, fadr, prf, needPct };
}
function okNum(v, [lo, hi, st]) { return typeof v === 'number' && isFinite(v) && v >= lo && v <= hi && (st !== 1 || Number.isInteger(v)); }
function mvCalc(m) {
    const qtot0 = 0.03 * m.floor + 7.5 * (m.bedrooms + 1);
    const fc = fcCalc(m);
    const qtot = fc.applies ? qtot0 * 0.8 : qtot0;
    const qinf = m.bd && m.bd.on ? 0.052 * m.bd.cfm50 * m.bd.wsf * Math.pow(m.bd.h / 8.2, 0.4) : 0;
    const qfan = Math.max(0, qtot - qinf * (m.bd && m.bd.on ? m.bd.aext : 0));
    const raw = Math.ceil(60 * qfan / m.ervCfm);
    return { qtot: Math.round(qtot), qinf: Math.round(qinf), qfan: Math.round(qfan), minutes: Math.min(60, Math.max(1, raw)), over: qfan > m.ervCfm };
}
function mvApply(m) { const v = m.useCalc ? mvCalc(m).minutes : m.override; if (okNum(v, [1, 60, 1])) flow.set('MinVentMin', v); return v; }
const clone = o => JSON.parse(JSON.stringify(o));
const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
function merge(j) {
    const o = clone(DEF);
    if (j && j.settings) for (const k of ['rh', 'dp', 'mix']) Object.assign(o.settings[k], j.settings[k] || {});
    if (j && j.settings && j.settings.minvent) o.settings.minvent = j.settings.minvent;
    if (j && j.manual) o.manual = j.manual;
    return o;
}
function save(o) {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE + '.tmp', JSON.stringify(o, null, 1));
    fs.renameSync(FILE + '.tmp', FILE);
}
let IAQ = flow.get('IAQ');
if (msg.topic === 'load' || !IAQ) {
    try { IAQ = merge(JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch (e) { IAQ = clone(DEF); }
    flow.set('IAQ', IAQ);
    if (msg.topic === 'load') { if (IAQ.settings.minvent) mvApply(IAQ.settings.minvent); return null; }
}
const c = msg.payload || {};
const now = Date.now();
const W = whoOf(msg);
// flatten {a:{b:1}} -> [['a.b',1]] for before/after diffs
function flat(o, p, out) { for (const k in o) { const v = o[k], q = p ? p + '.' + k : k; if (v && typeof v === 'object' && !Array.isArray(v)) flat(v, q, out); else out[q] = v; } return out; }
function diff(a, b) { const A = flat(a || {}, '', {}), B = flat(b || {}, '', {}), r = [];
    for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) { const x = A[k] === undefined ? null : A[k], y = B[k] === undefined ? null : B[k]; if (x !== y) r.push([k, x, y]); }
    return r; }
const before = clone(IAQ.settings);
for (const k in IAQ.manual) if (!(IAQ.manual[k].until > now)) delete IAQ.manual[k];
if (c.cmd === 'manual' && TARGETS.includes(c.target)) {
    const min = clamp(Math.round(Number(c.minutes) || 0), [1, 1440]);
    IAQ.manual[c.target] = { until: now + min * 60000, minutes: min, at: now };
    act({ t: now, ...W, type: 'manual', target: c.target, minutes: min });
} else if (c.cmd === 'cancel' && TARGETS.includes(c.target)) {
    if (IAQ.manual[c.target]) act({ t: now, ...W, type: 'cancel', target: c.target, left: Math.round((IAQ.manual[c.target].until - now) / 60000) });
    delete IAQ.manual[c.target];
} else if (c.cmd === 'settings') {
    for (const g of ['rh', 'dp', 'mix']) {
        if (!c[g] || typeof c[g] !== 'object') continue;
        const cur = IAQ.settings[g];
        if (typeof c[g].on === 'boolean') cur.on = c[g].on;
        for (const f in LIM[g]) if (typeof c[g][f] === 'number' && isFinite(c[g][f])) cur[f] = clamp(c[g][f], LIM[g][f]);
    }
    // RH and DP control may not both be off (2026-12-18). Applies to every source: UI, guest UI, Home Assistant.
    // A request that would turn off the last one keeps the previous on/off state; if neither was on, RH turns on.
    const S = IAQ.settings;
    if (!S.rh.on && !S.dp.on) {
        S.rh.on = before.rh.on; S.dp.on = before.dp.on;
        if (!S.rh.on && !S.dp.on) S.rh.on = true;
        node.warn('settings: RH and DP cannot both be off; kept RH ' + (S.rh.on ? 'on' : 'off') + ', DP ' + (S.dp.on ? 'on' : 'off'));
    }
    const m = IAQ.settings.mix;
    if (m.stop >= m.start) m.stop = Math.max(0, m.start - 0.5);
    const ch = diff({ rh: before.rh, dp: before.dp, mix: before.mix }, { rh: IAQ.settings.rh, dp: IAQ.settings.dp, mix: IAQ.settings.mix });
    if (ch.length) act({ t: now, ...W, type: 'settings', changes: ch });
} else if (c.cmd === 'minvent') {
    const m = { useCalc: c.useCalc === true, override: c.override, floor: c.floor, bedrooms: c.bedrooms, ervCfm: c.ervCfm,
        bd: { on: !!(c.bd && c.bd.on), cfm50: c.bd && c.bd.cfm50, wsf: c.bd && c.bd.wsf, h: c.bd && c.bd.h, aext: c.bd && c.bd.aext },
        fc: { on: !!(c.fc && c.fc.on), mode: c.fc && c.fc.mode === 'cfm' ? 'cfm' : 'tons', tons: c.fc && c.fc.tons, cfmPerTon: c.fc && c.fc.cfmPerTon,
            cfm: c.fc && c.fc.cfm, runtimePct: c.fc && c.fc.runtimePct, merv13: !!(c.fc && c.fc.merv13), coverage: !!(c.fc && c.fc.coverage) } };
    const bad = [];
    // calculation inputs are required only when the calculated value is used; override only when it isn't
    for (const k of ['floor', 'bedrooms', 'ervCfm']) if (!okNum(m[k], MV[k])) { if (m.useCalc) bad.push(k); else m[k] = null; }
    if (!m.useCalc && !okNum(m.override, MV.override)) bad.push('override');
    if (m.bd.on) for (const k in BD) if (!okNum(m.bd[k], BD[k])) { if (m.useCalc) bad.push('bd.' + k); else m.bd[k] = null; }
    if (m.fc.on) {
        const need = m.fc.mode === 'tons' ? ['tons', 'cfmPerTon', 'runtimePct'] : ['cfm', 'runtimePct'];
        for (const k of need) if (!okNum(m.fc[k], FC[k])) { if (m.useCalc) bad.push('fc.' + k); else m.fc[k] = null; }
    }
    if (bad.length) { node.warn('minvent rejected: ' + bad.join(',')); node.status({ fill: 'red', text: 'minvent rejected ' + bad.join(',') }); return null; }
    if (m.useCalc && !okNum(m.override, MV.override)) m.override = null;
    const ch = diff(before.minvent, m);
    IAQ.settings.minvent = m;
    const was = flow.get('MinVentMin'), v = mvApply(m);
    if (ch.length || was !== v) act({ t: now, ...W, type: 'minvent', minutes: v, wasMinutes: was, changes: ch });
} else return null;
flow.set('IAQ', IAQ);
save(IAQ);
node.status({ text: (c.cmd || '') + ' ' + (c.target || '') + ' ' + new Date(now).toLocaleTimeString() });
return null;
