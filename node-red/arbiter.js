// IAQ arbiter (function node "IAQ arbiter", Flow 1, 1 s inject). Added 2026-12-16.
// The one place that decides zone dampers and exhaust / ventilation / dehum / blower demand.
// Rule: wired inputs always call. Manual calls (status page) and Home Assistant sensor calls can only ADD
// demand; they never cancel a wired call. Stale Home Assistant data (>10 min) is ignored.
// Reads:  flow ZoneHold1-6 / AllHold (the existing 300 s run-on countdowns), DCVWired, DehumWired
//         (the existing input timers), Sensors (Home Assistant push), IAQ (settings + manual demands).
// Writes: flow ExhaustDemand, OpenZones, DCVDemand, DehumDemand, BlowerDemand, Calls.
// Outputs 1-6: ZRT relays 1-6 (sent on change + every 60 s). Output 7: blower demand (every tick).
// Compressor anti-short-cycle (all sources, wired included): once stopped it can't restart for
// COMP_MIN_OFF; once started it runs at least COMP_MIN_RUN even if every call drops.
// Damper mode changes never stop running equipment (the lockout gates only hold a START for 30 s).
const COMP_MIN_OFF = 5 * 60000, COMP_MIN_RUN = 5 * 60000;
const now = Date.now();
const IAQ = flow.get('IAQ');
if (!IAQ) return null;                       // settings not loaded yet
const set = IAQ.settings, man = IAQ.manual || {};
const act = k => !!(man[k] && man[k].until > now);
const F = k => flow.get(k) === true;
const st = context.get('st') || { zones: [], lastSend: 0, rh: false, dp: false, mix: false, mixOn: 0, compOffAt: 0, compOnAt: 0, compPrev: false };
if (st.compOnAt === undefined) st.compOnAt = 0;

// 1) zone dampers
let open = 0; const zones = [];
for (let n = 1; n <= 6; n++) {
    const on = F('ZoneHold' + n) || F('AllHold') || act('z' + n) || act('exh');
    zones.push(on); if (on) open++;
}
flow.set('ExhaustDemand', open > 0);
flow.set('OpenZones', open);

// 2) ventilation
flow.set('DCVDemand', F('DCVWired') || act('vent'));

// 3) dehumidification (compressor): wired humidistat OR manual OR RH/DP over setpoint
const s = flow.get('Sensors');
const fresh = !!(s && now - s.ts < 10 * 60000);
function hyst(prev, on, val, sp, db) {
    if (!on || !fresh || typeof val !== 'number') return false;
    if (val > sp) return true;
    if (val <= sp - db) return false;
    return prev;
}
st.rh = hyst(st.rh, set.rh.on, s && s.rh, set.rh.sp, set.rh.db);
st.dp = hyst(st.dp, set.dp.on, s && s.dp, set.dp.sp, set.dp.db);
const want = F('DehumWired') || act('comp') || st.rh || st.dp;
let comp = want, asc = null;
if (want && !st.compPrev && st.compOffAt && now - st.compOffAt < COMP_MIN_OFF) { comp = false; asc = { hold: 'off', until: st.compOffAt + COMP_MIN_OFF }; }
else if (!want && st.compPrev && now - st.compOnAt < COMP_MIN_RUN) { comp = true; asc = { hold: 'on', until: st.compOnAt + COMP_MIN_RUN }; }
flow.set('DehumDemand', comp);
if (!st.compPrev && comp) st.compOnAt = now;
if (st.compPrev && !comp) st.compOffAt = now;
st.compPrev = comp;

// 4) mixing: dehum blower only, on dew point spread between rooms
const m = set.mix;
let mix = st.mix;
if (!m.on || !fresh || typeof s.spread !== 'number') mix = false;
else if (!mix) {
    if (s.spread >= m.start && !comp && now - st.compOffAt >= m.afterComp * 60000) { mix = true; st.mixOn = now; }
} else if (s.spread <= m.stop && now - st.mixOn >= m.minRun * 60000) mix = false;
st.mix = mix;
const blower = act('blower') || mix;
flow.set('BlowerDemand', blower);
flow.set('Calls', { rh: st.rh, dp: st.dp, mix, fresh, asc });

// relay messages
const refresh = now - st.lastSend > 60000;
const outs = zones.map((on, i) => (refresh || st.zones[i] !== on) ? { payload: on } : null);
if (refresh) st.lastSend = now;
st.zones = zones;
context.set('st', st);
return [...outs, { payload: blower }];
