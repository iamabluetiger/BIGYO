import {readFile,writeFile,mkdir} from 'node:fs/promises';
const html=await readFile('index.html','utf8');
const replace=(s,from,to)=>{if(s.split(from).length!==2)throw Error(`Expected one marker: ${from}`);return s.replace(from,to);};
const live=replace(replace(html,'<script>','<script>window.BIGYO_SERVER=true;'),'연결 후 다시 시도해 주세요.</p>','연결 후 다시 시도해 주세요.</p><p><a href="/practice/" style="color:inherit">서버 없이 예시 카드 체험하기</a> · 실제 투표에는 반영되지 않아요.</p>');
const practice=replace(replace(html,'<header class="header">','<aside style="padding:10px 14px;background:#c6fb68;color:#17221a;text-align:center;font:600 14px/1.5 system-ui">예시 체험 · 표시되는 비교 수치와 순위는 예시이며, 선택은 이 브라우저에만 저장됩니다. <a href="/" style="color:inherit">실서비스로</a></aside><header class="header">'),'bigyo-swipe-prototype-v1','bigyo-practice-only-v1');
await mkdir('dist/practice',{recursive:true});
await writeFile('dist/index.html',live);await writeFile('dist/practice/index.html',practice);
console.log('기말 서비스와 별도 예시 체험 화면 생성 완료');
