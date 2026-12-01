import {CSV_ROUTE,csvResponse,observe} from '../../lib/final-telemetry.mjs';
// A same-origin gateway. Only named BIGYO routes and the app's session cookie cross the boundary.
const DEFAULT_API = 'https://ducking-audibly-sandblast.ngrok-free.dev';
const responseHeaders = {'Cache-Control':'private, no-store','Netlify-CDN-Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Vary':'Cookie'};
const fail=(status,detail)=>Response.json({detail},{status,headers:responseHeaders});
export const config={path:'/api/*'};
export default function handler(req,context){return gateway(req,context);}
export async function gateway(req,context,storeFor){
  const url=new URL(req.url), route=url.pathname, post=req.method==='POST';
  if(route===CSV_ROUTE)return req.method==='GET'?csvResponse(context,storeFor):fail(405,'읽기 전용입니다.');
  const allowed=post ? /^\/api\/(session|votes|skip|withdrawals|reset)$/ : req.method==='GET' && /^\/api\/(health|state|leaderboard|questions\/[\w-]+\/result)$/;
  if(!allowed || !allowed.test(route))return fail(404,'지원하지 않는 API입니다.');
  const origin=req.headers.get('origin');
  if((origin && origin!==url.origin) || (post && (req.headers.get('x-bigyo-client')!=='web' || origin!==url.origin)))return fail(403,'서비스 화면에서 다시 시도해 주세요.');
  try{
    const upstream=new URL(process.env.BIGYO_API_ORIGIN || DEFAULT_API);
    if(upstream.protocol!=='https:' || upstream.username || upstream.password || upstream.pathname!=='/' || upstream.search || upstream.hash)return fail(503,'백엔드 주소를 확인해 주세요.');
    const dest=new URL(route,upstream.origin);if(route==='/api/session' && /^[a-f0-9]{24}$/.test(url.searchParams.get('ref')||''))dest.searchParams.set('ref',url.searchParams.get('ref'));
    const headers=new Headers({'Accept':'application/json','ngrok-skip-browser-warning':'1'});
    if(post){headers.set('X-Bigyo-Client','web');headers.set('Content-Type','application/json');headers.set('Origin',upstream.origin);}
    const token=(req.headers.get('cookie')||'').match(/(?:^|;\s*)bigyo_session=([\w-]{32,128})(?:;|$)/)?.[1];if(token)headers.set('Cookie','bigyo_session='+token);
    const body=post?await req.text():undefined;if(body && Buffer.byteLength(body)>4096)return fail(413,'요청이 너무 큽니다.');
    const out=await fetch(dest,{method:req.method,headers,body,redirect:'manual',signal:AbortSignal.timeout(10000)});
    if(!out.headers.get('content-type')?.includes('application/json'))return fail(503,'백엔드가 오프라인입니다. 잠시 후 다시 시도해 주세요.');
    const resHeaders=new Headers(responseHeaders);
    const fresh=out.headers.get('set-cookie')?.match(/^bigyo_session=([\w-]{32,128})(?:;|$)/)?.[1];if(fresh && route==='/api/session' && out.ok)resHeaders.set('Set-Cookie',`bigyo_session=${fresh}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`);
    // UI enrollment differs from analytics: a valid but stale cookie can be replaced by a new account.
    if(route==='/api/session' && out.ok)resHeaders.set('X-Bigyo-New-Session',String(Boolean(fresh && fresh!==token)));
    // Existing cookies (even stale valid-format ones) can never start a new cohort entry.
    // The practice build is local-only; also exclude same-origin practice-originated requests.
    let practice=false;
    try{practice=/^\/practice(?:\/|$)/.test(new URL(req.headers.get('referer')).pathname);}catch{}
    if(out.ok && !practice && ((route==='/api/session' && !token && fresh) || (route==='/api/votes' && token))){
      try{await observe(out,{route,hadCookie:Boolean(token),freshCookie:Boolean(fresh),qa:url.searchParams.get('bigyo_qa')==='1'},context,storeFor);}catch{console.warn('BIGYO cohort observation unavailable');}
    }
    return new Response(out.body,{status:out.status,headers:resHeaders});
  }catch{return fail(503,'백엔드에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.');}
}
