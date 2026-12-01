import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {gateway,config} from '../netlify/functions/bigyo-api.mjs';
import {FIRST,END,TEN,CSV_ROUTE,startEvent,voteEvent,persist,dailyCSV,csvResponse,nativeStore} from '../lib/final-telemetry.mjs';

class Fake {
  map=new Map(); n=0;
  async setJSON(k,data,opts) {
    const row=this.map.get(k);
    assert.ok(opts.onlyIfNew===true || typeof opts.onlyIfMatch==='string');
    if ((opts.onlyIfNew && row) || (opts.onlyIfMatch && opts.onlyIfMatch!==row?.etag)) return {modified:false};
    this.map.set(k,{data:structuredClone(data),etag:`"${++this.n}"`});return {modified:true};
  }
  async getWithMetadata(k){return structuredClone(this.map.get(k)??null);}
  async get(k){return this.map.get(k)?.data??null;}
  async list({prefix}){return {blobs:[...this.map.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))};}
}
const production={deploy:{context:'production',published:true}};
const id=n=>n.toString(16).padStart(24,'0');
const start=(n=1,at=FIRST,qa=false)=>startEvent({userId:id(n),serverNow:at,votes:{}},{hadCookie:false,freshCookie:true,qa});
const vote=(n,...ats)=>voteEvent({duplicate:false,state:{userId:id(n),serverNow:Math.max(...ats),votes:Object.fromEntries(ats.map((at,i)=>['q'+i,{at}]))}});
const immediate=async()=>{};
const header='date_kst,starts,activated_10m,pending_10m,qa_starts,qa_activated_10m';

