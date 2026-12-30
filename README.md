# UNION FM

A Next.js App Router frontend at https://fm.japroz.me and a Cloudflare Worker backed by the existing private union-fm R2 bucket. No broadcast process needs to stay running.

## First launch

Use Node 24 and pnpm 10. From the repository root run

```sh
corepack pnpm install
cp .env.example .env.local
```

Use `corepack pnpm` wherever `pnpm` isn't on PATH. Keep the generated pnpm-lock.yaml in version control. Set the three R2 values in the root .env.local using an R2 Object Read & Write API credential scoped solely to union-fm. GENIUS_TOKEN is optional. Keep this file local. Never put credentials in frontend/, NEXT_PUBLIC variables, Worker configuration or the hosting environment.

1. Upload MP3s beneath audio/ in the existing bucket. Run `pnpm library:sync` locally. Repeat after library edits. An empty listing publishes an empty station.
2. Run `pnpm test`, `pnpm typecheck` and `pnpm build`.
3. Authenticate Wrangler separately with `pnpm exec wrangler login`. Review the existing union-fm-api deployment before running `pnpm worker:deploy`. This replaces its code. The time endpoint here returns a JSON object with a numeric time field in Unix milliseconds. Confirm compatibility with existing consumers.
4. Run `pnpm dev` at http://localhost:3000. With R2 credentials in the root .env.local, dev starts a local station at http://127.0.0.1:8788 that reads the synced bucket. Saving an admin edit writes the real playlist.json, even in development. Production and development without credentials default to https://union-fm-api.sainijaproz.workers.dev. An explicit NEXT_PUBLIC_STATION_API overrides both defaults. For isolated local development run `pnpm worker:dev` and use `NEXT_PUBLIC_STATION_API=http://localhost:8787 pnpm dev`. Wrangler's local R2 emulator needs its own fixture MP3s and matching library.json including unquoted object ETags. The sync command always targets the real bucket.
   On the same Wi-Fi, open http://172.16.7.187:3000 on your phone while the Mac has that IP. Next.js forwards development requests for live metadata and audio to the station. Port 8788 stays local to the Mac.

5. Deploy the Next frontend using the repository root, `pnpm build` and `pnpm start` with the existing website host. The Next output is frontend/.next. Only the production origin and local port 3000 are allowed by Worker CORS.

Open two browsers several seconds apart, tap Listen live, and compare their elapsed times. Stop one for a minute and resume. Check the next transition and a background-tab wake. Browser buffering, background throttling and autoplay policies can delay playback or require a fresh tap.

## Playlist admin

