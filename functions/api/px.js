/* GET /api/px?k=css|noscript: a 1x1 image loaded by /assets/site.css and by a <noscript> image on every page. It records visits that
   fetch the page's resources even when the page script never runs (kind "beacon" in the Actor Lab signals table, run_id "site:<host>").
   Site copy of the lab's actor-lab/cloudflare/functions/api/px.js. The noscript image passes its page in p=; the style sheet can't,
   so css beacons record the page that linked the style sheet only when the browser sends it, else "(css)".
   Saves only when the D1 binding LAB_DB (actor-lab-data) is set for the deployment's environment; otherwise it just returns the image. */
import { nowIso, siteTag, skipEu, serverBlock } from './collect.js';
const GIF = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (c) => c.charCodeAt(0));
export async function onRequestGet(context) {
  const { request, env } = context;
  const res = new Response(GIF, { headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0' } });
  if (!env.LAB_DB || skipEu(request)) return res;
  const url = new URL(request.url), k = (url.searchParams.get('k') || '').replace(/[^a-z]/g, '').slice(0, 12);
  let refPath = ''; try { refPath = new URL(request.headers.get('referer') || '').pathname.slice(0, 200); } catch (e) {}
  const page = (url.searchParams.get('p') || '').replace(/[^\w\/.\-]/g, '').slice(0, 200) || (/\.css$/.test(refPath) ? '(css)' : refPath);
  const ts = nowIso(), srv = serverBlock(request), ip = srv.ip, runId = siteTag(request);
  const doc = { kind: 'beacon', k, page, refererPath: refPath, runId, site: url.hostname, server_ts: ts, ip, server: srv };
  context.waitUntil(env.LAB_DB.prepare('INSERT INTO signals (run_id, session_id, page, kind, fp, server_ts, ip, doc) VALUES (?,?,?,?,?,?,?,?)')
    .bind(runId, '', page, 'beacon', '', ts, ip, JSON.stringify(doc)).run().catch(() => {}));
  return res;
}
