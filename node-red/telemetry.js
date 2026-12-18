// IAQ telemetry (function node "IAQ telemetry", Flow 1). Added 2026-12-17.
// Taps the 1 s state message (second wire out of "IAQ filters") and keeps the latest snapshot in flow
// 'IAQsnap' for the "IAQ API" node (Home Assistant integration + Prometheus metrics). Sends nothing on.
// Health checks, once a minute:
//   - Pi CPU temperature (°C) and the firmware power flags (get_throttled: under-voltage, throttling)
//   - storage: writes a small file in the data folder and reads it back (catches a full or read-only SD card)
// Relay follow-up, every tick: what the logic wants vs. what the relay card reads back, for the ERV, the
// compressor and zone dampers 1-6. A short difference is normal (start waits are up to 30 s and the
// compressor can wait longer); the alert waits 5 minutes.
// Libs: fs.
const IAQ_DIR = (env.get('HOME') || '/home/pi') + '/.node-red/iaq/';   // the Node-RED user's home
const now = Date.now(), p = msg.payload || {};
const H = context.get('H') || { t: 0 };
if (now - H.t >= 60000) {
    H.t = now;
    try { H.tempC = Math.round(Number(fs.readFileSync('/sys/class/thermal/thermal_zone0/temp', 'utf8')) / 100) / 10; } catch (e) { H.tempC = null; }
    try { H.throttled = parseInt(fs.readFileSync('/sys/devices/platform/soc/soc:firmware/get_throttled', 'utf8').trim(), 16); } catch (e) { H.throttled = null; }
    const f = IAQ_DIR + '.health-check';
    try { fs.writeFileSync(f, String(now)); H.storageOk = fs.readFileSync(f, 'utf8') === String(now); H.storageErr = H.storageOk ? null : 'read-back mismatch'; }
    catch (e) { H.storageOk = false; H.storageErr = String(e.code || e.message); }
    context.set('H', H);
}
const F = k => flow.get(k) === true;
const man = (flow.get('IAQ') || {}).manual || {};
const act = k => !!(man[k] && man[k].until > now);
const expected = {
    erv: ['ERV', 'ERV-Dehum'].includes(flow.get('DamperConfig')),
    dehum: F('DehumDemand'),
};
for (let n = 1; n <= 6; n++) expected['zrt' + n] = F('ZoneHold' + n) || F('AllHold') || act('z' + n) || act('exh');
const th = H.throttled;
flow.set('IAQsnap', {
    t: now, state: p, expected,
    health: { tempC: H.tempC, throttled: th,
        underVoltageNow: th == null ? null : !!(th & 0x1), throttledNow: th == null ? null : !!(th & 0x4),
        underVoltageSinceBoot: th == null ? null : !!(th & 0x10000),
        storageOk: H.storageOk, storageErr: H.storageErr, checkedAt: H.t },
});
return null;
