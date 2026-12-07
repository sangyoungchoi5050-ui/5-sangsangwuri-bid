// api/bids.js — 나라장터 입찰공고 수집 (조달청 공공데이터 OpenAPI)
//
// 2026-11-10 개정 스펙 반영
//  - 서비스 경로: /1230000/ad/BidPublicInfoService02
//  - 오퍼레이션명: ...02 (예: getBidPblancListInfoServc02, getBidPblancListInfoServcPPSSrch02)
//  - 모든 오퍼레이션의 요청 조회기간 상한: 1개월 → 7일 (초과 시 resultCode 07 "입력범위값 초과")
//    → 이 파일은 요청 기간을 7일 단위 창(window)으로 잘라 호출하고 결과를 합친다.
//  - 기관명 조건은 '나라장터검색조건' 오퍼레이션(...PPSSrch02)의 ntceInsttNm 파라미터로 서버에서 좁힌다.
//
// 서비스키는 코드/문서에 넣지 않는다. 환경변수 DATA_GO_KR_KEY 만 읽는다.

const BASE = 'https://apis.data.go.kr/1230000/ad/BidPublicInfoService02';
const WINDOW_DAYS = 7;          // 개정 스펙의 최대 조회기간
const ROWS_PER_PAGE = 100;      // 포털 1회 응답 상한
const MAX_ROWS = 300;           // 이 함수가 한 번에 돌려주는 최대 건수(응답 크기·시간 보호)
const MAX_PAGES_PER_WINDOW = 5; // 한 조회창에서 최대 페이지 수
const MAX_CALLS = 20;           // 포털 일일 트래픽(상세기능별 1,000건) 보호용 호출 상한
const DAYS_MAX = 90;
const TIME_BUDGET_MS = 24000;   // 함수 전체 시간 예산(vercel.json maxDuration 30초 안에서 끝내기 위함)
const MIN_WINDOW_MS = 6000;     // 새 조회창을 시작하려면 남아 있어야 하는 최소 시간(깊은 페이지는 7~12초 소요)
const DEEP_PAGE_MIN_MS = 10000; // 깊은(최신) 페이지를 시도하려면 남아 있어야 하는 최소 시간
const REQ_TIMEOUT_MS = 15000;   // 포털 1회 호출 제한시간

const OPS = {
  cnstwk: { list: 'getBidPblancListInfoCnstwk02', search: 'getBidPblancListInfoCnstwkPPSSrch02', name: '공사' },
  servc:  { list: 'getBidPblancListInfoServc02',  search: 'getBidPblancListInfoServcPPSSrch02',  name: '용역' },
  thng:   { list: 'getBidPblancListInfoThng02',   search: 'getBidPblancListInfoThngPPSSrch02',   name: '물품' }
};

// 포털 resultCode → 사용자에게 보여줄 문구
const CODE_MSG = {
  '07': '조회기간이 7일을 넘었습니다(7일 단위로 자동 분할되어야 합니다)',
  '10': '요청 파라미터 형식이 올바르지 않습니다',
  '20': '일일 트래픽 한도를 넘었습니다',
  '22': '일일 트래픽 한도를 넘었습니다',
  '30': '등록되지 않은 서비스키입니다(활용신청·키 확인 필요)',
  '31': '서비스키 사용기간이 만료되었습니다',
  '32': '등록되지 않은 도메인입니다',
  '99': '요청값이 올바르지 않습니다'
};

