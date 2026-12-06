# ④ 사용기술서 — H사 공공입찰 검색

## 1. 구조

| 파일 | 역할 |
|---|---|
| `index.html` | 정적 UI. `/api/bids`만 호출 |
| `api/bids.js` | Vercel 서버리스 함수(Node 18+). 공공데이터 API 대신 호출 |
| `vercel.json` | 라우팅 |
| `package.json` | 의존성 없음 |

## 2. API

```
GET /api/bids?op=servc&days=10&ntce=
  op   : cnstwk(공사) | servc(용역) | thng(물품)
  days : 10~90
  ntce : 발주기관명(부분 일치)
→  { ok, items:[{title, org, date, deadline, url, files[]}] }
```

- 공공데이터포털 `BidPublicInfoService`의 `getBidPblancListInfo{Cnstwk|Servc|Thng}` 사용.
- `serviceKey`는 `process.env.DATA_GO_KR_KEY`. **키가 없으면 500과 안내 메시지**를 돌려줍니다.
- 1회 100건(`numOfRows=100`), `inqryDiv=1`, 기간은 `YYYYMMDDhhmm` 형식.

## 3. 프론트

- Vanilla JS, 프레임워크 없음. 결과 테이블 + 키워드 재필터.
- 기관 태그: 기관명 문자열에 따라 `nara` / `seoul` / `gyeonggi` 표시(외부 사이트를 직접 긁지 않음).
- 공개판에서는 자치구·시군 이름 목록을 제거하고 `서울 전체`·`경기 전체` 두 항목만 두었습니다(마스킹).
- 첨부는 공고 상세의 파일 목록을 링크로 노출.

## 4. 보안 조치(공개판에서 바꾼 것)

| 이전 | 이후 |
|---|---|
| `api/bids.js`에 실제 `serviceKey` 하드코딩 | `process.env.DATA_GO_KR_KEY` |
| 키가 없을 때 조용히 실패 | 500 + "DATA_GO_KR_KEY not set" 명시 |
| 기관명이 제목·문서에 노출 | 가상 사례 H사로 표기 |

> 노출된 키는 **폐기·재발급**해야 합니다(코드에서 지우는 것만으로는 부족).

## 5. 한계

- 나라장터 첨부 직접 다운로드 불가(원문 링크만).
- 기관별 사이트를 직접 수집하지 않습니다. 지역은 서울/경기 전체 단위 조회만 지원합니다.
- 100건/요청 제한.
- 실시간성이 아니라 조회 시점 기준입니다.
