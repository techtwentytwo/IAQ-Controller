// IAQ state collector (function node "IAQ state", Flow 1). Read-only toward equipment.
// Trigger: 1 s inject -> read all inputs (16inpind ch 0) -> stash -> read all relays (16relindrd
// relay 0) -> this node -> uibuilder "iaq" (status page, msg.topic 'iaq/state').
// Also the runtime history logger: every on/off change is appended to
// LOGDIR/events-YYYY-MM.jsonl as {t, k, v} ({boot:1} = first sight after a Node-RED start).
// Times: est:true = state was already set at start, so the real start is earlier.
// Pending times are estimates (300 s zone run-on, 30 s lockout, 3 s damper delay).
// Site settings (2026-12-17): reads site.js (the one site settings file, in the uibuilder src folder) once a
// minute and shares it as global 'iaqSite' for the other nodes. Zone count = site zones (max 6: the arbiter drives relays 1-6).
// Libs: fs.  Updated 2026-12-16 (6 zones, relay 15 blower, manual demands, setpoints, history).
const IAQ_DIR = (env.get('HOME') || '/home/pi') + '/.node-red/iaq/';   // the Node-RED user's home (2026-12-17)
const LOGDIR = IAQ_DIR + 'events/';
const now = Date.now();
function loadSite() {
    let s = global.get('iaqSite');
    if (s && now - s._at < 60000) return s;
    const H = env.get('HOME') || '/home/pi';
    for (const p of [H + '/.node-red/projects/IAQ_Controller/uibuilder/iaq/src/site.js', H + '/.node-red/uibuilder/iaq/src/site.js']) {
        try { const t = fs.readFileSync(p, 'utf8'); const n = JSON.parse(t.slice(t.indexOf('{', t.indexOf('window.SITE')), t.lastIndexOf('}') + 1)); n._at = now; global.set('iaqSite', n); return n; }
        catch (e) { }
    }
    if (s) { s._at = now; return s; }
    node.warn('site.js not found or not valid JSON; using 6 zones');
    s = { zones: [1, 2, 3, 4, 5, 6], _at: now }; global.set('iaqSite', s); return s;
}
const SITE = loadSite(), NZ = Math.min(6, (SITE.zones || []).length || 6);   // arbiter drives zones 1-6
const inp = msg.inp, rel = msg.payload;
const bit = (v, i) => ((v >> i) & 1) === 1;
const S = context.get('S') || { t: {}, drop: {} };
function logEv(k, v, boot) {
    const d = new Date(now);
    const f = LOGDIR + 'events-' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '.jsonl';
    const line = JSON.stringify(boot ? { t: now, k, v, boot: 1 } : { t: now, k, v }) + '\n';
    try { fs.appendFileSync(f, line); } catch (e) { try { fs.mkdirSync(LOGDIR, { recursive: true }); fs.appendFileSync(f, line); } catch (e2) { node.warn('log: ' + e2.message); } }
}
function track(key, on) {
    let o = S.t[key];
    if (!o) { o = S.t[key] = { on, since: now, est: true }; logEv(key, on, true); }
    else if (o.on !== on) { o.on = on; o.since = now; o.est = false; logEv(key, on); }
    return o;
}
const out = (o, pending) => ({ on: o.on, since: o.since, est: o.est, pending: pending || null });
const F = k => flow.get(k) === true;
const IAQ = flow.get('IAQ') || { settings: null, manual: {} };
const manual = {};
for (const k in (IAQ.manual || {})) if (IAQ.manual[k].until > now) manual[k] = IAQ.manual[k];
for (const k of [...Array.from({ length: NZ }, (_, i) => 'z' + (i + 1)), 'exh', 'vent', 'comp', 'blower']) track('man.' + k, !!manual[k]);

// inputs: bits 0-5 zones, 8 all-zones timer, 9 DCV, 10 humidistat
const inputs = {};
for (let i = 1; i <= 6; i++) inputs['z' + i] = out(track('in.z' + i, bit(inp, i - 1)));
inputs.all = out(track('in.all', bit(inp, 8)));
inputs.dcv = out(track('in.dcv', bit(inp, 9)));
inputs.dehum = out(track('in.dehum', bit(inp, 10)));
inputs.minvent = out(track('in.minvent', F('TimeVentDemand') || F('VentOnTime')));