const pad = n => String(n).padStart(2, '0');
const stamp = (d, endOfDay) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${endOfDay ? '2359' : '0000'}`;

// 요청 기간을 7일 단위 창으로 자른다. 최신 창 → 과거 창 순서.
function windows(from, to) {
  const out = [];
  let end = new Date(to);
  end.setHours(23, 59, 0, 0);
  while (end >= from && out.length < 40) {
    const start = new Date(end);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (WINDOW_DAYS - 1));
    const s = start < from ? new Date(from) : start;
    out.push({ s, e: new Date(end) });
    const prev = new Date(start);
    prev.setDate(prev.getDate() - 1);
    prev.setHours(23, 59, 0, 0);
    end = prev;
  }
  return out;
}

// JSON 모드에서 body.items 는 배열로 온다. (XML 모드의 items.item 구조도 함께 처리)
function itemsOf(body) {
  const it = body && body.items;
  if (!it) return [];
  if (Array.isArray(it)) return it;
  if (Array.isArray(it.item)) return it.item;
  if (it.item) return [it.item];
  return [];
}

function apiError(json) {
  const legacy = json && json.OpenAPI_ServiceResponse && json.OpenAPI_ServiceResponse.cmmMsgHeader;
  if (legacy) {
    const code = String(legacy.returnReasonCode || '');
    return { code, message: CODE_MSG[code] || legacy.returnAuthMsg || legacy.errMsg || 'API 오류' };
  }
  const err = json && (json['nkoneps.com.response.ResponseError'] || json.ResponseError);
  if (err && err.header) {
    const code = String(err.header.resultCode || '');
    return { code, message: CODE_MSG[code] || err.header.resultMsg || 'API 오류' };
  }
  return null;
}

async function fetchPage(key, opName, params, pageNo, timeoutMs) {
  const qs = new URLSearchParams({
    serviceKey: key,
    type: 'json',
    numOfRows: String(ROWS_PER_PAGE),
    pageNo: String(pageNo),
    inqryDiv: '1'
  });
  for (const [k, v] of Object.entries(params)) qs.set(k, v);

  const r = await fetch(`${BASE}/${opName}?${qs.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(Math.max(1000, timeoutMs || REQ_TIMEOUT_MS))
  });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); }
  catch { throw new Error(`응답 파싱 실패 (HTTP ${r.status})`); }

  const bad = apiError(json);
  if (bad) { const e = new Error(bad.message); e.code = bad.code; throw e; }

  const resp = json.response;
  if (!resp || !resp.header || String(resp.header.resultCode) !== '00') {
    const e = new Error(resp && resp.header ? (resp.header.resultMsg || '알 수 없는 응답') : '알 수 없는 응답');
    e.code = resp && resp.header ? String(resp.header.resultCode || '') : '';
    throw e;
  }
  const body = resp.body || {};
  return {
    items: itemsOf(body),
    total: Number(body.totalCount || 0)
  };
}

// 한 조회창(≤7일)에서 최신 페이지부터 가져온다.
async function fetchWindow(key, opName, win, ntce, budget, state) {
  const params = {
    inqryBgnDt: stamp(win.s, false),
    inqryEndDt: stamp(win.e, true)
  };
  if (ntce) params.ntceInsttNm = ntce;

  state.calls++;
  const first = await fetchPage(key, opName, params, 1, state.timeoutMs());
  const pages = Math.max(1, Math.ceil(first.total / ROWS_PER_PAGE));
  // 100건 이하이면 그것으로 끝.
  if (pages === 1) return { items: first.items, total: first.total, partial: false };
  // 남은 호출·시간 예산이 깊은 페이지에 못 미치면 첫 페이지 결과만 쓴다(일부만 수집).
  if (state.remainingCalls() < 1 || state.timeoutMs() < DEEP_PAGE_MIN_MS) {
    return { items: first.items, total: first.total, partial: true };
  }

  // 100건을 넘으면 뒤(최신) 페이지부터 채운다. 예산·상한 안에서만 호출.
  const want = Math.max(1, Math.min(pages, MAX_PAGES_PER_WINDOW, state.remainingCalls(),
    Math.ceil((budget || ROWS_PER_PAGE) / ROWS_PER_PAGE)));
  const pageNos = [];
  for (let i = 0; i < want; i++) pageNos.push(pages - i);

  const settled = await Promise.allSettled(pageNos.map(p => {
    state.calls++;
    return fetchPage(key, opName, params, p, state.timeoutMs());
  }));

  const items = [];
  let failed = 0;
  for (const s of settled) {
    if (s.status === 'fulfilled') items.push(...s.value.items);
    else failed++;
  }
  // 깊은 페이지가 일부·전부 실패해도 첫 페이지 결과는 살린다(한 창 실패가 전체 실패가 되지 않게).
  return { items: items.length ? items : first.items, total: first.total, partial: failed > 0 };
}

