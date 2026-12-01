// Local-only validation of the actual offline CLI build; needs `unzip` on PATH.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const {functions}=JSON.parse(await readFile('.netlify/functions/manifest.json','utf8'));
assert.equal(functions.length,1);const [fn]=functions;
assert.equal(fn.name,'bigyo-api');assert.equal(fn.buildData.runtimeAPIVersion,2);
assert.deepEqual(fn.routes.map(r=>r.pattern),['/api/*']);assert.ok(new RegExp(fn.routes[0].expression).test('/api/final-daily.csv'));
const archive='.netlify/functions/bigyo-api.zip';
const item=file=>execFileSync('unzip',['-p',archive,file],{encoding:'utf8'});
const pkg=JSON.parse(item('node_modules/@netlify/blobs/package.json'));
assert.equal(pkg.version,JSON.parse(await readFile('package.json','utf8')).dependencies['@netlify/blobs']);
const entry=item('netlify/functions/bigyo-api.mjs');assert.ok(entry.includes('/api/final-daily.csv'));assert.ok(entry.includes('bigyo-final-dec2026-v1'));
const runtime=item('___netlify-bootstrap.mjs');for(const contract of ['NETLIFY_BLOBS_CONTEXT','uncachedEdgeURL','waitUntil'])assert.ok(runtime.includes(contract));
const live=await readFile('dist/index.html','utf8'),practice=await readFile('dist/practice/index.html','utf8');
assert.ok(live.includes('window.BIGYO_SERVER=true;'));assert.ok(!practice.includes('window.BIGYO_SERVER=true;'));assert.ok(practice.includes('bigyo-practice-only-v1'));
console.log(`Verified single Functions v2 gateway /api/* with native Blobs ${pkg.version}, fixed CSV route and separate practice build.`);
