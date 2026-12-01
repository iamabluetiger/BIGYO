import {test} from 'node:test';
import assert from 'node:assert/strict';
import handle from '../netlify/functions/bigyo-api.mjs';
const frontend='https://example.netlify.app';
const originHeaders={origin:frontend,'X-Bigyo-Client':'web','Content-Type':'application/json'};
const req=(path,init)=>new Request(frontend+path,init);
test('health is a JSON response from the configured backend',async t=>{t.mock.method(globalThis,'fetch',async(url)=>{assert.equal(url.pathname,'/api/health');return Response.json({ok:true,questions:1000,payoutsEnabled:false});});assert.equal((await (await handle(req('/api/health'))).json()).questions,1000);});
test('same-origin session keeps ref and only the application cookie',async t=>{const token='a'.repeat(43), ref='b'.repeat(24);t.mock.method(globalThis,'fetch',async(url,opts)=>{assert.equal(url.search,`?ref=${ref}`);assert.equal(opts.headers.get('origin'),url.origin);assert.equal(opts.headers.get('cookie'),`bigyo_session=${token}`);assert.equal(opts.headers.get('ngrok-skip-browser-warning'),'1');return Response.json({balance:1000},{headers:{'Set-Cookie':`bigyo_session=${token}; Path=/; HttpOnly`}});});const res=await handle(req(`/api/session?ref=${ref}`,{method:'POST',headers:{...originHeaders,cookie:`other=ignore; bigyo_session=${token}`},body:'{}'}));assert.equal(res.status,200);assert.match(res.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Lax/);assert.equal((await res.json()).balance,1000);});
test('does not forward writes from other sites',async()=>{const res=await handle(req('/api/votes',{method:'POST',headers:{...originHeaders,origin:'https://example.org'},body:'{}'}));assert.equal(res.status,403);});
test('backend offline is explicit, not fake participation',async t=>{t.mock.method(globalThis,'fetch',async()=>new Response('<html>offline</html>',{status:503}));const res=await handle(req('/api/health'));assert.equal(res.status,503);assert.equal((await res.json()).ok,undefined);});
test('display eligibility needs a successful session and a different valid upstream cookie, not client hints',async t=>{
  const minted='n'.repeat(43),old='o'.repeat(43);let returned,status;
  t.mock.method(globalThis,'fetch',async()=>Response.json({}, {status,headers:{'X-Bigyo-New-Session':'true',...(returned?{'Set-Cookie':`bigyo_session=${returned}; Path=/`}:{})}}));
  const header='X-Bigyo-New-Session';
  for(const [route,incoming,issued,code,expected] of [
    ['session',null,minted,200,'true'],['session',old,minted,200,'true'],['session',old,old,200,'false'],
    ['session',null,null,200,'false'],['session',old,'invalid',200,'false'],['session',null,minted,403,null],['skip',old,minted,200,null]
  ]){
    returned=issued;status=code;
    const res=await handle(req(`/api/${route}`,{method:'POST',headers:{...originHeaders,[header]:'true',...(incoming?{cookie:`bigyo_session=${incoming}`}:{})},body:'{}'}));
    assert.equal(res.headers.get(header),expected);
  }
});
