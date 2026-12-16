/* IAQ Controller (2026-12-16): socket id -> verified Cloudflare Access login, for guest connections.
 * Deployed at ~/.node-red/iaq-guest-ids.js on the IAQ Pi. One shared Map: the uibuilder connection guard
 * (uibuilder/.config/sioMiddleware.js) fills it; Node-RED's settings.js exposes it to function nodes as
 * global "iaqGuests" (functionGlobalContext), read by the "IAQ guest gate" node. In memory only. */
module.exports = new Map()
