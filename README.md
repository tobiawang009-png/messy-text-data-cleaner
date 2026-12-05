# Messy Text & Data Cleaner — RapidAPI listing, ready to publish

Deterministic, stateless text & record cleaning with Chinese-aware counting,
plus CSV/JSON conversion. No LLM, no paid upstream, nothing stored.
Node.js stdlib only — zero dependencies, starts in <1s on a free host.

## Why this API (demand evidence, Dec 2026)

RapidAPI's text-cleaning niche is crowded in the *generic* direction, but
thin where this API lives:

| Existing API | What it does | Gap this API fills |
|---|---|---|
| TextPurify (RapidAPI, $9.99/500k) | Invisible chars / AI watermarks only | No record cleaning, no stats, no conversion |
| RecordScrub (RapidAPI, $10/5k) | US email/phone/name/address, batch clean | US-only; no Chinese formats, no text stats, no CSV/JSON |
| TextKit (RapidAPI, free 500/mo) | English sentiment/language/keywords/readability | English-only formulas; no CN normalisation, no conversion |
| CSV-to-JSON converters (RapidAPI, $1–2/mo) | Conversion only | No cleaning at all; price raced to the bottom |
| Chinese Pinyin API (RapidAPI, $10/5k) | Pinyin only | No cleaning/stats/conversion |

No listing combines **text cleaning + Chinese-aware stats + CN record
cleaning (phone E.164, Chinese dates, 万/千/亿 amounts) + CSV/JSON
conversion** in one subscription. The buyer is a developer cleaning form
ingest, spreadsheet exports, or LLM/RAG preprocessing — one call instead
of three subscriptions.

Honest expectation: this is a long-tail listing. Discovery takes 2–6
weeks; with no promotion, income is ~zero. It is cheap to keep alive
(free host, no upstream cost), so the downside is the listing effort,
not running cost.

## Endpoints

| Method & path | What it does |
|---|---|
| `POST /v1/clean/text` | Full-width→half-width, smart quotes, invisible chars, whitespace |
| `POST /v1/text/stats` | CJK-aware counts, sentences, reading time, LLM token estimate |
| `POST /v1/text/slug` | Unicode-safe URL slug |
| `POST /v1/clean/record` | Batch: email/phone/date/amount/name clean + validate + dedupe |
| `POST /v1/convert/csv-to-json` | RFC 4180 CSV → JSON, snake_case headers, type inference |
| `POST /v1/convert/json-to-csv` | JSON array → CSV with proper escaping |
| `GET /health` | Liveness probe |
| `GET /` | API metadata |

Limits: 1 MiB JSON body, 100,000 chars per text input, 1,000 records
per batch request. Errors are JSON `{ "error": "..." }` with HTTP 400/404/500.

## Run locally

```bash
node server.js          # listens on $PORT (default 3000)
node test.js            # 37 tests, starts its own server on port 4317
```

## Example calls

```bash
# Clean messy pasted text
curl -X POST http://localhost:3000/v1/clean/text \
  -H 'Content-Type: application/json' \
  -d '{"text": "Ｈｅｌｌｏ　世界！  多   空格 “你好”"}'
# -> {"cleaned":"Hello 世界! 多 空格 \"你好\"","changes":[...],"original_characters":22,"cleaned_characters":19}

# Chinese-aware stats
curl -X POST http://localhost:3000/v1/text/stats \
  -H 'Content-Type: application/json' \
  -d '{"text": "你好世界，这是一个测试。Hello world!"}'
# -> {"characters":24,"cjk_characters":10,"latin_words":2,"sentences":2,"reading_time_minutes":1,"estimated_tokens":14}

# Clean a batch of messy records (Chinese phone/date/amount)
curl -X POST http://localhost:3000/v1/clean/record \
  -H 'Content-Type: application/json' \
  -d '{"records":[{"name":"  zhang wei ","email":"Zhang@Example.COM ","phone":"138 0013 8000","signup_date":"2026年12月5日","amount":"1.2万"}],"dedupe_keys":["email"]}'
# -> phone "+8613800138000", signup_date "2026-12-05", amount 12000

# CSV -> JSON
curl -X POST http://localhost:3000/v1/convert/csv-to-json \
  -H 'Content-Type: application/json' \
  -d '{"csv": "Full Name,Age\r\n\"Zhang, Wei\",30\r\n"}'
# -> {"rows":[{"full_name":"Zhang, Wei","age":30}],"columns":["full_name","age"],"row_count":1}
```

Via RapidAPI the same calls go to the gateway host with:
`X-RapidAPI-Key: <your key>` and `X-RapidAPI-Host: <api-host>.p.rapidapi.com`.

## Pricing proposal (for the RapidAPI listing)

All endpoints on every plan — no feature gates; you pay for volume.

| Plan | Price/mo | Requests/mo | Overage | Rate limit |
|---|---|---|---|---|
| BASIC | $0 | 100 | hard cap | 10/min |
| PRO | $9.99 | 10,000 | $0.001/req | 60/min |
| ULTRA | $19.99 | 50,000 | $0.001/req | 120/min |
| MEGA | $29.99 | 200,000 | $0.0005/req | 300/min |

RapidAPI takes 25% (since 2025-11-15), so PRO nets $7.49/mo per
subscriber. Payout is PayPal-only, paid at the end of the month
following the charge (January sales arrive early March).

## Deploy (free tier)

**Render (recommended, easiest):** `render.yaml` is included — push this
folder to GitHub, create a Render Web Service from the repo, it uses the
free plan and the `node server.js` start command. Note: the free plan
sleeps after inactivity, so the first call after a quiet spell is slow;
that is normal and documented in the listing.

**Fly.io (alternative):** `fly.toml` + `Dockerfile` are included.
`fly launch` then `fly deploy`. The free allowance covers this workload.

**Security on RapidAPI:** set the environment variable
`RAPIDAPI_PROXY_SECRET` to the secret from Studio (Hub Listing →
Definitions → Settings → Secret Headers). The server rejects any request
without the matching `X-RapidAPI-Proxy-Secret` header, so only RapidAPI
traffic reaches it. Without the variable set (local dev), all requests
are accepted.

## Files

- `server.js` — the whole API, Node stdlib only (helpers for CSV parsing,
  Chinese amounts and flexible dates were drafted with DeepSeek
  `deepseek-flash` and verified by `test.js`)
- `test.js` — 37 tests, all passing (run 2026-12-05)
- `openapi.yaml` — OpenAPI 3.0 spec, import it in RapidAPI Studio
- `render.yaml`, `Dockerfile`, `fly.toml` — free-tier deploy configs
- `LISTING.md` — step-by-step RapidAPI submission checklist
