# Bid Scout — Korea National Procurement (Nara Jangteo)

A small, working web app that collects Korean public-procurement notices, lets you narrow them by
keyword, and opens the tender documents — from one screen.

**UI language:** Korean · Code and docs: English (the 5-part documents are in Korean)

> **Live:** https://5-sangsangwuri-bid.vercel.app — deployed on Vercel (Node 26 functions), already
> wired to a Public Data Portal service key, so you can try a real search without setting anything up.
> To run your own copy, use your own key as described below.

---

## What it does

1. **Collect** — pulls bidding notices through the Public Data Portal (data.go.kr)
   `BidPublicInfoService` (`BidPublicInfoService02` endpoint) for one of three categories:
   construction (공사), services (용역), goods (물품). Look-back window 10–90 days, 100 notices per
   portal request, national or per-agency (agency narrowed on the portal side).
2. **Inspect attachments** — lists the specification/RFP files attached to each notice so they can be
   opened directly instead of hunting through the portal.
3. **Filter** — type keywords (default: 중장년 / 교육 / 상담) and keep only notices that match any of them.

Each row is tagged `nara` / `seoul` / `gyeonggi` by agency name, so regional notices surface at a glance.

## Why

Searching the national procurement portal for a narrow set of keywords is repetitive weekly work.
This reduces it to one screen: pick a window, pick an agency, read the filtered list, open the
documents that matter.

## How it works

```
Browser (single index.html)
   │  GET /api/bids?op=servc&days=30&ntce=<agency>
   ▼
Vercel Serverless Function (Node 26, api/bids.js)
   │  https://apis.data.go.kr/1230000/ad/BidPublicInfoService02/<operation>02   (7일 단위로 분할 호출)
   ▼
data.go.kr  →  normalized JSON  →  { bidNo, title, org, budget, open/close dates, files[] }
```

The function splits the requested look-back window into 7-day windows (the portal's 2026-11 revision
limits every query to 7 days), calls the `...02` operations, and merges the results. It normalizes the
portal response (which mixes empty strings, single objects and arrays) into a flat list the page can
render, and maps Korean field names to short English keys.

## The five-part set

| # | Part | Where | What it is |
|---|---|---|---|
| ① | working program | `index.html` · `api/bids.js` | static UI + one serverless function |
| ② | standard prompts | `02-standard-prompts/` | system prompt and output rules for rebuilding this with an AI |
| ③ | user guide | `03-user-guide/` · this README | daily 3-minute routine, troubleshooting |
| ④ | technical specification | `04-tech-spec/` | structure, data, rules, limits |
| ⑤ | secure sample data | `05-secure-data/` | fictional search presets, all `**`-masked |

The ②–⑤ documents are written in Korean, matching the people who will actually run this.

## Setup

```bash
git clone https://github.com/sangyoungchoi5050-ui/5-sangsangwuri-bid.git
cd 5-sangsangwuri-bid
# 1) issue a free service key at data.go.kr for "나라장터 입찰공고정보서비스"
#    (BidPublicInfoService, 오픈API > 활용신청)
# 2) put it in an environment variable — never in the code
echo "DATA_GO_KR_KEY=<your-key>" > .env.local      # or set it in the Vercel project settings
vercel dev
```

Without `DATA_GO_KR_KEY` the function answers `{"ok":false,"error":"DATA_GO_KR_KEY not set"}` — that is
the expected state for a fresh clone, not a bug.

Deploy: `vercel --prod` (then set `DATA_GO_KR_KEY` in Project → Settings → Environment Variables).

## Tech stack

- Vanilla HTML/CSS/JS — no framework, no build step
- One Vercel serverless function (Node 26)
- Public Data Portal REST API (free, requires a service key)

## Security note

Written as-is, because this repository is public and the state of the key handling matters to anyone
who reads the code:

- **No key is in the code.** `api/bids.js` reads `process.env.DATA_GO_KR_KEY` and fails closed when it
  is missing.
- **A key was previously committed to this repository's public history.** Deleting the line does not
  recover it, so that key must be treated as exposed: it has been **re-issued** at data.go.kr and the
  old one revoked. Do not reuse any key found in this repository's history.
- **The function never echoes the key.** Error responses carry only the portal's `resultCode` and a
  Korean message; the request URL (which contains the key) is never returned or logged.
- **If you clone or fork this, issue your own key.**
- `Access-Control-Allow-Origin: *` is set on purpose (the page calls the function from the browser),
  which means anyone who knows the endpoint can call it. Keep your own deployment's usage monitored.

## Notes and limits

- The portal caps responses at 100 rows per request, limits one query to a 7-day window, and allows
  1,000 calls per operation per day. The function therefore works in 7-day windows and stops at 300
  rows / 20 portal calls per page load; `meta.truncated` tells you when a wider window had more.
- For an unfiltered national query the 7-day window holds several thousand notices and the portal
  orders rows oldest-first, so the newest ones sit on the last pages and take 7–12 s each to read. The
  function works under a 24-second budget (`TIME_BUDGET_MS`, `maxDuration: 30`) and then returns what
  it has with `meta.truncated` and a `meta.warnings` line naming the partial window. Pass an agency
  (`ntce`) for a complete, fast answer.
- `items` also carries the field names the static page reads (`rgstDt`, `bidCloseDt`, `bidTypeNm`,
  `demandOrg`, `amount`, `bidNtceUrl`, `ntceKind`, `cntrctMethod`) alongside the short ones.
- Keyword filtering happens on the client; the agency name is filtered on the portal side
  (`ntceInsttNm` on the `...PPSSrch02` operations), so per-agency queries stay small.
- Region is queried at the whole-Seoul / whole-Gyeonggi level only (the district list was removed from
  the public version — narrow by agency name instead).
- Korea-only data source, Korean UI.
- The screen shows "0 notices" when the portal returns nothing for the window — the screen is not broken,
  the query is empty.

## Roadmap

- Summarize each tender's RFP with the xAI API (`grok-4`) so a 40-page document becomes 5 lines before download

## License

Not decided yet — add a `LICENSE` file (MIT or Apache-2.0 are the usual picks for a public demo).