// 여러 조회창을 순서대로(최신 창 → 과거 창) 수집한다.
// - 남은 행/호출/시간 예산 안에서만 호출한다.
// - 중간 창이 실패해도 이미 모은 건이 있으면 부분 결과로 넘긴다(앞은 성공, 뒤는 포기).
async function collect(key, opName, wins, ntce, state, ctx, safe) {
  let remaining = MAX_ROWS;
  const out = [];
  for (const win of wins) {
    if (remaining <= 0) { ctx.truncated = true; break; }
    if (state.remainingCalls() < 1) { ctx.truncated = true; ctx.warnings.push('호출 상한 도달'); break; }
    if (state.outOfTime()) { ctx.truncated = true; ctx.warnings.push('시간 예산 초과 — 최근 구간까지만 수집'); break; }
    let r;
    try {
      r = await fetchWindow(key, opName, win, ntce, remaining, state);
    } catch (e) {
      if (out.length) {
        ctx.truncated = true;
        ctx.warnings.push(`일부 조회 실패(${safe(e.message)}) — 수집된 ${out.length}건만 표시`);
        break;
      }
      throw e;
    }
    out.push(...r.items);
    remaining = MAX_ROWS - out.length;
    if (r.partial || r.total > r.items.length) ctx.truncated = true;
    if (r.partial) ctx.warnings.push(`${stamp(win.s, false).slice(0, 8)}~${stamp(win.e, false).slice(0, 8)} 구간은 일부만 수집`);
  }
  return out;
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');

  // 키는 호출 시점에 환경변수에서만 읽는다(코드·리포지토리에 저장 금지).
  const KEY = process.env.DATA_GO_KR_KEY || '';
  const safe = m => String(m == null ? '' : m).split(KEY).join('***');

  if (!KEY) {
    return res.status(500).json({
      ok: false,
      error: 'DATA_GO_KR_KEY not set',
      hint: 'Vercel 프로젝트 Settings → Environment Variables 에 DATA_GO_KR_KEY 를 넣어 주세요(공공데이터포털 일반 인증키).'
    });
  }

  const op = String((req.query && req.query.op) || 'servc').trim();
  if (!OPS[op]) return res.status(400).json({ ok: false, error: 'invalid op' });

  let days = parseInt((req.query && req.query.days) || '10', 10);
  if (!Number.isFinite(days)) days = 10;
  days = Math.min(DAYS_MAX, Math.max(1, days));

  const ntce = String((req.query && req.query.ntce) || '').trim().slice(0, 60);

  const now = new Date();
  const from = new Date(now);
  from.setDate(from.getDate() - days);
  from.setHours(0, 0, 0, 0);

  const wins = windows(from, now);
  const state = {
    calls: 0,
    deadline: Date.now() + TIME_BUDGET_MS,
    remainingCalls() { return Math.max(0, MAX_CALLS - this.calls); },
    outOfTime() { return Date.now() > this.deadline - MIN_WINDOW_MS; },
    timeoutMs() { return Math.min(REQ_TIMEOUT_MS, Math.max(1000, this.deadline - Date.now())); }
  };

  // 기관명이 있으면 서버 측 검색 오퍼레이션, 없으면 전체 목록 오퍼레이션
  let opName = ntce ? OPS[op].search : OPS[op].list;
  let fallback = false;
  const ctx = { truncated: false, warnings: [] };
  let raw;

  try {
    raw = await collect(KEY, opName, wins, ntce, state, ctx, safe);
  } catch (e) {
    // 기관명 검색 오퍼레이션이 실패하면 전체 목록으로 한 번 더 시도하고 기관명은 직접 거른다.
    if (ntce) {
      fallback = true;
      ctx.warnings.push(`검색 오퍼레이션 실패(${safe(e.message)}) → 전체 목록에서 기관명 필터로 대체`);
      opName = OPS[op].list;
      try {
        raw = await collect(KEY, opName, wins, '', state, ctx, safe);
      } catch (e2) {
        return res.status(502).json({ ok: false, error: safe(e2.message), code: e2.code || null });
      }
    } else {
      return res.status(502).json({ ok: false, error: safe(e.message), code: e.code || null });
    }
  }

  // 기관명 직접 필터(대체 경로일 때만) + 중복 제거 + 최신순
  const seen = new Set();
  const items = [];
  for (const i of raw) {
    const org = i.ntceInsttNm || '';
    if (fallback && ntce && !org.includes(ntce) && !String(i.dminsttNm || '').includes(ntce)) continue;
    const key = `${i.bidNtceNo || ''}|${i.bidNtceOrd || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);

    let region = 'nara';
    if (org.includes('서울')) region = 'seoul';
    else if (['경기', '수원', '성남', '의정부', '안양', '부천', '광명', '평택', '동두천', '안산',
      '고양', '과천', '구리', '남양주', '오산', '시흥', '군포', '의왕', '하남', '용인',
      '파주', '이천', '안성', '김포', '화성', '광주시', '양주', '포천', '여주', '연천',
      '가평', '양평'].some(k => org.includes(k))) region = 'gyeonggi';

    const files = [];
    for (let n = 1; n <= 10; n++) {
      const fu = i[`ntceSpecDocUrl${n}`] || '';
      const fn = i[`ntceSpecFileNm${n}`] || '';
      if (fu && fn) files.push({ url: fu, name: fn });
    }

    const budgetStr = i.asignBdgtAmt ? Number(i.asignBdgtAmt).toLocaleString('ko-KR') + '원' : '';
    const openDt = i.bidBeginDt || '';
    const closeDt = i.bidClseDt || '';
    const regDt = i.rgstDt || '';
    const demand = i.dminsttNm || '';
    const kind = i.ntceKindNm || '';
    const method = i.cntrctCnclsMthdNm || '';
    const url = i.bidNtceUrl || i.bidNtceDtlUrl || '';
    const typeName = OPS[op].name;

    items.push({
      bidNo: i.bidNtceNo || '',
      ord: i.bidNtceOrd || '000',
      title: i.bidNtceNm || '제목없음',
      type: typeName,
      region,
      org,
      demand,
      budgetStr,
      openDt,
      closeDt,
      openingDt: i.opengDt || '',
      regDt,
      method,
      kind,
      url,
      files,
      // index.html(정적 UI)이 쓰는 필드명 호환 별칭
      rgstDt: regDt,
      bidCloseDt: closeDt,
      bidOpenDt: openDt,
      bidTypeNm: typeName,
      demandOrg: demand,
      amount: budgetStr,
      bidNtceUrl: url,
      ntceKind: kind,
      cntrctMethod: method
    });
  }
  items.sort((a, b) => String(b.regDt).localeCompare(String(a.regDt)));
  const sliced = items.length > MAX_ROWS;
  if (sliced) items.length = MAX_ROWS;

  res.status(200).json({
    ok: true,
    total: items.length,
    items,
    meta: {
      op,
      operation: opName,
      windowDays: WINDOW_DAYS,
      daysRequested: days,
      range: { begin: stamp(from, false), end: stamp(now, true) },
      windows: wins.length,
      calls: state.calls,
      truncated: ctx.truncated || sliced,
      agencyFilter: ntce || null,
      fallback,
      warnings: ctx.warnings
    }
  });
};
