import {createHash} from 'node:crypto';
import {getStore} from '@netlify/blobs';

export const FIRST = Date.parse('2026-12-01T00:00:00+09:00');
export const END = Date.parse('2026-12-08T00:00:00+09:00'); // exclusive
export const TEN = 600_000;
export const CSV_ROUTE = '/api/final-daily.csv';
const HEADER = 'date_kst,starts,activated_10m,pending_10m,qa_starts,qa_activated_10m';
const PREFIX = 'sessions/';
const inCohort = ms => Number.isSafeInteger(ms) && ms >= FIRST && ms < END;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const idOK = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
const keyFor = id => PREFIX + createHash('sha256').update('bigyo-final-dec2026:v1:' + id).digest('hex');
const csvHeaders = {'Content-Type':'text/csv; charset=utf-8','Cache-Control':'no-store','Netlify-CDN-Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// Functions v2 supplies Blobs credentials per invocation; never use a browser token or a deploy store.
export function nativeStore(budgetMs=17_000) {
  const deadline=Date.now()+budgetMs;
  return getStore({name:'bigyo-final-dec2026-v1',consistency:'strong',fetch:async(url,init)=>{
    // The SDK may retry 5xx responses. An expired operation must not start another write later.
    const left=deadline-Date.now();
    if (left>0) {
      try { return await fetch(url,{...init,signal:AbortSignal.timeout(left)}); }
      catch { /* never expose the signed URL or error; SDK treats 408 as terminal */ }
    }
    return new Response(null,{status:408});
  }});
}
export function production(context) { return context?.deploy?.context ? context.deploy.context === 'production' : context?.deploy?.published === true; }

// Reduce trusted FastAPI snapshots to a private key and timestamps before touching Blobs.
export function startEvent(state, {hadCookie, freshCookie, qa}) {
  if (hadCookie || !freshCookie || !idOK(state?.userId) || !inCohort(state.serverNow) ||
      !isObject(state.votes) || Object.keys(state.votes).length !== 0) return null;
  return {kind:'start',key:keyFor(state.userId),start:state.serverNow,qa:qa === true};
}
export function voteEvent(body) {
  const s=body?.state;
  if (typeof body?.duplicate !== 'boolean' || !idOK(s?.userId) || !Number.isSafeInteger(s.serverNow) || !isObject(s.votes)) return null;
  let at=Infinity;
  for (const vote of Object.values(s.votes)) {
    if (!Number.isSafeInteger(vote?.at) || vote.at <= 0 || vote.at > s.serverNow) return null;
    at=Math.min(at,vote.at);
  }
  if (at < FIRST || at >= END + TEN || !Number.isFinite(at)) return null;
  return {kind:'vote',key:keyFor(s.userId),at};
}
function checkRecord(r) {
  if (!isObject(r) || Object.keys(r).some(k=>!['start','qa','first'].includes(k)) || !inCohort(r.start) || typeof r.qa !== 'boolean' ||
      !(r.first === null || (Number.isSafeInteger(r.first) && r.first >= r.start && r.first <= r.start + TEN)))
    throw Error('Invalid cohort record');
  return r;
}
export async function persist(store, event, wait=pause) {
  if (!event) return;
  if (event.kind === 'start') {
    // Never overwrite an existing start, its QA classification or a recorded vote.
    await store.setJSON(event.key,{start:event.start,qa:event.qa,first:null},{onlyIfNew:true});
    return;
  }
  // Usually start is already durable before the initial session cookie reaches the browser.
  // If a slow Blobs write outlives the brief foreground wait, allow the vote to meet it.
  let contended=false;
  for (const delay of [0,120,350,900,2000,3500,5000]) {
    if (delay) await wait(delay);
    const old=await store.getWithMetadata(event.key,{type:'json'});
    if (!old) continue; // never create an orphan row for a pre-existing visitor
    const r=checkRecord(old.data);
    if (event.at < r.start || event.at > r.start+TEN || (r.first !== null && r.first <= event.at)) return;
    if (!old.etag) throw Error('Missing write precondition');
    if ((await store.setJSON(event.key,{start:r.start,qa:r.qa,first:event.at},{onlyIfMatch:old.etag})).modified) return;
    contended=true;
    // Concurrent votes pick the minimum confirmed timestamp; reset never touches this store.
  }
  if (contended) throw Error('Concurrent observation could not settle');
}
function bounded(promise, ms, onTimeout) {
  let timer;
  return Promise.race([promise,new Promise((resolve,reject)=>{
    timer=setTimeout(()=>onTimeout ? reject(Error('Telemetry timeout')) : resolve(),ms);
  })]).finally(()=>clearTimeout(timer));
}
export async function observe(out, options, context, storeFor=nativeStore) {
  if (!production(context) || !out.ok) return;
  const work=(async()=>{
    const data=await out.clone().json();
    const event=options.route==='/api/session' ? startEvent(data,options) : voteEvent(data);
    if (event) await persist(storeFor(event.kind==='start'?8000:16_000),event);
  })().catch(()=>console.warn('BIGYO cohort observation unavailable')); // never log exception, payload, cookie or key
  // v2 keeps slow I/O alive after response. Do not let Blobs retries or JSON parsing stall core service.
  try { context.waitUntil?.(work); } catch { /* core response must still succeed */ }
  await bounded(work,350,false);
}
const kstDate = ms => new Date(ms+9*3_600_000).toISOString().slice(0,10);
export async function dailyCSV(store, now=Date.now()) {
  const rows=new Map();
  for (let d=FIRST;d<END && d<=now;d+=86_400_000) rows.set(kstDate(d),[0,0,0,0,0]);
  // SDK list (without paginate:true) follows all pages. Bounded parallel reads work for a course-sized cohort.
  const {blobs}=await store.list({prefix:PREFIX});
  const keys=[...new Set(blobs.map(b=>b.key))];
  for (let offset=0;offset<keys.length;offset+=20) {
    const records=await Promise.all(keys.slice(offset,offset+20).map(key=>{
      if (!/^sessions\/[a-f0-9]{64}$/.test(key)) throw Error('Invalid cohort key');
      return store.get(key,{type:'json'});
    }));
    for (const row of records) {
      const r=checkRecord(row);
      if (r.start>now) continue;
      const cols=rows.get(kstDate(r.start));
      cols[r.qa?3:0]++;
      if (r.first!==null && r.first<=now) cols[r.qa?4:1]++;
      else if (!r.qa && now-r.start<TEN) cols[2]++;
    }
  }
  return [HEADER,...[...rows].map(([day,cols])=>[day,...cols].join(','))].join('\n')+'\n';
}
export async function csvResponse(context, storeFor=nativeStore) {
  try {
    if (!production(context)) throw Error('No production context');
    return new Response(await bounded(dailyCSV(storeFor()),18_000,true),{headers:csvHeaders});
  } catch {
    return new Response('Aggregate unavailable; retry later.\n',{status:503,headers:{...csvHeaders,'Content-Type':'text/plain; charset=utf-8','Retry-After':'30'}});
  }
}
