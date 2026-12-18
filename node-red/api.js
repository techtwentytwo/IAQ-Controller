// IAQ API (function node "IAQ API", Flow 1). Added 2026-12-17. For Home Assistant and Prometheus.
// Three http-in nodes feed it; output 1 -> http response, output 2 -> "IAQ settings & commands".
//   GET  /iaqapi/status   JSON snapshot for the Home Assistant integration. Token required.
//   POST /iaqapi/command  {cmd:'manual', target, minutes} | {cmd:'cancel', target} | {cmd:'settings', rh?, dp?, mix?}
//                         Token required. Logged in Activity as "Home Assistant". Same rules as the UI:
//                         a manual call only ADDS demand and always has an end time; wired calls can't be cancelled.
//   GET  /iaqapi/metrics  Prometheus text format, read-only, no token (same as /iaqapi/history; LAN only).
// Token: header "Authorization: Bearer <token>", the same token Home Assistant uses to push room sensor data
// (~/.node-red/iaq/sensor-token).
// Data: flow 'IAQsnap', kept by "IAQ telemetry" from the 1 s state message. snapshot age > 60 s = the 1 s
// loop (input card read -> relay read -> state) has stopped.
// Libs: fs.
const IAQ_DIR = (env.get('HOME') || '/home/pi') + '/.node-red/iaq/';
const now = Date.now();
const route = (msg.req && msg.req.route && msg.req.route.path) || '';
const reply = (code, body, type) => { msg.statusCode = code; msg.payload = body; if (type) msg.headers = { 'Content-Type': type }; return [msg, null]; };
const snap = flow.get('IAQsnap');
const site = global.get('iaqSite') || {};
const NZ = Math.min(6, (site.zones || []).length || 6);
const age = snap ? Math.round((now - snap.t) / 1000) : null;

function authed() {
    let tok = context.get('tok');
    if (!tok) { try { tok = fs.readFileSync(IAQ_DIR + 'sensor-token', 'utf8').trim(); context.set('tok', tok); } catch (e) { tok = ''; } }
    const hdr = (msg.req && msg.req.headers && msg.req.headers.authorization) || '';
    return !!tok && hdr === 'Bearer ' + tok;
}

if (route === '/iaqapi/metrics') {
    const L = [], seen = {};
    const esc = v => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');
    const m = (name, help, val, labels) => {
        if (val === null || val === undefined || (typeof val === 'number' && !isFinite(val))) return;
        if (!seen[name]) { seen[name] = 1; L.push('# HELP ' + name + ' ' + help, '# TYPE ' + name + ' gauge'); }
        const lb = labels ? '{' + Object.entries(labels).map(([k, v]) => k + '="' + esc(v) + '"').join(',') + '}' : '';
        L.push(name + lb + ' ' + (typeof val === 'boolean' ? (val ? 1 : 0) : val));
    };
    m('iaq_snapshot_age_seconds', 'Seconds since the 1 s control loop last produced a state (large = loop stopped)', age === null ? 1e9 : age);
    if (snap) {
        const s = snap.state || {}, h = snap.health || {}, set = s.settings || {}, sen = s.sensors;
        const zn = i => (site.zones || [])[i - 1] || 'Zone ' + i;
        const relayName = { erv: 'ERV', vent: 'ERV high speed', dehum: 'Dehumidifier compressor', blower: 'Dehumidifier blower only',
            dsa: 'Damper dehum supply', esa: 'Damper ERV supply', mix: 'Damper mixing' };
        for (const k in (s.relays || {})) {
            const r = s.relays[k], z = /^zrt(\d)$/.exec(k);
            if (z && +z[1] > NZ) continue;
            const lb = { relay: k, name: z ? 'Zone ' + z[1] + ' damper (' + zn(+z[1]) + ')' : relayName[k] || k };
            m('iaq_relay_on', 'Relay output read back from the relay card (1 = on)', r.on, lb);
            m('iaq_relay_on_seconds', 'Seconds the relay has been on (0 when off)', r.on ? Math.round((now - r.since) / 1000) : 0, lb);
            if (snap.expected && k in snap.expected) m('iaq_relay_expected', 'What the control logic wants this relay to be (1 = on)', snap.expected[k], lb);
        }
        const inName = { all: site.allZonesLabel || 'All-zones timer', dcv: 'Ventilation input (DCV)', dehum: (site.equipment || {}).humidistat || 'Humidistat', minvent: 'Minimum ventilation timer' };
        for (const k in (s.inputs || {})) {
            const r = s.inputs[k], z = /^z(\d)$/.exec(k);
            if (z && +z[1] > NZ) continue;
            const lb = { input: k, name: z ? 'Zone ' + z[1] + ' (' + zn(+z[1]) + ')' : inName[k] || k, wired: k === 'minvent' ? 'no' : 'yes' };
            m('iaq_input_on', 'Call active (1 = calling)', r.on, lb);
            m('iaq_input_on_seconds', 'Seconds the call has been on without a break (0 when off)', r.on ? Math.round((now - r.since) / 1000) : 0, lb);
        }
        for (const md of ['Off', 'ERV', 'Dehum', 'ERV-Dehum']) m('iaq_mode', 'Damper mode (1 = current)', (s.mode || {}).name === md, { mode: md });
        m('iaq_lockout', 'Damper repositioning wait in progress', !!(s.lockoutUntil > now));
        for (const k in (s.manual || {})) m('iaq_manual_call_seconds_left', 'Manual call from the UI or Home Assistant, seconds left', Math.max(0, Math.round((s.manual[k].until - now) / 1000)), { target: k });
        if (sen) {
            m('iaq_house_temperature_f', 'House average temperature, °F (room sensors)', sen.t);
            m('iaq_house_rh_percent', 'House average relative humidity, %', sen.rh);
            m('iaq_house_dewpoint_f', 'House dew point, °F', sen.dp);
            m('iaq_house_dewpoint_spread_f', 'Dew point spread between rooms, °F', sen.spread);
            m('iaq_sensor_age_seconds', 'Seconds since room sensor data last arrived from Home Assistant', Math.round((now - sen.ts) / 1000));
        } else m('iaq_sensor_age_seconds', 'Seconds since room sensor data last arrived from Home Assistant', 1e9);
        if (set.rh) { m('iaq_rh_control_on', 'RH call enabled', set.rh.on); m('iaq_rh_setpoint_percent', 'RH setpoint, %', set.rh.sp); m('iaq_rh_deadband_percent', 'RH deadband, %', set.rh.db); }
        if (set.dp) { m('iaq_dp_control_on', 'Dew point call enabled', set.dp.on); m('iaq_dp_setpoint_f', 'Dew point setpoint, °F', set.dp.sp); m('iaq_dp_deadband_f', 'Dew point deadband, °F', set.dp.db); }
        if (set.mix) m('iaq_mixing_on', 'Mixing (dehumidifier blower on dew point spread) enabled', set.mix.on);
        const c = s.calls || {};
        for (const k of ['rh', 'dp', 'mix']) if (k in c) m('iaq_sensor_call', 'Call from room sensor data (1 = calling)', !!c[k], { call: k });
        m('iaq_minvent_minutes_per_hour', 'Minimum ventilation, ERV minutes per hour', s.minVentMin);
        m('iaq_minvent_runtime_this_hour_seconds', 'ERV runtime counted in the current 60-minute period, s', s.ventAccum);
        for (const id in (s.filters || {})) {
            const f = s.filters[id];
            m('iaq_filter_days_left', 'Days until the filter is due (negative = overdue)', f.remaining, { filter: id, name: f.name || id, media: f.media || '', basis: f.basis || '' });
        }
        m('iaq_pi_temperature_celsius', 'Raspberry Pi CPU temperature, °C', h.tempC);
        if (h.throttled != null) {
            m('iaq_pi_undervoltage_now', 'Pi supply below 4.63 V right now', h.underVoltageNow);
            m('iaq_pi_undervoltage_since_boot', 'Pi supply has dipped below 4.63 V since the Pi started', h.underVoltageSinceBoot);
            m('iaq_pi_throttled_now', 'Pi CPU is being slowed (heat or power)', h.throttledNow);
        }
        if (h.storageOk != null) m('iaq_storage_write_ok', 'Data folder write test passed (0 = SD card full or read-only)', h.storageOk);
    }
    return reply(200, L.join('\n') + '\n', 'text/plain; version=0.0.4');
}