The local station watches Worker and shared code changes. Restart `npm run dev` after changing the local secret or R2 credentials. Open [the admin page](http://localhost:3000/admin) on the Mac. Use HTTPS on a phone, including the local [HTTPS preview](https://172.16.7.187:3443/admin) if its certificate is trusted. Login needs a secure browser context. The session lasts up to eight hours in memory and ends in the page when you sign out or reload the browser.

- Drag a handle, or focus it and use the up and down keys. Search filters the list without removing songs. Play next moves the selected song directly after the live song. Shuffle all keeps the live slot fixed.
- Review the draft, then choose Save order. The playing song keeps its start time and audio source. The list wraps at the end. Reload discards the draft after confirmation. A stale revision or a track change at save time rejects the edit.
- History shows the last 20 scheduled plays in your local time, reconstructed from the timeline with snapshots at saves. It cannot confirm what listeners heard. Changes to the underlying library can affect reconstructed times. Matching artist/title pairs or file ETags flag possible duplicates for review.
- The first save creates `playlist.json` in the private R2 bucket. Tracks removed from the library drop out of the rotation and new IDs follow the saved order. Sync does not overwrite the playlist. No audio is copied or edited.

### Password and deployment

The local Worker reads `ADMIN_SECRET` from the ignored root `.dev.vars`. This contains a salted password verifier and a random signing key. Keep it private. The Worker refuses admin access without a secret. To generate a new one in zsh, run the following and place the resulting assignment in `.dev.vars`, replacing any existing ADMIN_SECRET entry.

```sh
read -rs "password?New admin password: "
echo
printf 'ADMIN_SECRET=%s\n' "$(printf %s "$password" | node scripts/admin-secret.ts)"
unset password
```

### Production admin

The production frontend at `https://fm.japroz.me/admin` calls the same Worker as the radio player. The Worker reads and writes `playlist.json` in the shared `union-fm` bucket. Local admin saves also change this shared rotation. The development proxy is unnecessary in production.

Run the following from the repository root with Wrangler authenticated to the station account. The second command publishes the Worker and its admin secret together. It uses only ADMIN_SECRET from the environment or .dev.vars. Deploy the frontend through its existing host with `npm run build` and `npm start`. Leave NEXT_PUBLIC_STATION_API unset to use the default Worker.

```sh
npm run worker:deploy:admin -- --dry-run
npm run worker:deploy:admin
```

Open /admin on the production site, sign in, and check that the live label matches the radio player. After saving an edit, reload the list to confirm persistence. The public /api/live response should show the new upcoming track without changing the current start time.

## How it works

The local script paginates R2, compares keys and ETags, downloads one changed file at a time and measures duration with music-metadata. It uses ID3 fields first. Missing details trigger iTunes, MusicBrainz with Cover Art Archive, then optional Genius. Search terms contain artist and title hints. Only matching results fill gaps. Filename parsing and the bundled mark supply defaults. Embedded covers are resized with sharp and stored inline. Other artwork uses remote image URLs. Large collections with many embedded images can exhaust Worker memory because each isolate parses the entire manifest.

Stable IDs hash the object key. Renames count as removal and addition. A content hash versions the sorted manifest. Conditional reads and writes guard against concurrent changes. Failed audio parsing aborts publication. Provider failures can leave fallback metadata cached until the object changes.

Before the first edit, the Worker takes Unix milliseconds modulo the total duration in stable ID order. After an edit, the Worker uses the order and current track start time in playlist.json. GET /api/live returns the current track, start time and server clock together. The client estimates network delay from the request midpoint, checks drift every half second, corrects errors above 650 ms and refreshes every 30 seconds and at boundaries. Track changes incur a short loading gap. Changing library membership or durations through library:sync can move the station mid-song. Allow 15 seconds for Worker caches plus one client refresh.

GET /api/audio/{id} streams only the currently scheduled object, including single byte ranges with a starting offset. The private bucket and manifest are never exposed directly. Anyone can still save the currently broadcast MP3. CORS limits browser reads and provides no authentication.

## Health and rate limits

With the local R2 adapter running, use `curl -i http://127.0.0.1:8788/api/health`. In production use the same path on the Worker. HTTP 200 with `{"status":"ok"}` indicates a scheduled track with a nonempty R2 object matching its manifest ETag. A missing or stale object, unavailable library or storage failure returns HTTP 503 with `{"status":"unavailable"}`. The manifest may be cached for 15 seconds. Each probe checks object metadata without streaming audio.

Cloudflare limits GET requests per client IP to 60 per minute for general API traffic (including health) and separately 180 per minute for audio, including byte ranges. These are approximate edge limits. Local development on port 8788 uses shared in-memory counters per category. OPTIONS is exempt. On HTTP 429 wait 60 seconds before retrying. Check that namespace IDs 47001 and 47002 are unused by other limiters in your account before deploying.

## Song recommendations

Edit `worker/recommendations.ts` to credit a friend. Add an entry such as `"audio/Artist - Song.mp3": "username"` using the exact R2 key and Instagram username without @. Use `null` to suppress a credit. The player only shows the link while the credited track is live.

The sample configuration credits @dysleks1k on Gbona and every third track starting at the first. Set `showSamples` to false and remove the Gbona example when switching to real credits. Restart the local dev server or redeploy the Worker after editing. No library sync is required.
