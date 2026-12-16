/* IAQ Controller: uibuilder Socket.IO connection guard (2026-12-16).
 * Deployed at ~/.node-red/projects/IAQ_Controller/uibuilder/.config/sioMiddleware.js on the IAQ Pi; uibuilder runs it
 * once per new page connection, for every page (namespace). Restart Node-RED after changing it.
 *
 * Why: both pages share one socket path (/uibuilder/vendor/socket.io). The Cloudflare Tunnel can limit URL paths
 * but can't see which page (namespace) a connection asks for, so this is where an internet visitor is kept to
 * the guest page.
 *  - Home network (no Cloudflare headers): allowed, unchanged.
 *  - Through Cloudflare (cf-ray / cf-connecting-ip / cf-access-jwt-assertion present): only the guest page
 *    namespace /iaqg, and only with a valid Cloudflare Access login token: RS256 signed by the team's keys,
 *    issuer https://YOUR-TEAM.cloudflareaccess.com, audience = the Access app's AUD tag in
 *    ~/.node-red/iaq/cf-access-aud, not expired. No AUD file = every internet connection is refused.
 *  - The verified email is stored against the socket id in the shared map (iaq-guest-ids.js) so the
 *    "IAQ guest gate" node can name the guest in the activity log.
 */
'use strict'
const crypto = require('crypto'), https = require('https'), fs = require('fs')
const TEAM = 'https://YOUR-TEAM.cloudflareaccess.com'
const AUD_FILE = '/home/joel/.node-red/iaq/cf-access-aud'
const GUEST_NS = '/iaqg'
const ids = require('/home/joel/.node-red/iaq-guest-ids.js')
let keys = null, keysAt = 0

function getKeys() {
    if (keys && Date.now() - keysAt < 3600e3) return Promise.resolve(keys)
    return new Promise((resolve, reject) => {
        https.get(TEAM + '/cdn-cgi/access/certs', { timeout: 8000 }, res => {
            let b = ''; res.on('data', d => b += d)
            res.on('end', () => { try { keys = JSON.parse(b).keys || []; keysAt = Date.now(); resolve(keys) } catch (e) { reject(e) } })
        }).on('error', reject).on('timeout', function () { this.destroy(new Error('certs timeout')) })
    })
}
const b64 = s => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')

async function verify(token) {
    const aud = fs.readFileSync(AUD_FILE, 'utf8').trim()
    if (!aud) throw new Error('no AUD configured')
    const [h, p, sig] = String(token).split('.')
    if (!sig) throw new Error('malformed token')
    const head = JSON.parse(b64(h)), pay = JSON.parse(b64(p))
    if (head.alg !== 'RS256') throw new Error('alg')
    const jwk = (await getKeys()).find(k => k.kid === head.kid)
    if (!jwk) { keys = null; throw new Error('unknown key') }
    const ok = crypto.verify('RSA-SHA256', Buffer.from(h + '.' + p), crypto.createPublicKey({ key: jwk, format: 'jwk' }), b64(sig))
    if (!ok) throw new Error('bad signature')
    const now = Date.now() / 1000
    if (pay.iss !== TEAM) throw new Error('issuer')
    if (!(Array.isArray(pay.aud) ? pay.aud : [pay.aud]).includes(aud)) throw new Error('audience')
    if (!(pay.exp > now) || (pay.nbf && pay.nbf > now + 60)) throw new Error('expired')
    return pay.email || pay.common_name || 'unknown'
}

module.exports = function iaqGuard(socket, next) {
    const hd = socket.handshake.headers || {}
    const viaCf = !!(hd['cf-ray'] || hd['cf-connecting-ip'] || hd['cf-access-jwt-assertion'])
    if (!viaCf) return next()
    const ns = socket.nsp && socket.nsp.name
    if (ns !== GUEST_NS) return next(new Error('Not available from outside the home network'))
    let tok = hd['cf-access-jwt-assertion']
    if (!tok) { const m = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(hd.cookie || ''); if (m) tok = m[1] }
    if (!tok) return next(new Error('Login required'))
    verify(tok).then(email => {
        ids.set(socket.id, { email, ip: hd['cf-connecting-ip'] || '', at: Date.now() })
        socket.on('disconnect', () => ids.delete(socket.id))
        next()
    }).catch(e => next(new Error('Login check failed: ' + e.message)))
}