// mode + lockout
const modeName = flow.get('DamperConfig') || 'Off';
const mode = track('mode', modeName);
const lock = track('lockout', F('Lockout'));
const lockoutUntil = lock.on ? lock.since + 30000 : 0;

// relays: bits 0-5 ZRT, 8 dehum compressor, 9 ERV high, 10 ERV, 11 dehum S/A, 12 ERV S/A, 13 mix, 14 blower
const relays = {};
for (let i = 1; i <= 6; i++) {
    const o = track('rl.zrt' + i, bit(rel, i - 1));
    const call = inputs['z' + i].on || inputs.all.on;
    const ck = 'call' + i, prev = S.drop[ck];
    if (call) S.drop[ck] = 'on';
    else if (prev === 'on') S.drop[ck] = now;
    let p = null;
    if (o.on && !call && !manual['z' + i] && !manual.exh && typeof S.drop[ck] === 'number') p = { on: false, at: S.drop[ck] + 300000 };
    relays['zrt' + i] = out(o, p);
}
const T = { 'ERV': [0, 1, 0], 'ERV-Dehum': [1, 0, 1], 'Dehum': [1, 0, 0], 'Off': [0, 0, 0] }[modeName] || [0, 0, 0];
const want = { erv: modeName === 'ERV' || modeName === 'ERV-Dehum', dehum: F('DehumDemand'), blower: F('BlowerDemand'),
    vent: F('DCVDemand') || (flow.get('OpenZones') || 0) >= 4 };
const bits = { dehum: 8, vent: 9, erv: 10, dsa: 11, esa: 12, mix: 13, blower: 14 };
for (const k in bits) {
    const o = track('rl.' + k, bit(rel, bits[k]));
    let p = null;
    const di = ['dsa', 'esa', 'mix'].indexOf(k);
    if (di >= 0 && o.on !== !!T[di]) p = { on: !!T[di], at: Math.max(now + 1000, mode.since) };
    const lu = (k === 'erv' || k === 'vent') && lock.on ? lock.since + 30000 : lockoutUntil; // ERV and dehum start after 30 s (2026-12-17)
    if (want[k] !== undefined && want[k] && !o.on && lu > now) p = { on: true, at: lu };
    relays[k] = out(o, p);
}
const logic = { exhaust: out(track('logic.exhaust', F('ExhaustDemand'))), dcv: out(track('logic.dcv', F('DCVDemand'))),
    dehum: out(track('logic.dehum', F('DehumDemand'))), blower: out(track('logic.blower', F('BlowerDemand'))) };
context.set('S', S);
const sen = flow.get('Sensors') || null;
msg.topic = 'iaq/state';
// Min-vent credit split (for the MIN bar): each second relay 11 (ERV) is on in the current 60-min
// period is credited to one cause, priority exhaust > ventilate > timer > other (lockout run-on etc.).
// Period boundaries follow the existing min-vent function: VentPeriod counts down 3600 -> 0, then resets.
const vp = flow.get('VentPeriod');
let split = context.get('split') || { exh: 0, vent: 0, timer: 0, other: 0, vp: null, t: 0 };
if (typeof vp === 'number' && split.vp !== null && vp > split.vp) split = { exh: 0, vent: 0, timer: 0, other: 0, vp, t: 0 };
if (now - split.t >= 900) { // count at most once per ~1 s tick
    if (bit(rel, 10)) {
        const k = flow.get('ExhaustDemand') === true ? 'exh' : flow.get('DCVDemand') === true ? 'vent'
            : (F('VentOnTime') || F('TimeVentDemand')) ? 'timer' : 'other';
        split[k]++;
    }
    split.t = now; split.vp = typeof vp === 'number' ? vp : split.vp;
}
context.set('split', split);
msg.payload = {
    now, inputs, relays, logic, manual,
    mode: { name: modeName, since: mode.since, est: mode.est },
    lockoutUntil,
    settings: IAQ.settings,
    sensors: sen,
    calls: flow.get('Calls') || null,
    openZones: flow.get('OpenZones') || 0,
    minVentMin: flow.get('MinVentMin'),
    ventPeriod: flow.get('VentPeriod'), ventAccum: flow.get('VentAccumRunTime'), ventSplit: split,
    arbiter: !!flow.get('Calls'),
};
delete msg.inp;
return msg;
