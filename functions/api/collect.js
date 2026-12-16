/* POST /api/collect: one Actor Lab collector record (kind device, device-ref or behavior) from /assets/lab-collect.js.
   Saved to the Actor Lab database (D1 actor-lab-data, table signals) through the Pages binding LAB_DB, tagged run_id "site:<host>"
   so this site's visits never mix with lab runs. Same record shape as the lab's own /api/collect (floga22/website-profiling,
   actor-lab/cloudflare/functions/api/collect.js and lib/signals.js), plus doc.site, doc.audience and doc.insightsLink.
   Without the LAB_DB binding it answers 204 and saves nothing, so the pages work either way.
   The binding is set in the Cloudflare dashboard (Workers & Pages > gabrielfontaine-com > Settings > Bindings > D1 database,
   LAB_DB = actor-lab-data, set separately for Production and for Preview); only deployments made after it was added can use it.
   Nothing here blocks or scores a visitor; it only records, for analysis. */

/* Set to true to save nothing for visitors whose network Cloudflare places in the EU (cf.isEUCountry). Off: everyone is recorded. */
const SKIP_EU = false;
const KINDS = ['device', 'device-ref', 'behavior'];
const MAX = 96 * 1024;

export const nowIso = () => new Date().toISOString().replace('Z', '+00:00');
const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const normPath = (p) => (p === '/' || p.endsWith('/') || p.split('/').pop().includes('.')) ? p : p + '.html';
export const siteTag = (request) => 'site:' + new URL(request.url).hostname.replace(/^www\./, '').slice(0, 58);
export const skipEu = (request) => SKIP_EU && String((request.cf || {}).isEUCountry || '') === '1';

/* ---- copied from the lab's lib/signals.js (keep in step) ---- */
const HEADERS = ['user-agent', 'accept', 'accept-language', 'accept-encoding', 'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform',
  'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-fetch-user', 'sec-gpc', 'dnt', 'referer', 'origin', 'priority', 'via', 'x-forwarded-for', 'forwarded', 'x-real-ip', 'cf-ipcountry'];
/* hosting, cloud and VPN networks seen in the lab's visit data or widely used for automation; matched against Cloudflare's asOrganization */
const DATACENTER = ['amazon', 'aws', 'google', 'microsoft', 'azure', 'digitalocean', 'ovh', 'hetzner', 'm247', 'linode', 'akamai', 'oracle', 'alibaba', 'tencent',
  'vultr', 'choopa', 'leaseweb', 'datacamp', 'web2objects', 'code200', 'subnet digital', 'egihosting', 'contabo', 'scaleway', 'hostinger', 'cloudflare', 'fastly',
  'zscaler', 'nordvpn', 'packethub', 'tefincom', 'mullvad', 'proton', 'private internet', 'cdn77', 'gcore', 'hostroyale', 'colocrossing', 'psychz', 'quadranet'];

function ipVersion(ip) { return !ip ? null : ip.indexOf(':') >= 0 ? 6 : 4; }

export function serverBlock(request) {
  const h = {}, cf = request.cf || {}, bm = cf.botManagement || {};
  for (const k of HEADERS) { const v = request.headers.get(k); if (v !== null) h[k] = v.slice(0, 300); }
  const ip = request.headers.get('cf-connecting-ip') || '';
  return {
    ip, ipVersion: ipVersion(ip), headers: h, headerNames: [...request.headers.keys()].slice(0, 60),
    cf: { country: cf.country || null, region: cf.region || null, city: cf.city || null, timezone: cf.timezone || null, latitude: cf.latitude || null, longitude: cf.longitude || null,
          continent: cf.continent || null, isEUCountry: cf.isEUCountry || null, asn: cf.asn || null, asOrganization: cf.asOrganization || null, colo: cf.colo || null,
          httpProtocol: cf.httpProtocol || null, tlsVersion: cf.tlsVersion || null, tlsCipher: cf.tlsCipher || null, clientTcpRtt: cf.clientTcpRtt === undefined ? null : cf.clientTcpRtt,
          tlsClientHelloLength: cf.tlsClientHelloLength || null, tlsClientExtensionsSha1: cf.tlsClientExtensionsSha1 || null,
          botScore: bm.score === undefined ? null : bm.score, verifiedBot: bm.verifiedBot === undefined ? null : bm.verifiedBot, ja3: bm.ja3Hash || null, ja4: bm.ja4 || null,
          verifiedBotCategory: cf.verifiedBotCategory || null }
  };
}

const osOf = (s) => { s = String(s || ''); return /Windows/i.test(s) ? 'windows' : /iPhone|iPad|iOS/i.test(s) ? 'ios' : /Android/i.test(s) ? 'android' : /Mac/i.test(s) ? 'mac' : /CrOS|Chrome OS/i.test(s) ? 'chromeos' : /Linux/i.test(s) ? 'linux' : (s ? 'other' : null); };