test('strict prospective enrollment, cookie and snapshot evidence',()=>{
  const s={userId:id(1),serverNow:FIRST,votes:{}}, ok={hadCookie:false,freshCookie:true};
  for(const patch of [{userId:'demo-seed-01'},{userId:'short'},{serverNow:END},{serverNow:FIRST-1},{votes:[]},{votes:{q:{}}},{votes:null}])assert.equal(startEvent({...s,...patch},ok),null);
  for(const flags of [{hadCookie:true,freshCookie:true},{freshCookie:false}])assert.equal(startEvent(s,flags),null);
  assert.ok(start(1,END-1));assert.deepEqual(vote(1,FIRST+50,FIRST+4),{kind:'vote',key:start().key,at:FIRST+4});
  assert.equal(voteEvent({state:s}),null);assert.equal(voteEvent({state:{...s,votes:{q:{at:FIRST+1}}},duplicate:false}),null);
  assert.equal(voteEvent({state:s,duplicate:true}),null);
});
test('conditional create and compare-and-set keep start immutable, count once and keep earliest even after reset/retry',async()=>{
  const store=new Fake(), s=start();await persist(store,s);await Promise.all([100,75,80,50,95].map(delta=>persist(store,vote(1,FIRST+delta),immediate)));
  await persist(store,start(1,FIRST+999,true));await persist(store,vote(1,FIRST+990),immediate);
  assert.equal(store.map.size,1);assert.deepEqual(await store.get(s.key),{start:FIRST,qa:false,first:FIRST+50});
  const noStart=vote(2,FIRST+3);await persist(store,noStart,immediate);assert.equal(store.map.size,1);
});
test('vote observed before enrollment write catches up; orphan votes and late/negative timestamps never activate',async()=>{
  const store=new Fake();await persist(store,vote(1,FIRST+TEN),async()=>{await persist(store,start());});
  assert.equal((await store.get(start().key)).first,FIRST+TEN);
  await persist(store,start(2,FIRST+10));await persist(store,vote(2,FIRST+9));await persist(store,vote(2,FIRST+TEN+11));assert.equal((await store.get(start(2).key)).first,null);
});
test('exact public daily schema, KST attribution, QA isolation, resolved/pending windows and last December 7 start',async()=>{
  const store=new Fake();for(const s of [start(1),start(2),start(3,FIRST+3),start(4,FIRST,true),start(5,END-1)])await persist(store,s);
  await persist(store,vote(1,FIRST+TEN));await persist(store,vote(4,FIRST+2));await persist(store,vote(5,END+TEN-1));
  assert.equal(await dailyCSV(store,FIRST-1),header+'\n');
  assert.equal(await dailyCSV(store,FIRST+3),header+'\n2026-12-01,3,0,3,1,1\n');
  assert.equal(await dailyCSV(store,FIRST+TEN),header+'\n2026-12-01,3,1,1,1,1\n');
  assert.equal(await dailyCSV(store,FIRST+TEN+3),header+'\n2026-12-01,3,1,0,1,1\n');
  const final=(await dailyCSV(store,END+TEN)).trim().split('\n');assert.equal(final.length,8);assert.equal(final[7],'2026-12-07,1,1,0,0,0');
  for(const row of final.slice(1))assert.match(row,/^2026-12-0[1-7](,\d+){5}$/);
});
test('200 records are read fully; failed reads, missing rows, corruption or listing outage never masquerade as zeros',async()=>{
  const store=new Fake();for(let i=0;i<200;i++)await persist(store,start(i));
  assert.equal(await dailyCSV(store,FIRST+TEN),header+'\n2026-12-01,200,0,0,0,0\n');
  for(const variant of [{list:()=>{throw Error('offline');}},{list:()=>store.list({prefix:'sessions/'}),get:()=>null},{list:()=>store.list({prefix:'sessions/'}),get:()=>({start:FIRST})}]) {
    const response=await csvResponse(production,()=>variant);assert.equal(response.status,503);assert.doesNotMatch(await response.text(),/date_kst/);
  }
});
const home='https://example.netlify.app';
const request=(route,method='GET',headers={},body)=>new Request(home+route,{method,headers:{origin:home,'x-bigyo-client':'web',...headers},body});
test('gateway uses only confirmed upstream evidence, keeps QA local, ignores practice, stale cookies, reset and tampered votes',async t=>{
  t.mock.method(Date,'now',()=>FIRST+TEN);
  const store=new Fake(),token='t'.repeat(43), raw=id(9);let qparams,calls=0,fail=false;
  const s={userId:raw,serverNow:FIRST,votes:{},withdrawals:[{contact:'secret@invalid'}]};
  t.mock.method(globalThis,'fetch',async(url)=>{
    calls++;qparams=url.search;
    if(fail)return Response.json({detail:'invalid'},{status:422});
    if(url.pathname==='/api/votes')return Response.json({duplicate:true,state:{...s,serverNow:FIRST+TEN+1,votes:{privateCard:{choice:'B',at:FIRST+10}}}});
    return Response.json(s,{headers:{'set-cookie':'bigyo_session='+token+'; Path=/'}});
  });
  const go=(route,h={},body='{}',ctx=production)=>gateway(request(route,'POST',h,body),ctx,()=>store);
  await go('/api/session',{referer:home+'/practice/'});await go('/api/session',{cookie:'bigyo_session='+'z'.repeat(43)});await go('/api/session',{},'{}',{deploy:{context:'deploy-preview'}});assert.equal(store.map.size,0);
  await go('/api/session?bigyo_qa=1&ref='+id(2),{'x-forwarded-for':'198.51.100.55','user-agent':'PrivateDevice'});assert.equal(qparams,'?ref='+id(2));
  const h={cookie:'bigyo_session='+token};fail=true;assert.equal((await go('/api/votes',h,JSON.stringify({state:{userId:raw,votes:{forged:{at:FIRST}}}}))).status,422);assert.equal((await store.get(start(9).key)).first,null);fail=false;
  await go('/api/votes',h);await go('/api/reset',h);await go('/api/session',h);
  assert.deepEqual([...store.map.values()][0].data,{start:FIRST,qa:true,first:FIRST+10});
  const serialized=JSON.stringify([...store.map]);for(const sensitive of [raw,token,'secret@invalid','198.51.100.55','privateCard','PrivateDevice',id(2),'choice'])assert.ok(!serialized.includes(sensitive));
  const count=calls;let response=await gateway(request(CSV_ROUTE),production,()=>store);assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/text\/csv/);assert.match(await response.text(),/2026-12-01,0,0,0,1,1/);
  response=await gateway(request(CSV_ROUTE,'POST'),production,()=>store);assert.equal(response.status,405);assert.equal(calls,count);
});
test('core response and session cookie survive thrown or stuck analytics; background task is registered',async t=>{
  const token='s'.repeat(43);t.mock.method(globalThis,'fetch',async()=>Response.json({userId:id(4),serverNow:FIRST,votes:{}},{headers:{'set-cookie':'bigyo_session='+token+'; Path=/'}}));
  const log=t.mock.method(console,'warn',()=>{});let finish;const work=[];const ctx={...production,waitUntil:p=>work.push(p)};
  for(const storeFor of [()=>{throw Error('private infrastructure detail');},()=>({setJSON:()=>new Promise(r=>{finish=r;})})]){
    const r=await gateway(request('/api/session','POST',{},'{}'),ctx,storeFor);assert.equal(r.status,200);assert.equal((await r.json()).userId,id(4));assert.match(r.headers.get('set-cookie'),/HttpOnly/);
  }
  finish({modified:true});await Promise.all(work);assert.equal(work.length,2);assert.deepEqual(log.mock.calls[0].arguments,['BIGYO cohort observation unavailable']);
});
test('pinned official SDK uses v2 native context, a persistent site-scoped store, uncached reads and atomic creation',async t=>{
  const prior=globalThis.netlifyBlobsContext;
  try {
    globalThis.netlifyBlobsContext=Buffer.from(JSON.stringify({siteID:'fake-site',deployID:'fake-deploy',token:'fictional-test-only',edgeURL:'https://edge.invalid',uncachedEdgeURL:'https://strong.invalid'})).toString('base64');
    const urls=[];t.mock.method(globalThis,'fetch',async(url,opts)=>{
      const u=new URL(url);urls.push(u);assert.equal(u.hostname,'strong.invalid');assert.ok(!u.pathname.includes('fake-deploy'));assert.ok(u.pathname.includes('bigyo-final-dec2026-v1'));
      if(opts.method==='put'){assert.equal(opts.headers['if-none-match'],'*');assert.deepEqual(JSON.parse(opts.body),{start:FIRST,qa:false,first:null});return new Response(null,{status:200});}
      return Response.json({blobs:[],directories:[]});
    });
    const s=nativeStore();await persist(s,start());await dailyCSV(s,FIRST);assert.equal(urls.length,2);
  } finally {if(prior===undefined)delete globalThis.netlifyBlobsContext;else globalThis.netlifyBlobsContext=prior;}
});
test('production config has one API function, no public writer, pinned SDK/lock and an offline-only practice boot',async()=>{
  assert.deepEqual(await readdir('netlify/functions'),['bigyo-api.mjs']);assert.equal(config.path,'/api/*');
  const pkg=JSON.parse(await readFile('package.json')),lock=JSON.parse(await readFile('package-lock.json'));assert.equal(pkg.dependencies['@netlify/blobs'],lock.packages['node_modules/@netlify/blobs'].version);assert.match(pkg.dependencies['@netlify/blobs'],/^\d+\.\d+\.\d+$/);
  const toml=await readFile('netlify.toml','utf8');assert.match(toml,/functions = "netlify\/functions"/);assert.match(toml,/node_bundler = "esbuild"/);
  const html=await readFile('index.html','utf8');assert.match(html,/if\(!SERVER\)\{nextQuestion\(\);render\(\);return;\}/);assert.match(html,/sessionParams\.set\('bigyo_qa','1'\)/);
});
