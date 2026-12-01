/* Standalone Apps Script (V8). Substitute the ID in the editor only, then run
 * BIGYO_setupFinal once as the clock owner. BIGYO_syncFinal is safe to retry.
 * Publish ONLY 기말_검증, not the workbook. No web-app deployment is needed.
 */
const BIGYO_FINAL26_ = Object.freeze({
  id: '__ORIGINAL_SHEET_ID__',
  url: 'https://bigyo-final-2026.netlify.app/api/final-daily.csv',
  names: ['기말_검증', '기말_일별DB'],
  header: ['date_kst','starts','activated_10m','pending_10m','qa_starts','qa_activated_10m'],
  days: ['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06','2026-12-07'],
  cutoff: Date.parse('2026-12-08T00:10:00+09:00'),
  owner: 'BIGYO_FINAL_202612_OWNER_V1', layout: 'BIGYO_FINAL_202612_LAYOUT_V1',
  prefix: 'BIGYO_FINAL_202612_V1.', handler: 'BIGYO_syncFinal'
});

function BIGYO_setupFinal() { return BIGYO_runFinal_(true); }
function BIGYO_syncFinal() { return BIGYO_runFinal_(false); }

function BIGYO_problemFinal_(text) {
  const err = new Error(text); err.bigyoPublic = text; throw err;
}
function BIGYO_stampFinal_(now) { return Utilities.formatDate(now, 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss'); }
function BIGYO_runFinal_(setup) {
  const c = BIGYO_FINAL26_;
  if (!/^[\w-]{20,}$/.test(c.id) || c.id.indexOf('__') === 0) BIGYO_problemFinal_('편집기에서 대상 스프레드시트 ID를 설정하세요.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return '다른 수집 실행 중';
  try {
    const props = PropertiesService.getScriptProperties();
    const base = c.prefix + c.id + '.';
    const book = SpreadsheetApp.openById(c.id);
    const sheets = BIGYO_claimFinal_(book);
    const saved = props.getProperty(base + 'good');
    const previous = saved ? JSON.parse(saved) : null;
    const repairing = !!props.getProperty(base + 'writing');
    if (!saved && !repairing && sheets[1].getRange('B5').getValue() !== '') {
      BIGYO_problemFinal_('저장 상태를 찾을 수 없습니다. 기존 일별 기록을 보호하기 위해 중단합니다.');
    }
    let fresh = false;
    for (let i = 0; i < sheets.length; i++) {
      if (BIGYO_metaFinal_(sheets[i], c.layout) !== 'ready') {
        BIGYO_styleFinal_(sheets[i], i);
        SpreadsheetApp.flush();
        sheets[i].addDeveloperMetadata(c.layout, 'ready', SpreadsheetApp.DeveloperMetadataVisibility.PROJECT);
        fresh = true;
      }
    }
    // A bounded journal repairs a timeout between writes to the two tabs. The
    // committed snapshot changes only AFTER both tabs have been written/flushed.
    if (fresh || repairing || (!previous && sheets[0].getRange('B19').getValue() === '')) {
      BIGYO_renderFinal_(sheets, previous); SpreadsheetApp.flush();
      if (repairing) props.deleteProperty(base + 'writing');
    }
    if (previous && previous.final) {
      BIGYO_clockFinal_(props, base, false); return '최종 확정 완료';
    }
    if (setup) BIGYO_clockFinal_(props, base, true); // install before attempting the URL
    const requested = new Date(); // A request started before the cutoff cannot finalize.
    let writing = false;
    try {
      const rows = BIGYO_readCsvFinal_(requested, previous);
      const totals = BIGYO_totalsFinal_(rows);
      const ended = requested.getTime() >= c.cutoff;
      const p = ended && totals[0] > 0 ? BIGYO_tailFinal_(sheets[1], totals[0], totals[1]) : null;
      const next = {rows: rows, stamp: BIGYO_stampFinal_(new Date()), final: ended, p: p};
      props.setProperty(base + 'writing', '1'); writing = true;
      BIGYO_renderFinal_(sheets, next); SpreadsheetApp.flush();
      props.setProperty(base + 'good', JSON.stringify(next)); writing = false;
    } catch (err) {
      if (writing) { BIGYO_renderFinal_(sheets, previous); SpreadsheetApp.flush(); props.deleteProperty(base + 'writing'); }
      const reason = err.bigyoPublic || '통신·계산·저장 오류'; // do not publish URLs, IDs, response bodies or exception text
      const status = (previous ? '갱신 실패 · 이전 성공 자료 유지' : '수집 대기 · 아직 성공한 수집 없음') + ' | ' + BIGYO_stampFinal_(new Date()) + ' KST | ' + reason;
      sheets[0].getRange('B19').setValue(status); SpreadsheetApp.flush();
      if (setup) { console.warn(status); return status; }
      throw new Error(status); // visible in the Apps Script execution history; clock stays installed
    }
    props.deleteProperty(base + 'writing');
    if (requested.getTime() >= c.cutoff) BIGYO_clockFinal_(props, base, false);
    return requested.getTime() >= c.cutoff ? '최종 확정 완료' : '일별 수집 성공';
  } finally { lock.releaseLock(); }
}

// The registry and exact trigger UID prevent removal of pre-existing clocks,
// including another clock using the same handler. A different installer never
// replaces a registered owner. No legacy triggers or legacy sheets are changed.
function BIGYO_clockFinal_(props, base, install) {
  const key = base + 'clock';
  const local = PropertiesService.getUserProperties();
  const stored = props.getProperty(key);
  if (stored) {
    const hit = ScriptApp.getProjectTriggers().find(t => t.getUniqueId() === stored && t.getHandlerFunction() === BIGYO_FINAL26_.handler && t.getTriggerSource() === ScriptApp.TriggerSource.CLOCK);
    if (hit) { if (install) return; ScriptApp.deleteTrigger(hit); }
    else if (local.getProperty(key) !== stored) {
      if (install) BIGYO_problemFinal_('이미 다른 계정에서 자동 수집을 등록했습니다.');
      return; // original owner's next tick cleans up after a manual finalization
    }
    props.deleteProperty(key); local.deleteProperty(key);
  }
  if (install) {
    const trigger = ScriptApp.newTrigger(BIGYO_FINAL26_.handler).timeBased().everyMinutes(15).create();
    try { props.setProperty(key, trigger.getUniqueId()); local.setProperty(key, trigger.getUniqueId()); }
    catch (err) { ScriptApp.deleteTrigger(trigger); props.deleteProperty(key); throw err; }
  }
}

function BIGYO_metaFinal_(sheet, key) {
  const items = sheet.getDeveloperMetadata().filter(m => m.getKey() === key && m.getVisibility() === SpreadsheetApp.DeveloperMetadataVisibility.PROJECT);
  return items.length === 1 ? items[0].getValue() : (items.length ? 'conflict' : null);
}
function BIGYO_claimFinal_(book) {
  const c = BIGYO_FINAL26_;
  const list = c.names.map(name => book.getSheetByName(name)); // never enumerate or read historical sheets
  const owned = list.map((s, i) => {
    if (!s) return false;
    const mark = BIGYO_metaFinal_(s, c.owner);
    if (mark === c.names[i]) return true;
    // isBlank also treats a formula returning an empty string as content.
    if (mark !== null || s.getLastRow() || s.getLastColumn() || s.getCharts().length || s.getImages().length || s.getDrawings().length || !s.getDataRange().isBlank()) {
      BIGYO_problemFinal_('이름 충돌: ' + c.names[i] + ' 탭은 이 스크립트 소유가 아닙니다. 아무 데이터도 변경하지 않았습니다.');
    }
    return false;
  }); // preflight BOTH names before touching either
  return list.map((s, i) => {
    const sheet = s || book.insertSheet(c.names[i]);
    if (!owned[i]) sheet.addDeveloperMetadata(c.owner, c.names[i], SpreadsheetApp.DeveloperMetadataVisibility.PROJECT);
    return sheet;
  });
}

function BIGYO_readCsvFinal_(requested, previous) {
  const c = BIGYO_FINAL26_;
  const reply = UrlFetchApp.fetch(c.url, {method: 'get', followRedirects: false, muteHttpExceptions: true,
    headers: {Accept: 'text/csv', 'Cache-Control': 'no-cache'}});
  if (reply.getResponseCode() !== 200) BIGYO_problemFinal_('CSV 응답 HTTP ' + reply.getResponseCode());
  const body = reply.getContentText('UTF-8').replace(/^\uFEFF/, '').replace(/\r?\n$/, '');
  if (!body || body.length > 8192) BIGYO_problemFinal_('CSV 크기 오류');
  let cells;
  try { cells = Utilities.parseCsv(body); } catch (err) { BIGYO_problemFinal_('CSV 형식 오류'); }
  if (!cells.length || cells[0].length !== c.header.length || cells[0].some((v, i) => v !== c.header[i])) BIGYO_problemFinal_('CSV 열 이름·순서 불일치');
  const today = Utilities.formatDate(requested, 'Asia/Seoul', 'yyyy-MM-dd');
  const expected = c.days.filter(d => d <= today);
  if (!expected.length || cells.length !== expected.length + 1) BIGYO_problemFinal_('측정일 누락 또는 범위 밖 행');
  const rows = cells.slice(1).map((r, i) => {
    if (r.length !== 6 || r[0] !== expected[i]) BIGYO_problemFinal_('날짜 순서·중복·열 개수 오류');
    const values = r.slice(1).map(v => {
      if (!/^(0|[1-9][0-9]*)$/.test(v) || !Number.isSafeInteger(Number(v))) BIGYO_problemFinal_('집계값이 유효한 비음수 정수가 아닙니다.');
      return Number(v);
    });
    const [n, x, pending, qn, qx] = values;
    if (x > n || pending > n - x || qx > qn) BIGYO_problemFinal_('분모·분자·대기 수 불일치');
    const maturity = Date.parse(r[0] + 'T00:00:00+09:00') + (24 * 60 + 10) * 60000;
    if (requested.getTime() >= maturity && pending !== 0) BIGYO_problemFinal_('관찰 종료일에 미확정 세션이 남았습니다.');
    const old = previous && previous.rows[i];
    if (old && [1,2,4,5].some(j => values[j - 1] < old[j])) BIGYO_problemFinal_('누적 집계가 이전 성공값보다 작습니다.');
    return [r[0]].concat(values);
  });
  if (previous && rows.length < previous.rows.length) BIGYO_problemFinal_('이전 성공 날짜가 누락되었습니다.');
  BIGYO_totalsFinal_(rows); return rows;
}
function BIGYO_totalsFinal_(rows) {
  const sum = [0,0,0,0,0];
  rows.forEach(r => sum.forEach((v, j) => { sum[j] = v + r[j + 1]; }));
  if (!sum.every(Number.isSafeInteger)) BIGYO_problemFinal_('누계가 정수 정밀도 범위를 넘었습니다.');
  return sum;
}
function BIGYO_tailFinal_(db, n, x) {
  if (x === 0) return 1;
  // Count failures: P(X >= x | n,.30) = P(Y <= n-x | n,.70). No 1-CDF cancellation.
  // A single reserved scratch cell; ONLY the numeric result is persisted/published.
  const cell = db.getRange('F22');
  try {
    for (const sep of [',',';']) { // accept either workbook argument separator
      try {
        cell.setFormula('=BINOMDIST(' + [n-x,n,'70%','TRUE'].join(sep) + ')');
        SpreadsheetApp.flush();
        const p = cell.getValue();
        if (typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 1) return p;
      } catch (err) { /* try alternate separator; report only a public-safe error */ }
    }
    BIGYO_problemFinal_('정확 이항검정 계산 실패');
  } finally { cell.clearContent(); }
}

function BIGYO_styleFinal_(s, role) {
  const db = role === 1, cols = db ? 6 : 4;
  const R = a => s.getRange(a);
  const full = (row, text) => { const r = s.getRange(row,1,1,cols); r.merge(); r.getCell(1,1).setValue(text); return r; };
  const band = (row, text) => full(row,text).setBackground('#12474b').setFontColor('#ffffff').setFontWeight('bold');
  const pair = (row, name, text) => {
    s.getRange(row,1).setValue(name).setFontWeight('bold').setFontColor('#165b60');
    const right = s.getRange(row,2,1,cols-1); right.merge(); if (text) right.getCell(1,1).setValue(text);
  };
  const header = a => R(a).setBackground('#d6ebe7').setFontColor('#153c40').setFontWeight('bold').setHorizontalAlignment('center');
  s.setHiddenGridlines(true); s.setTabColor(db ? '#77918c' : '#168375');
  const used = s.getRange(1,1,db ? 22 : 32,cols);
  used.setFontFamily('Arial').setFontSize(10).setFontColor('#18373b').setBackground('#f7faf9').setWrap(true).setVerticalAlignment('middle');
  s.setRowHeights(1,db ? 22 : 32,28);
  s.setRowHeight(1,46); full(1, db ? 'BIGYO  /  기말 일별 집계 DB' : 'BIGYO  /  첫 10분의 투표 전환').setBackground('#102e38').setFontColor('#ffffff').setFontSize(18).setFontWeight('bold');
  if (db) {
    s.setColumnWidth(1,145); s.setColumnWidths(2,5,157); s.setFrozenRows(4);
    full(2,'2026.12.01 ~ 12.07  |  시작일 기준 KST  |  집계값 전용 · 동일 날짜는 같은 행에 갱신');
    R('A4:F4').setValues([BIGYO_FINAL26_.header]); header('A4:F4');
    R('A5:A11').setNumberFormat('@'); R('B5:F11').setNumberFormat('#,##0');
    band(13,'필드 정의  /  QA 열은 공개 지표에 합산하지 않음');
    const defs = [
      ['date_kst','신규 세션이 실제 시작된 한국 날짜. 12/1은 계측 배포 시점부터.'],
      ['starts','QA 제외 신규 무쿠키 세션 시작 수. 사람 수가 아님.'],
      ['activated_10m','해당 starts 중 시작 후 10분 이내 첫 유효 투표가 서버에서 인정된 세션 수.'],
      ['pending_10m','해당 starts 중 유효 투표가 아직 없고 10분 관찰창이 끝나지 않은 수.'],
      ['qa_starts','별도로 표식된 QA 시작 수. starts·공개 분모에서 제외.'],
      ['qa_activated_10m','QA 시작 중 10분 이내 활성 세션 수. 공개 분자에서 제외.']
    ];
    defs.forEach((d,i) => pair(14+i,d[0],d[1]));
    full(20,'시드·데모 투표 제외. 원시 세션 또는 투표 식별자를 저장하지 않음.');
    return;
  }
  [182,182,176,180].forEach((w,i) => s.setColumnWidth(i+1,w)); s.setFrozenRows(2);
  full(2,'기말 행동 검증  |  2026년 12월 1~7일  |  Asia/Seoul (KST)').setBackground('#dfefeb').setFontWeight('bold');
  band(4,'01   검증 설계');
  pair(5,'질문','BIGYO를 처음 시작한 세션 중 10분 안에 투표한 비율이 잠정 기준 30%를 넘는가?');
  pair(6,'시작 / 마감','12/1 실제 계측 배포 시점부터 12/7 23:59:59까지의 시작 세션. 마지막 관찰은 12/8 00:10 KST 종료.');
  pair(7,'분모 n','Netlify에서 기존 세션 쿠키 없이 새로 시작한 비QA 세션 전체. 고유 인원수가 아님.');
  pair(8,'분자 x','분모 중 시작 후 10분 이내 서버가 첫 유효 투표를 인정한 세션 수. 반복 투표는 추가하지 않음.');
  pair(9,'제외 / 단위','QA·시드(데모) 제외. 클릭이 아닌 실제 투표 행동을 세션 단위로 집계하며 개인을 식별하지 않음.');
  pair(10,'가설 / 기준','잠정 기준 30%  |  H₀: p ≤ 0.30  ·  H₁: p > 0.30  |  유의수준 α = 0.05');
  pair(11,'판정 시점','고정 마감 후 정확 이항검정(우측 단측) 1회. 진행 중 전환율에는 아직 관찰 중인 시작도 포함.');
  s.setRowHeights(5,7,39);
  band(13,'02   코호트 전체  /  QA 제외');
  R('A14:D14').setValues([['유효 시작 n','10분 내 활성 x','관측 전환율 x/n','10분 관찰 중']]); header('A14:D14');
  R('A15:D15').setFontSize(15).setFontWeight('bold').setHorizontalAlignment('center').setNumberFormat('#,##0'); R('C15').setNumberFormat('0.0%');
  pair(16,'검정 결과',''); pair(17,'단측 p값',''); pair(18,'마지막 성공 (KST)',''); pair(19,'수집 상태','');
  s.setRowHeight(16,40); s.setRowHeight(19,42); R('B18').setNumberFormat('@');
  band(21,'03   일별 관측 기록  /  세션 시작일 기준');
  R('A22:D22').setValues([['시작일 (KST)','유효 시작 n','10분 내 활성 x','10분 관찰 중']]); header('A22:D22');
  R('A23:A29').setNumberFormat('@'); R('B23:D29').setNumberFormat('#,##0');
  for (let i = 0; i < 7; i += 2) s.getRange(23+i,1,1,4).setBackground('#eaf3f0');
  full(30,'빈칸 = 아직 확인된 자료 없음. 0 = 정상 수집으로 확인한 0건.');
  full(31,'관찰 중은 아직 활성화되지 않은 신규 세션의 부분집합이며, 활성 수와 겹치지 않습니다.');
  full(32,'자료: Netlify 일별 집계  |  15분 주기  |  첫날은 배포 전 시간이 포함되지 않습니다.');
}

function BIGYO_renderFinal_(sheets, good) {
  const pub = sheets[0], db = sheets[1], rows = good ? good.rows : [];
  // Stable row offsets keyed by the seven validated dates, not appendRow.
  const dbValues = BIGYO_FINAL26_.days.map((d,i) => rows[i] || ['','','','','','']);
  const publicValues = BIGYO_FINAL26_.days.map((d,i) => rows[i] ? rows[i].slice(0,4) : [d,'','','']);
  db.getRange('A5:F11').setValues(dbValues); pub.getRange('A23:D29').setValues(publicValues);
  const sum = BIGYO_totalsFinal_(rows), n = sum[0], x = sum[1];
  pub.getRange('A15:D15').setValues([good ? [n,x,n ? x/n : '산출 불가',sum[2]] : ['수집 대기','수집 대기','수집 대기','수집 대기']]);
  const ended = good && good.final;
  const verdict = !ended ? '고정 마감 전 · 검정하지 않음' : !n ? '검정 불가 · 분모가 0입니다.' : good.p <= 0.05 ? 'H₀ 기각 · 전환율이 30%를 초과한다는 근거가 있습니다.' : 'H₀ 기각 못함 · 30% 초과 근거가 부족하며, H₀가 참임을 뜻하지 않습니다.';
  pub.getRange('B16').setValue(good ? verdict : '수집 대기 · 검정하지 않음');
  const pCell = pub.getRange('B17');
  pCell.setNumberFormat(ended && n && good.p < 0.001 ? '0.000E+00' : '0.000000');
  pCell.setValue(!ended ? '고정 마감 후 공개' : !n ? '해당 없음 (n = 0)' : good.p === 0 ? '0 아님 (수치 정밀도 미만)' : good.p);
  pub.getRange('B18').setValue(good ? good.stamp : '성공 기록 없음');
  pub.getRange('B19').setValue(!good ? '수집 대기' : ended ? '최종 확정 · 관찰 종료' : '진행 중 · 검증된 CSV 반영');
}
