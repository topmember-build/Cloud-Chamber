# Motion public leaderboard collector

This project archives only the public response served by Motion's leaderboard at `https://leaderboard.motion.game/api/leaderboard`. It does not access authenticated game data. Each stored item is the complete source response, keyed in Upstash Redis as `snapshot:<asOf>`.

## Current deployment

The Vercel project `cloud-chamber-motion` is deployed at [https://cloud-chamber-motion.vercel.app](https://cloud-chamber-motion.vercel.app). The Production environment has `CRON_SECRET` and both Upstash Redis settings configured. At the latest check, `/api/history` contained one snapshot (`asOf` 12:00 UTC) with 79 creator rows. Vercel Cron is configured to try collection daily at 12:07 UTC.

The four-hour GitHub Actions workflow is pushed to the repository, but it will not be able to call the collector until the repository variable `COLLECTOR_URL` and secret `CRON_SECRET` are added as described below.

## Chamber app modes

The desktop Chamber is served from `public/index.html`; screens up to 720px wide automatically open the dedicated, touch-friendly `public/mobile.html` page. The mobile page groups the roster, lineup, archive, and data guide into scrollable sections, keeps the mode badge and primary controls available while scrolling, and provides a **Switch to desktop chamber** link under **More tools**. Both pages use the same `public/app.js` engine and browser storage.

**LIVE · Rank Photo** fetches the same public leaderboard endpoint directly in the browser, displays creator names, current rank, rank change, and the source `asOf` timestamp. The visualization maps rank to radial position and rank change to bend; these are visual encodings, not Motion scores. After five picks are locked, the lineup and lock snapshot are saved in that browser's `localStorage`; later public snapshots add per-creator rank progress without unlocking the picks. Reloading or closing the browser preserves the lineup on the same browser and device. **Start new draft** ends tracking and clears the saved lineup. This is local to one browser profile, not an account or cross-device sync.

**DEMO (SIMULATED)** now uses the latest cached public roster as its draft pool when available: names, starting ranks, rank changes, and timestamp are real leaderboard data. Its weekly score paths, rank movement, monster/ghost world, and verdict calculations are generated simulation, not Motion results. The live snapshot is cached in browser `localStorage`; a public request is attempted on first load if there is no cache and refreshed no more often than once per four hours. A newer roster arriving during a round is held until the next round. A visible error is shown if loading fails; without cached data the app keeps its clearly marked generic simulated roster.

The public leaderboard does not supply Motion Scores, stars, card rarities/boosts, or a score history. LIVE therefore has no star cap, score total, hindsight optimum, random-lineup percentile, or monster counterfactual. DEMO's star cap of 32 is an **ASSUMED** docs example, not current tournament data; its generated 1–8 star tiers and 1/1.5/2/2.5× boosts are also simulation placeholders, not actual card values. These boundaries appear in the UI and on saved DEMO plates. LIVE failures show an error and do not silently switch to simulated data.

The Chamber's **Snapshot Archive** section loads `/api/history`, shows the latest capture and the six most recent snapshots, and expands each snapshot to its creator ranks and rank changes. A restored locked LIVE lineup rebuilds its progress from newer archived snapshots; snapshots fetched directly while the app is open are also saved with the lineup. Use **Refresh** after a scheduled collection; **Open full JSON archive** links to the complete response. API failures are shown in the section.

Use **Load data file** or drag a file onto the page as a fallback. JSON may be one raw leaderboard response or the collector's `{ "snapshots": [...] }` response. CSV requires `id,name,position,delta,isNew,asOf,capturedAt` headers. Imported snapshots are labeled **FILE DATA · NOT LIVE**. A later imported snapshot can complete a locked rank comparison; file data is never labeled LIVE.

The app attempts to start a quiet, slowly shifting warm synth bed on load. If the browser blocks autoplay, it starts on the first click, tap, or key press. Use **Sound** to mute or resume it; interface cues are softened and the ambient bed fades when muted.

## What is collected

The endpoint currently exposes `asOf`, `capturedAt`, `baselineCapturedAt`, `history`, and `rows`. Each creator row includes `id`, `name`, `position`, `delta`, and `isNew`. It does not expose a score series, stars, rarity, handles, or historic row sets. A snapshot only records the current public state.

The collector uses an atomic Redis lease with a four-hour expiration, so scheduled and manual requests cannot fetch the source more often than once per four hours. GitHub Actions runs at minute 7 of the `00/04/08/12/16/20 UTC` hours, shortly after the leaderboard's observed update grid. Vercel Cron is configured as a daily noon UTC backup. The Vercel schedule is not a substitute for the four-hour GitHub schedule.

`data/raw/leaderboard-initial.json` is a single direct public capture for inspection. It is not a Redis archive item.

## Storage and required settings

Storage is **Upstash Redis via its REST API**, provisioned from the Vercel Marketplace. This avoids adding a runtime package and provides an atomic `SET ... NX EX` throttle.

These variables are configured for Vercel Production. For another project or environment, configure:

- `CRON_SECRET`: a long random secret used to authorize `GET /api/collect`.
- `UPSTASH_REDIS_REST_URL`: the database REST URL.
- `UPSTASH_REDIS_REST_TOKEN`: the database REST token.

In the GitHub repository, add:

- Repository variable `COLLECTOR_URL`: the deployed origin, for example `https://your-project.vercel.app` (no trailing slash).
- Repository secret `CRON_SECRET`: exactly the same value configured in Vercel.

Do not commit `.env` files or paste secrets into chat. The Upstash values are only needed in Vercel.

## Deploy and collect (Windows PowerShell)

The existing workspace is linked to the deployed Vercel project. To redeploy the current files, run `npx vercel deploy --prod --yes` from the project folder. Do not commit credentials. Commands below are single-line PowerShell commands.

### Test locally first

The local `.env` file is read by the small Node.js runner. Keep it private and untracked. The runner serves `public/index.html` at `/`, the dedicated mobile page at `/mobile.html`, the shared app engine at `/app.js`, and the same API route handlers under `/api/`. It binds only to `127.0.0.1`; it does not emulate Vercel's deployment environment.

1. `npm run dev` — expect `Local API server listening at http://127.0.0.1:3000`.
2. Open `http://127.0.0.1:3000/` to load the Chamber, then select **Load live rank photo**; the history data is at `http://127.0.0.1:3000/api/history`.
3. `Invoke-RestMethod 'http://127.0.0.1:3000/api/history' | ConvertTo-Json -Depth 10` — expect JSON with a `snapshots` array; it is initially empty until collection succeeds.
4. To trigger collection locally, open another PowerShell window and use the protected command from step 14 below, replacing its URL with `http://127.0.0.1:3000`. Expect `status: stored` or a safe `status: skipped` response.
5. Repeat step 3 — expect the newly collected snapshot in the array. Use `Ctrl+C` in the server window to stop the dev server.

1. `npm test` — expect all schema tests to pass.
2. `npx vercel deploy --prod --yes` — expect a successful production deployment at `https://cloud-chamber-motion.vercel.app`.
3. In GitHub repository Settings → Secrets and variables → Actions, add variable `COLLECTOR_URL` with value `https://cloud-chamber-motion.vercel.app` and secret `CRON_SECRET` with the same value configured in Vercel.
4. To trigger collection manually, run `$s=Read-Host 'CRON_SECRET' -AsSecureString; $b=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try { Invoke-RestMethod -Uri 'https://cloud-chamber-motion.vercel.app/api/collect' -Headers @{Authorization=('Bearer '+[Runtime.InteropServices.Marshal]::PtrToStringBSTR($b))} } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }` — expect `status: stored` or `status: skipped`. Do not run it before the source's next update or within four hours of the previous collection.

The GitHub workflow also supports **Run workflow** in Actions → **Collect public leaderboard snapshot**. It calls the same protected route, and manual dispatch does not bypass the four-hour throttle.

## Read and export history

The public history endpoint is `https://cloud-chamber-motion.vercel.app/api/history`. To check the snapshot count:

```powershell
(Invoke-RestMethod 'https://cloud-chamber-motion.vercel.app/api/history').snapshots.Count
```

To export all snapshots returned by the API to JSON:

```powershell
(Invoke-RestMethod 'https://cloud-chamber-motion.vercel.app/api/history').snapshots | ConvertTo-Json -Depth 100 | Set-Content -Encoding utf8 .\snapshots.json
```

`/api/history` returns snapshots sorted by `asOf`, with only `asOf`, `capturedAt`, and each creator's `id`, `name`, `position`, `delta`, and `isNew`. It allows cross-origin GET requests and uses a 60-second shared cache.

## Rank change convention

The public leaderboard client renders a positive `delta` with an up arrow and a negative `delta` with a down arrow. Under the normal rank numbering where 1 is the top position, that implies `previous position = position + delta`. A two-snapshot numeric cross-check is still pending: the public API currently returns only one set of rows plus `baselineCapturedAt`, not the baseline rows themselves.