if (!authed()) return reply(401, { ok: false, error: 'auth' });

if (route === '/iaqapi/status') {
    if (!snap) return reply(503, { ok: false, error: 'starting' });
    const s = snap.state || {};
    const filters = {};
    for (const id in (s.filters || {})) { const f = s.filters[id]; filters[id] = { name: f.name, media: f.media, merv: f.merv, size: f.size, remaining: f.remaining, dueAt: f.dueAt, since: f.since, basis: f.basis }; }
    return reply(200, {
        ok: true, v: 1, now, age,
        site: { zones: (site.zones || []).slice(0, NZ), equipment: site.equipment || {}, allZonesLabel: site.allZonesLabel || null, twoSpeedErv: !!site.twoSpeedErv },
        mode: (s.mode || {}).name || 'Off', lockout: !!(s.lockoutUntil > now),
        relays: s.relays || {}, inputs: s.inputs || {}, expected: snap.expected || {}, manual: s.manual || {},
        settings: { rh: (s.settings || {}).rh, dp: (s.settings || {}).dp, mix: (s.settings || {}).mix },
        calls: s.calls || {}, sensors: s.sensors || null, minVentMin: s.minVentMin, ventAccum: s.ventAccum, ventPeriod: s.ventPeriod,
        openZones: s.openZones, filters, health: snap.health || {},
    });
}

if (route === '/iaqapi/command') {
    const c = msg.payload || {};
    const TARGETS = [...Array.from({ length: NZ }, (_, i) => 'z' + (i + 1)), 'exh', 'vent', 'comp', 'blower'];
    let cmd = null;
    if (c.cmd === 'manual' && TARGETS.includes(c.target)) {
        const min = Math.round(Number(c.minutes));
        if (!(min >= 1 && min <= 1440)) return reply(400, { ok: false, error: 'minutes must be 1-1440' });
        cmd = { cmd: 'manual', target: c.target, minutes: min };
    } else if (c.cmd === 'cancel' && TARGETS.includes(c.target)) cmd = { cmd: 'cancel', target: c.target };
    else if (c.cmd === 'settings') {
        cmd = { cmd: 'settings' };
        for (const g of ['rh', 'dp', 'mix']) if (c[g] && typeof c[g] === 'object') cmd[g] = c[g];   // the settings node clamps every value
        if (Object.keys(cmd).length === 1) return reply(400, { ok: false, error: 'nothing to change' });
    } else return reply(400, { ok: false, error: 'unknown command or target' });
    msg.statusCode = 200;
    const res = Object.assign({}, msg, { payload: { ok: true } });
    return [res, { payload: Object.assign(cmd, { who: 'Home Assistant' }), via: 'ha' }];
}
return reply(404, { ok: false, error: 'not found' });
