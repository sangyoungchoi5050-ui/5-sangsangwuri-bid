# Bid Scout — Korea National Procurement (Nara Jangteo)

A small, working web app that collects Korean public-procurement notices, lets you narrow them by
keyword, and downloads the tender documents — from one screen.

**Live demo:** https://5-sangsangwuri-bid.vercel.app
**UI language:** Korean · Code and docs: English

---

## What it does

1. **Collect** — pulls bidding notices through the Public Data Portal (data.go.kr) `BidPublicInfoService`
   for one of three categories: construction (공사), services (용역), goods (물품). Look-back window
   10–90 days, 100 notices per request, national or per-agency.
2. **Inspect attachments** — lists the specification/RFP files attached to each notice so they can be
   downloaded directly instead of hunting through the portal.
3. **Filter** — type keywords (default: 중장년 / 교육 / 상담) and keep only notices that match any of them.

Each row is tagged `nara` / `seoul` / `gyeonggi` by agency name, so regional notices surface at a glance.

## Why

Searching the national procurement portal for a narrow set of keywords is repetitive weekly work.
This reduces it to one screen: pick a window, pick an agency, read the filtered list, download the
documents that matter.

## How it works

```
Browser (single index.html)
   │  GET /api/bids?op=servc&days=30&ntce=<agency>
   ▼
Vercel Serverless Function (Node 20, api/bids.js)
   │  https://apis.data.go.kr/1230000/ad/BidPublicInfoService/<operation>
   ▼
data.go.kr  →  normalized JSON  →  { bidNo, title, org, budget, open/close dates, files[] }
```

The function normalizes the portal response (which mixes empty strings, single objects and arrays)
into a flat list the page can render, and maps Korean field names to short English keys.

## Tech stack

- Vanilla HTML/CSS/JS — no framework, no build step
- One Vercel serverless function (Node 20)
- Public Data Portal REST API (free, requires a service key)

## Setup

```bash
git clone https://github.com/sangyoungchoi5050-ui/5-sangsangwuri-bid.git
cd 5-sangsangwuri-bid
# 1) issue a free service key at data.go.kr for "나라장터 입찰공고정보서비스"
#    (BidPublicInfoService, 오픈API > 활용신청)
# 2) put your own key in api/bids.js — see the security note below
vercel dev
```

Deploy: `vercel --prod`.

## Security note

Written as-is, because this repository is public and the state of the key handling matters to anyone
who reads the code:

- **The service key is currently inline in `api/bids.js`** (`const KEY = '...'`). That is how the
  live demo runs today. Moving it to a Vercel environment variable (`DATA_GO_KR_KEY` →
  `process.env.DATA_GO_KR_KEY`) is in progress; this README will be updated when the change is
  deployed.
- The key has been in this repository's **public history since the first commit**, so deleting the
  line would not recover it. It is being **re-issued** at data.go.kr, and the exposed one will be
  revoked once the environment variable is in place.
- **If you clone or fork this, issue your own key.** Do not reuse the key found in this repository's
  code or history.
- `Access-Control-Allow-Origin: *` is set on purpose (the page calls the function from the browser),
  which means anyone who knows the endpoint can call it. Treat the deployed key as a demo key.

## Notes and limits

- The portal caps responses at 100 rows per request and requires a date window; this app does not paginate.
- Keyword filtering happens on the client, so agencies with very long notice lists are best queried per agency.
- Korea-only data source, Korean UI.
- The demo shows "0 notices" when the portal returns nothing for the window — the screen is not broken, the query is empty.

## Roadmap

- Pagination for 100+ notices
- Summarize each tender's RFP with the Grok API so a 40-page document becomes 5 lines before download

## License

Not decided yet — add a `LICENSE` file (MIT or Apache-2.0 are the usual picks for a public demo).
