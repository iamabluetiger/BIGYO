import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import './build-site.mjs'; // exercise the real, separated live/practice builds entirely offline

const script=file=>readFileSync('dist/'+file,'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
const online=script('index.html'),practice=script('practice/index.html');
const qs=JSON.parse(online.split('const QUESTIONS=')[1].split('\n];')[0]+']');
const ids=qs.map(q=>q.id),original=[...ids].reverse(),prefix=[
  'number-ai-01','ai-prompt-03','ai-speed-04','digital-files-05','ai2',
  'ai-control-08','digital-apps-02','ai-output-05','digital-device-06','number-creator-01'
];
const expected=order=>[...prefix,...order.filter(id=>!prefix.includes(id))];
const uid='a'.repeat(24),uid2='b'.repeat(24),marker='bigyo-starter-v1:'+uid,practiceKey='bigyo-practice-only-v1';
const base=()=>({userId:uid,order:[...original],votes:{},skipped:[],serverNow:1500,balance:1000,boostUntil:0,withdrawals:[]});
const noop=()=>{},storage=()=>{const map=new Map();return {map,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};};
const blocked={getItem(){throw Error('disabled');},setItem(){throw Error('disabled');}};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function mockAPI(state=base(),fresh='true'){
  const calls=[];
  async function fetch(url,opts){
    const route=url.split('?')[0],body=opts.body&&JSON.parse(opts.body);calls.push({route,body});
    if(route==='/api/session')return Response.json(state,{headers:fresh==null?{}:{'X-Bigyo-New-Session':fresh}});
    if(route==='/api/state')return Response.json(state);
    if(route==='/api/skip'){state.skipped.push(body.question_id);return Response.json(state);}
    if(route==='/api/votes'){
      state.votes[body.question_id]={choice:body.choice,at:1501,reward:20};state.balance+=20;
      return Response.json({state,poll:{A:4,B:2,demoCount:3}});
    }
    throw Error('unexpected request '+url);
  }
  return {fetch,state,calls};
}
// Execute the shipped classic script. Stub only DOM, idle timers and HTTP boundaries.
async function mount(source,{local=storage(),session=storage(),api}={}){
  const nodes=new Map();
  function element(id){
    if(!nodes.has(id))nodes.set(id,{listeners:{},addEventListener(k,f){this.listeners[k]=f;},classList:{add:noop,remove:noop,toggle:noop}});
    return nodes.get(id);
  }
  const document={getElementById:element,addEventListener:noop,querySelectorAll:()=>[],hidden:false};
  const calls=[];
  const window={addEventListener:noop,scrollTo:noop,localStorage:local,sessionStorage:session};
  const ctx=vm.createContext({document,window,localStorage:local,sessionStorage:session,URLSearchParams,AbortController,
    location:{search:'?bigyo_qa=1'},matchMedia:()=>({matches:true}),setInterval:noop,setTimeout:noop,clearTimeout:noop,cancelAnimationFrame:noop,
    fetch:(url,opts)=>{calls.push(url);assert.ok(api,'offline build must never fetch');return api.fetch(url,opts);}});
  const run=expr=>vm.runInContext(expr,ctx);run(source);await tick();assert.equal(run('ready'),true);
  const click=async action=>{element('main').listeners.click({target:{closest:()=>({dataset:{action}})}});await tick();};
  return {run,click,calls,order:()=>Array.from(run('state.order')),current:()=>run('current'),main:()=>element('main').innerHTML};
}

test('all 1,000 original records, including text/options and practice result baselines, are immutable',()=>{
  assert.equal(ids.length,1000);assert.equal(new Set(ids).size,1000);
  assert.equal(createHash('sha256').update(JSON.stringify(qs)).digest('hex'),'8e305ec755afaed226e2741114ff3bd8f7775621cf96415ad0b404c529ebe84b');
  assert.equal(new Set(prefix).size,10);assert.ok(prefix.every(id=>ids.includes(id)));
});

test('live build: exact curated ten, unchanged random tail, correct ID for skips, votes, results and refresh/reload',async()=>{
  const local=storage(),api=mockAPI();const app=await mount(online,{api,local});
  assert.deepEqual(app.calls,['/api/session?bigyo_qa=1']);assert.deepEqual([...local.map],[[marker,'1']]);
  assert.deepEqual(app.order(),expected(original));assert.equal(new Set(app.order()).size,1000);
  assert.equal(app.current(),prefix[0]);assert.match(app.main(),/월 <span class="metric">1<\/span>만원/);
  await app.click('skip');assert.deepEqual(api.state.skipped,[prefix[0]]);assert.equal(app.current(),prefix[1]);
  await app.run("choose('B')");assert.equal(api.state.votes[prefix[1]].choice,'B');
  app.run('render()');assert.match(app.main(),/예시 데이터 3표 포함/);assert.ok(app.main().includes(qs.find(q=>q.id===prefix[1]).title));
  await app.click('next');assert.equal(app.current(),prefix[2]);assert.deepEqual(app.order(),expected(original));
  await app.run('refreshServerState()');assert.deepEqual(app.order(),expected(original));
  const resumed=await mount(online,{api:mockAPI(api.state,'false'),local});assert.equal(resumed.current(),prefix[2]);assert.deepEqual(resumed.order(),app.order());
  assert.deepEqual(api.state.order,original); // the API deck is still authoritative and unmodified
  for(let i=2;i<10;i++){assert.equal(resumed.current(),prefix[i]);await resumed.click('skip');}
  assert.equal(resumed.current(),expected(original)[10]);
});

test('unmarked returning sessions keep server order even with zero votes or a marker for another ID',async()=>{
  const local=storage();local.setItem(marker,'1');
  for(const flag of ['false',null]){
    const s={...base(),userId:uid2};const old=await mount(online,{local,api:mockAPI(s,flag)});
    assert.deepEqual(old.order(),original);assert.equal(old.current(),original[0]);
  }
});

test('tab storage survives reload when localStorage fails; memory alone survives snapshots and never crosses IDs',async()=>{
  const session=storage();await mount(online,{local:blocked,session,api:mockAPI()});
  const reload=await mount(online,{local:blocked,session,api:mockAPI(base(),'false')});assert.deepEqual(reload.order(),expected(original));
  const live=await mount(online,{local:blocked,session:blocked,api:mockAPI()});await live.run('refreshServerState()');assert.deepEqual(live.order(),expected(original));
  live.run(`applyServerState(${JSON.stringify({...base(),userId:uid2})})`);assert.deepEqual(live.order(),original);
});

test('practice: fresh curated deck, local-only demo results, preserved skips/votes and old saved orders',async()=>{
  const local=storage(),fresh=await mount(practice,{local});assert.equal(fresh.current(),prefix[0]);
  assert.equal(new Set(fresh.order()).size,1000);assert.deepEqual(fresh.order().slice(0,10),prefix);
  await fresh.click('skip');await fresh.run("choose('A')");fresh.run('render()');assert.match(fresh.main(),/예시 결과/);
  const resumed=await mount(practice,{local});assert.equal(resumed.current(),prefix[2]);assert.deepEqual(resumed.order(),fresh.order());
  assert.deepEqual(fresh.calls,[]);assert.deepEqual(resumed.calls,[]);assert.deepEqual([...local.map.keys()],[practiceKey]);
  const saved=JSON.parse(local.getItem(practiceKey));saved.order=[...original];local.setItem(practiceKey,JSON.stringify(saved));
  const old=await mount(practice,{local});assert.deepEqual(old.order(),original);assert.equal(old.current(),original[0]);
});
