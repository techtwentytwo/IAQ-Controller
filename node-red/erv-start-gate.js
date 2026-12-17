// ERV start delay (function nodes "Lockout Variable" ahead of relay 11 ERV and relay 10 high speed).
// 2026-12-17: back to 30 s for the Belimo 95 s supply actuators (was 15 s from 2026-12-16; 30 s before). The ERV waits 30 s after a damper mode change before
// STARTING. Equipment already running is never stopped. Dehum compressor + blower keep the full 30 s.
// Lockout (flow) is true for 30 s after every mode change; this node notes when it went true.
const HOLD = 30000, now = Date.now();
const Lockout = flow.get('Lockout') === true;
if (Lockout) { if (!context.get('ls')) context.set('ls', now); } else context.set('ls', 0);
const last = context.get('last') || false;
if (msg.payload === true && Lockout && last === false && now - context.get('ls') < HOLD) msg.payload = false;
context.set('last', msg.payload);
return msg;