/* the page's claims (navigator, Intl) against the request's own headers and network */
function checks(claims, srv, payload) {
  const c = {}, h = srv.headers, cf = srv.cf, cl = claims || {};
  c.uaMatchesHeader = cl.ua ? cl.ua === (h['user-agent'] || '') : null;
  c.langMatchesHeader = cl.lang0 && h['accept-language'] ? h['accept-language'].toLowerCase().split(',')[0].split(';')[0].trim() === String(cl.lang0).toLowerCase() : null;
  c.platformMatchesHint = cl.uaPlatform && h['sec-ch-ua-platform'] ? h['sec-ch-ua-platform'].replace(/"/g, '') === cl.uaPlatform : null;
  c.brandsMatchHint = cl.brands && h['sec-ch-ua'] ? cl.brands.every((b) => h['sec-ch-ua'].indexOf('"' + b + '"') >= 0) : null;
  c.uaOsMatchesHint = h['sec-ch-ua-platform'] && cl.ua ? osOf(cl.ua) === osOf(h['sec-ch-ua-platform']) : null;
  c.secFetchPresent = !!h['sec-fetch-mode'];
  c.tzMatchesNetwork = cl.tz && cf.timezone ? cl.tz === cf.timezone : null;
  c.tzRegionMatchesNetwork = cl.tz && cf.timezone ? cl.tz.split('/')[0] === cf.timezone.split('/')[0] : null;
  const langCountry = cl.lang0 && /-([A-Za-z]{2})$/.exec(cl.lang0);
  c.langCountryMatchesNetwork = langCountry && cf.country ? langCountry[1].toUpperCase() === cf.country : null;
  const org = String(cf.asOrganization || '').toLowerCase();
  c.datacenterGuess = org ? DATACENTER.some((k) => org.indexOf(k) >= 0) : null;
  c.proxyHeaderLeaks = ['via', 'x-forwarded-for', 'forwarded', 'x-real-ip'].filter((k) => h[k] !== undefined);
  /* round trip: a visitor on the same continent as the Cloudflare site usually has tens of ms; a page claiming a far-away time zone with a 5 ms trip, or a home
     connection with 300+ ms, is worth a look. Only recorded, never judged here. */
  c.tcpRttMs = cf.clientTcpRtt;
  c.ipVersion = srv.ipVersion;
  /* public IP check (off unless switched on in lab-collect.js): addresses the browser's own WebRTC traffic used vs the page request's address */
  const ice = payload && payload.ice;
  if (ice && Array.isArray(ice.publicIps)) {
    c.publicIpsSeen = ice.publicIps.length;
    c.publicIpMatchesRequest = ice.publicIps.length ? ice.publicIps.indexOf(srv.ip) >= 0 : null;
    c.publicIpVersions = [...new Set(ice.publicIps.map(ipVersion))];
  }
  /* site copy fix: the lab copy also lists datacenterGuess when it is false (a home network); here only a true guess counts */
  c.mismatches = Object.keys(c).filter((k) => k === 'datacenterGuess' ? c[k] === true : k === 'proxyHeaderLeaks' ? c[k].length > 0 : c[k] === false);
  return c;
}
/* ---- end of copy ---- */

/* Only this site's own pages may post here (a browser always sends Origin on a POST; scripts can fake it, so this only stops other sites). */
function sameOrigin(request) {
  const o = request.headers.get('Origin');
  if (!o) return true;
  try { return new URL(o).host === new URL(request.url).host; } catch (e) { return false; }
}

export async function onRequestPost({ request, env }) {
  if (!env.LAB_DB || skipEu(request)) return new Response(null, { status: 204 });
  if (!sameOrigin(request)) return json(403, { error: 'origin' });
  const len = parseInt(request.headers.get('content-length') || '0', 10);
  if (len > MAX) return json(413, { error: 'too large' });
  const text = await request.text();
  if (text.length > MAX) return json(413, { error: 'too large' });
  let o; try { o = JSON.parse(text || '{}'); } catch (e) { return json(400, { error: 'bad json' }); }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return json(400, { error: 'object expected' });
  if (KINDS.indexOf(o.kind) < 0) return json(400, { error: 'unknown kind' });
  const srv = serverBlock(request), ts = nowIso();
  const payload = o.payload && typeof o.payload === 'object' ? o.payload : {};
  const runId = siteTag(request), sessionId = String(o.sessionId || '').slice(0, 64), page = normPath(String(o.page || '').slice(0, 200)), ip = srv.ip;
  const fp = String(payload.fp || '').slice(0, 32);
  const doc = { kind: o.kind, runId, sessionId, page, fp, server_ts: ts, ip, cver: String(o.cver || '').slice(0, 10), clientTs: String(o.ts || '').slice(0, 40),
    site: new URL(request.url).hostname, audience: String(o.audience || '').slice(0, 20) || null, insightsLink: String(o.insightsLink || '').slice(0, 64) || null,
    claims: o.claims || null, payload, server: srv, checks: checks(o.claims, srv, payload) };
  await env.LAB_DB.prepare('INSERT INTO signals (run_id, session_id, page, kind, fp, server_ts, ip, doc) VALUES (?,?,?,?,?,?,?,?)')
    .bind(runId, sessionId, page, o.kind, fp, ts, ip, JSON.stringify(doc)).run();
  return json(200, { ok: true });
}

/* TEMPORARY check while setting up the binding (remove before publishing): GET /api/collect?check=1 says whether LAB_DB is bound
   and whether the signals table can be read through it. */
export async function onRequestGet({ request, env }) {
  if (new URL(request.url).searchParams.get('check') !== '1') return new Response(null, { status: 405 });
  const out = { bound: !!env.LAB_DB, bindings: Object.keys(env || {}).filter((k) => !/^(ASSETS|__)/.test(k)) };
  if (env.LAB_DB) { try { const r = await env.LAB_DB.prepare('SELECT COUNT(*) AS n FROM signals').first(); out.signalsRows = r && r.n; } catch (e) { out.error = String(e && e.message || e).slice(0, 200); } }
  return json(200, out);
}
