#!/usr/bin/env node
/* BIGYO | aggregate-only | Node.js 18+ (no npm packages)
   1. Private existing exports (no network):
      node BIGYO-reproduce.mjs --offline /private/folder > aggregate.csv
      Expected files: visitors.csv, events.csv, tab_final.csv; UTF-8, with headers.
   2. Anonymous public Google Sheets (curl required):
      Set BIGYO_SHEET_URL locally to the original Google Sheets edit URL, then:
      node BIGYO-reproduce.mjs --public > aggregate.csv
      Source URL intentionally not embedded. No auth, cookies, raw caches or raw output.
   3. Offline p-value verification with ONLY the shareable CSV (not cohort reconstruction):
      node BIGYO-reproduce.mjs --check BIGYO-aggregate.csv
   Fixed snapshot cutoff in KST. Upstream edits can change a re-export. Snapshot includes
   only the three expected tabs. Status flags and raw-row counts describe the full export;
   analysis endpoints filter timed data. tab_final has no timestamp: no historical dating.
   Never place raw exports in the shareable folder. Do not share the original Sheet URL.
*/
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {isIP} from 'node:net';
const stop = m => {throw new Error(m)};
const fail = () => stop('Unexpected data format; stopped without printing raw values.');
const src={visitors:['id','landingUrl','ip','referer','time_stamp','utm','device'],events:['id','event','tab','utm','time_stamp'],tab_final:['id','email','advice']};
const gids={visitors:'0',events:'1500866274',tab_final:'33512844'};
const allowed=new Set(['dcinside','fmkorea','everytime'].map(k=>k+'_launch_20261030_v1'));
const lower='2026-10-30T00:00:00+09:00', upper='2026-12-01T13:00:00+09:00';
const start=Date.parse(lower), end=Date.parse(upper), day=86400000;
function csv(text){ // RFC 4180, BOM, CRLF and quoted newlines. Fail closed on malformed input.
 text=text.replace(/^\uFEFF/,'');let rs=[],r=[],s='',quoted=false,closed=false;
 const field=()=>{r.push(s);s='';closed=false}; const row=()=>{field();if(r.some(v=>v.trim()!==''))rs.push(r);r=[]};
 for(let i=0;i<text.length;i++){let c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){s+='"';i++}else{quoted=false;closed=true}}else s+=c;continue}if(c===','){field()}else if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;row()}else if(c==='"'&&s===''&&!closed){quoted=true}else if(closed||c==='"'){fail()}else{s+=c}}
 if(quoted)fail();if(r.length||s||closed)row();return rs;
}
function data(text,name){const [h,...rs]=csv(text),exp=src[name];if(!h||h.length!==exp.length||exp.some(k=>!h.includes(k)))fail();return rs.map(r=>{if(r.length!==h.length)fail();return Object.fromEntries(h.map((k,i)=>[k,r[i].trim()]))})}
function load(mode,loc){let key=null;if(mode==='--public'){let u;try{u=new URL(process.env.BIGYO_SHEET_URL)}catch{stop('Set BIGYO_SHEET_URL privately to the original edit URL.')}if(u.protocol!=='https:'||u.hostname!=='docs.google.com')stop('Expected a Google Sheets HTTPS URL.');key=u.pathname.match(/^\/spreadsheets\/d\/([a-zA-Z0-9_-]+)(?:\/|$)/)?.[1];if(!key)stop('Expected a Google Sheets document path.')}
 let db={};for(const name of Object.keys(src)){let t;try{t=mode==='--public'?execFileSync('curl',['-q','--fail','--silent','--location','--proto','=https','--proto-redir','=https','--max-time','45',`https://docs.google.com/spreadsheets/d/${key}/export?format=csv&gid=${gids[name]}`],{encoding:'utf8',maxBuffer:16*1024*1024,stdio:['ignore','pipe','ignore']}):readFileSync(join(loc,name+'.csv'),'utf8')}catch{stop('Could not read a required export. No raw input was written.')} db[name]=data(t,name)}return db;
}
// Bare Google timestamps are interpreted as Korea Standard Time, never host-local time.
function timestamp(v){const m=/^(\d{4})-(\d{2})-(\d{2}) (\d{1,2}):(\d{2}):(\d{2})$/.exec(v);if(!m)fail();const a=`${m[1]}-${m[2]}-${m[3]}T${m[4].padStart(2,'0')}:${m[5]}:${m[6]}`;const t=Date.parse(a+'+09:00');if(!Number.isFinite(t)||new Date(t+9*3600000).toISOString().slice(0,19)!==a)fail();return t}
const kst=t=>new Date(t+9*3600000).toISOString().slice(0,19)+'+09:00';
const dateSpan=arr=>{if(!arr.length)return '';let lo=Infinity,hi=-Infinity;for(const r of arr){lo=Math.min(lo,r.t);hi=Math.max(hi,r.t)}return kst(lo).slice(0,10)+'/'+kst(hi).slice(0,10)};
// Exact rational tail at boundary 1/10: sum_i choose(n,i) 9^(n-i) / 10^n.
function tail(n,k){if(!Number.isSafeInteger(n)||!Number.isSafeInteger(k)||n<=0||k<0||k>n||n>10000)stop('Invalid/unsupported binomial count.');let term=9n**BigInt(n),sum=term;for(let i=1;i<=k;i++){term=term*BigInt(n-i+1)/(9n*BigInt(i));sum+=term}if(sum===10n**BigInt(n))return '1';return ('0.'+String(sum).padStart(n,'0')).replace(/0+$/,'')}
const keys=['analysis','window_start_kst','cutoff_kst','endpoint','visit_order','visitor_ids','channel_ids','exposed_ids','no_qualifying_view_ids','immature_excluded_ids','n','k','rate_pct','null_boundary','alternative','alpha','p_exact','nominal_decision'];
function cohort(vis,ev,cut,endpoint,strict){const any=vis.filter(r=>r.id&&r.t>=start&&r.t<=cut),events=ev.filter(r=>r.id&&r.t>=start&&r.t<=cut),uniq=new Set(any.map(r=>r.id)),firstVisit=new Map();
 // In-memory join keys only. No IP, device or contact data is used to identify a person.
 for(const r of any){if(!allowed.has(r.utm))continue;let by=firstVisit.get(r.id);if(!by){by=new Map;firstVisit.set(r.id,by)}by.set(r.utm,Math.min(r.t,by.get(r.utm)??Infinity))}
 const views=new Map(),eligibleEvents=events.filter(r=>firstVisit.get(r.id)?.has(r.utm)&&(!strict||firstVisit.get(r.id).get(r.utm)<=r.t));
 for(const r of eligibleEvents){if(r.event!=='cta_view')continue;const old=views.get(r.id);if(old&&r.t===old.t&&old.utm!==r.utm)stop('Ambiguous first-exposure attribution.');if(!old||r.t<old.t)views.set(r.id,r)}
 const eligible=new Map([...views].filter(([,r])=>endpoint==='cumulative'||r.t+day<=cut)),success=new Set();
 for(const r of eligibleEvents){const v=eligible.get(r.id);if(r.event==='cta_click'&&v&&r.utm===v.utm&&r.t>=v.t&&(endpoint==='cumulative'||r.t<=v.t+day))success.add(r.id)}
 const n=eligible.size,k=success.size,p=n?tail(n,k):'';return [uniq.size,firstVisit.size,views.size,firstVisit.size-views.size,views.size-n,n,k,n?(100*k/n).toFixed(8):'','0.10','less','0.05',p,n?(Number(p)<=0.05?'reject_exploratory':'do_not_reject'):'not_testable'];
}
function run(db){for(const name of ['visitors','events'])for(const r of db[name])r.t=timestamp(r.time_stamp);let V=db.visitors,E=db.events,F=db.tab_final;let capped=E.filter(r=>r.t>=start&&r.t<=end);const last=capped.reduce((a,r)=>Math.max(a,r.t),-Infinity);if(!isFinite(last))stop('No event within the analysis period.');let specs=[['main_24h',end,'24h',false],['sensitivity_visit_order',end,'24h',true],['sensitivity_last_logged_event',last,'24h',false],['oct31_mature_24h',Date.parse('2026-10-31T18:42:59+09:00'),'24h',false],['nov01_cumulative',Date.parse('2026-11-01T11:48:59+09:00'),'cumulative',false],['nov01_mature_24h',Date.parse('2026-11-01T11:48:59+09:00'),'24h',false]];
 // Date-only public metadata: do not disclose a single event's timestamp even for last-event sensitivity.
 const extraKeys=['export_visit_rows','export_event_rows','export_submit_rows_undated','export_visit_days_kst','export_event_days_kst','filled_visitor_fields','filled_event_fields','filled_submission_fields','ip_literal_present'];const filled=(name)=>src[name].filter(k=>db[name].some(r=>r[k]!=='')).join('|')||'none';let lines=[[...keys,...extraKeys]];for(const [name,cut,point,strict] of specs){const meta=name==='main_24h'?[V.length,E.length,F.length,dateSpan(V),dateSpan(E),filled('visitors'),filled('events'),filled('tab_final'),V.some(r=>isIP(r.ip)!==0)?'yes':'no']:extraKeys.map(()=> '');lines.push([name,lower,name==='sensitivity_last_logged_event'?kst(cut).slice(0,10)+' last event':kst(cut),point,strict?'required':'not_required',...cohort(V,E,cut,point,strict),...meta])}return lines.map(r=>r.join(',')).join('\n')+'\n';
}
function check(file){let text;try{text=readFileSync(file,'utf8')}catch{stop('Cannot open aggregate CSV.')}const [h,...rows]=csv(text);if(!h||!rows.length||!['analysis','n','k','p_exact'].every(k=>h.includes(k)))fail();for(const r of rows){const g=k=>r[h.indexOf(k)];if(!/^\d+$/.test(g('n'))||!/^\d+$/.test(g('k')))fail();if(tail(Number(g('n')),Number(g('k')))!==g('p_exact'))stop('Aggregate p-value mismatch.')}console.log('Exact tails verified for '+rows.length+' aggregate analyses (no raw inputs).')}
try{const [mode,arg,...rest]=process.argv.slice(2);if(rest.length||!['--public','--offline','--check'].includes(mode)||(mode!=='--public'&&!arg)||(mode==='--public'&&arg))stop('Usage: --public | --offline PRIVATE_EXPORT_DIR | --check SHAREABLE_CSV');if(mode==='--check')check(arg);else process.stdout.write(run(load(mode,arg)))}catch(e){console.error(e instanceof Error && e.constructor===Error ? e.message : 'Stopped safely; raw values suppressed.');process.exitCode=1}
