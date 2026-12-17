// IAQ sensor input (function node between http-in POST /iaqapi/sensors and http-response). Added 2026-12-16.
// Home Assistant pushes the ecobee/Daikin Envi house averages every minute:
//   {t: avg °F, rh: avg %, spread: dew point spread °F (max room DP - min room DP), rooms: [...]}
// Auth: header "Authorization: Bearer <token>"; token file below (real value also in Home Assistant secrets.yaml
// as iaq_pi_sensor_auth). Dew point is computed here from avg T + avg RH (Magnus formula).
// Libs: fs.
let tok = context.get('tok');
const IAQ_DIR = (env.get('HOME') || '/home/pi') + '/.node-red/iaq/';   // the Node-RED user's home (2026-12-17)
if (!tok) { try { tok = fs.readFileSync(IAQ_DIR + 'sensor-token', 'utf8').trim(); context.set('tok', tok); } catch (e) { tok = ''; } }
const hdr = (msg.req && msg.req.headers && msg.req.headers.authorization) || '';
if (!tok || hdr !== 'Bearer ' + tok) { msg.statusCode = 401; msg.payload = { ok: false, error: 'auth' }; return msg; }
const b = msg.payload || {};
const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) && v >= lo && v <= hi) ? v : null;
const t = num(b.t, 30, 110), rh = num(b.rh, 1, 100), spread = num(b.spread, 0, 60);
if (t === null || rh === null) { msg.statusCode = 400; msg.payload = { ok: false, error: 'need t and rh' }; return msg; }
const c = (t - 32) * 5 / 9, g = Math.log(rh / 100) + 17.62 * c / (243.12 + c);
const dp = Math.round((243.12 * g / (17.62 - g) * 9 / 5 + 32) * 10) / 10;
const rooms = Array.isArray(b.rooms) ? b.rooms.slice(0, 10).map(x => String(x).slice(0, 40)) : [];
flow.set('Sensors', { t, rh, dp, spread, rooms, ts: Date.now() });
msg.statusCode = 200; msg.payload = { ok: true, dp };
node.status({ text: `${t}°F ${rh}% DP ${dp} Δ${spread} @ ${new Date().toLocaleTimeString()}` });
return msg;
