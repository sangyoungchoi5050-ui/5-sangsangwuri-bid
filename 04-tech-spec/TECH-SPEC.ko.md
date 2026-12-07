# ④ 사용기술서 — H사 공공입찰 검색

## 1. 구조

| 파일 | 역할 |
|---|---|
| `index.html` | 정적 UI. `/api/bids`만 호출 |
| `api/bids.js` | Vercel 서버리스 함수(Node 26). 공공데이터 API 대신 호출 |
| `vercel.json` | 라우팅 |
| `package.json` | 의존성 없음 |

## 2. API

```
GET /api/bids?op=servc&days=10&ntce=
  op   : cnstwk(공사) | servc(용역) | thng(물품)
  days : 1~90
  ntce : 발주기관명(부분 일치)
→  { ok, total, items:[{bidNo, title, org, budgetStr, closeDt, regDt, url, files[]}], meta:{operation, windows, calls, truncated, warnings[]} }
```

- 공공데이터포털 `BidPublicInfoService`의 **2026-11-10 개정 스펙**(`/1230000/ad/BidPublicInfoService02`, 오퍼레이션명 끝 `02`) 사용.
  - 기관명 미지정: `getBidPblancListInfo{Cnstwk|Servc|Thng}02`
  - 기관명 지정: `getBidPblancListInfo{Cnstwk|Servc|Thng}PPSSrch02` + `ntceInsttNm`
- **조회기간 상한이 1개월 → 7일로 축소**되었으므로, 요청 기간을 7일 창으로 잘라 순차 호출하고 합친다(창당 `inqryBgnDt` 00:00 ~ `inqryEndDt` 23:59).
- `serviceKey`는 `process.env.DATA_GO_KR_KEY`. **키가 없으면 500과 안내 메시지**를 돌려줍니다.
- 1회 100건(`numOfRows=100`), `inqryDiv=1`(등록일시), 페이지는 최신 페이지부터 역순으로 최대 5장까지.
- 응답은 페이지당 최대 300건(`MAX_ROWS`), 호출은 1회 최대 20회(`MAX_CALLS`)로 제한해 일일 트래픽(상세기능별 1,000건)을 보호한다. `meta.truncated`가 `true`면 더 있음.
- 함수 전체 시간 예산은 24초(`TIME_BUDGET_MS`, `vercel.json` `maxDuration: 30`). 전국 무필터 조회처럼 한 창이 수천 건이면 깊은 페이지 응답이 7~12초씩 걸리므로, 예산이 모자라면 **최근 구간까지만** 돌려주고 `meta.truncated`·`meta.warnings`(예: "YYYYMMDD~YYYYMMDD 구간은 일부만 수집")로 알린다. 502로 끊기지 않는다.
- `items`는 정적 UI(`index.html`)가 쓰는 필드명(`rgstDt`, `bidCloseDt`, `bidOpenDt`, `bidTypeNm`, `demandOrg`, `amount`, `bidNtceUrl`, `ntceKind`, `cntrctMethod`)을 별칭으로 함께 내보낸다.

## 3. 프론트

- Vanilla JS, 프레임워크 없음. 결과 테이블 + 키워드 재필터.
- 기관 태그: 기관명 문자열에 따라 `nara` / `seoul` / `gyeonggi` 표시(외부 사이트를 직접 긁지 않음).
- 공개판에서는 자치구·시군 이름 목록을 제거하고 `서울 전체`·`경기 전체` 두 항목만 두었습니다(마스킹).
- 첨부는 공고 상세의 파일 목록을 링크로 노출.

## 4. 보안 조치(공개판에서 바꾼 것)

| 이전 | 이후 |
|---|---|
| `api/bids.js`에 실제 `serviceKey` 하드코딩 | `process.env.DATA_GO_KR_KEY` |
| 오류 응답에 요청 URL(키 포함)을 그대로 노출 | `resultCode`·한글 메시지만 노출, 키는 `***`로 치환 |
| 키가 없을 때 조용히 실패 | 500 + "DATA_GO_KR_KEY not set" 명시 |
| 기관명이 제목·문서에 노출 | 가상 사례 H사로 표기 |

> 노출된 키는 **폐기·재발급**해야 합니다(코드에서 지우는 것만으로는 부족).

## 5. 한계

- 나라장터 첨부 직접 다운로드 불가(원문 링크만).
- 기관별 사이트를 직접 수집하지 않습니다. 지역은 서울/경기 전체 단위 조회만 지원합니다.
- 오퍼레이션당 조회기간 7일 제한 → 코드에서 자동 분할.
- 100건/요청, 1회 응답 300건, 1회 호출 20회 상한(포털 일일 트래픽 1,000건/오퍼레이션 보호).
- 실시간성이 아니라 조회 시점 기준입니다.
