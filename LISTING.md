# RapidAPI listing checklist — Messy Text & Data Cleaner

Do NOT do these steps for Tobia; he must do steps 1–2 himself (his
identity, his PayPal). Steps 3–6 are the button-clicks after that.

## What Tobia must do himself (2 steps)

### 1. Register a RapidAPI account + provider (Studio)
- Go to https://rapidapi.com/studio (or https://rapidapi.com/provider)
- Sign up with GitHub, Google, or email + password. Free.
- In Studio, top-right dropdown → **Personal** → **Add API Project**.
- Name: `Messy Text & Data Cleaner`
- Description: `Deterministic text & record cleaning with Chinese-aware stats and CSV/JSON conversion. No LLM, no upstream, nothing stored.`
- Category: pick the single closest category Studio offers (likely **Data** or **Tools** — the admin-defined list; choose Data if present).
- Import: choose **OpenAPI file** and upload `openapi.yaml` from this folder.
- Set **Base URL** to the deployed host, e.g. `https://messy-text-data-cleaner.onrender.com`.

### 2. PayPal for payouts
- RapidAPI pays providers **only via PayPal**, at the end of the month
  after the charge (January sales arrive early March). It takes a flat
  25% marketplace fee.
- Create/confirm a PayPal account under his own real name and add its
  email in Studio → Payouts / Monetize settings. No PayPal = no paid
  plans can be sold (free BASIC plan can still be listed).

## After hosting is live (steps 3–6)

### 3. Deploy the API (free)
- Push this folder to GitHub, create a Render Web Service from the repo
  (`render.yaml` included, free plan, start command `node server.js`),
  **or** `fly launch` + `fly deploy` with the included `Dockerfile` /
  `fly.toml`.
- Check `GET https://<host>/health` returns `{"status":"ok"}`.

### 4. Fill in the Hub Listing
- Hub Listing → General: short description, long description (copy the
  "Why this API" table from README.md), website (the GitHub repo),
  add the example requests.
- Definitions: check the imported endpoints from `openapi.yaml`;
  group them (Text / Records / Conversion).
- Security: in Definitions → Settings → Secret Headers, copy the
  `X-RapidAPI-Proxy-Secret` value and set it as the
  `RAPIDAPI_PROXY_SECRET` environment variable on the host, then
  redeploy. Test one call through the RapidAPI gateway afterwards.

### 5. Pricing (Hub Listing → Monetize → Public Plans)
- BASIC $0 — 100 req/mo, hard cap, 10 req/min
- PRO $9.99 — 10,000 req/mo, $0.001 overage, 60 req/min
- ULTRA $19.99 — 50,000 req/mo, $0.001 overage, 120 req/min
- MEGA $29.99 — 200,000 req/mo, $0.0005 overage, 300 req/min
- All endpoints on every plan; no feature gates.

### 6. Publish
- Switch the API to **Public** in Studio. There is no approval wait
  for a personal API (per Nov 2026 provider guides); setup time is
  just the spec + plans + auth.
- Verify in the Hub: run the "Test Endpoint" button for
  `/v1/clean/text` and `/v1/clean/record` from the listing page.

## What gets an API rejected / delisted (avoid)
- No running HTTPS endpoint, or endpoints that 404/time out.
- Misleading description (promising features the API does not have).
- Collecting or storing personal data — this API stores nothing; keep it that way.
- Copyrighted/licensed data — none here; all logic is original and deterministic.

## After publishing
- Watch Studio analytics weekly for the first month; the first
  subscribers usually come from Hub search, 2–6 weeks in.
- Keep the host awake/healthy; a free Render service sleeps after
  inactivity — the listing discloses the slow first call.
- If a paid subscriber appears, the money arrives via PayPal at the
  end of the following month, minus 25%.
