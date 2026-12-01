# The DRIPBaR × Amplifier Health — customer demo

A mobile-first web demo of the journey a customer takes after tapping a Sunday-morning Facebook ad: a voice (or typed) check-in, a quick safety check, one better follow-up question, products recommended for them that a clinician confirms at the visit, and a simulated booking.

It opens in **demo mode**, which needs no credentials. Tapping **I'm feeling…** on the landing opens the recording straight away (the browser asks for the microphone) and records about 22 seconds, with a live timer and ripple rings around the orb that follow the mic level. The audio never leaves the device and is discarded when recording stops, and the result shown is labeled as simulated. If there's no microphone or permission is denied, the same recording screen plays with a simulated level, labeled as such. Appointments, prices shown as local list prices, and the booking are all labeled as samples or simulated.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000. On a laptop it renders as a normal web page, with the app in a centered column; on a phone it fills the screen. To try it on a phone, use `npm run dev -- -H 0.0.0.0` and open `http://<laptop-ip>:3000` on the same network.

```bash
npm test          # unit tests: adapter (mocked responses), journey logic, WAV encoding
npm run typecheck
npm run lint
```

## Hosted demo

The demo is also published as a hosted web app on Cursor, so it can be opened from a URL without running anything. The hosted app reads `AMPLIFIER_ACCOUNT_ID` and `AMPLIFIER_SECRET_KEY` as app secrets (`AMPLIFIER_SECRET_KEY` is the Amplifier API key and takes precedence over `AMPLIFIER_API_KEY`, which is still read as a fallback). Until both have values it runs in demo mode with the on-device simulated result. Once they're set, every visitor who taps **I'm feeling…** gets a real Amplifier analysis when the recording stops.

## Hidden demo switches

Nothing presenter-facing appears in the customer UI. Use URL parameters instead:

| URL | What happens |
| --- | --- |
| `/` | Fatigue sample (the scripted walkthrough) |
| `/?scenario=dehydration` · `stress` · `anxiety` · `mood-disruption` | That sign's sample result at level `consider` |
| `/?scenario=unsuitable` | Sample with a background-noise issue, falls back to the standard questions |
| `/?scenario=timeout` | Sample that times out, falls back to the standard questions |
| `/?scenario=typed` | Typed intake only (no voice step) |
| `/?live=0` | Forces demo mode even when Amplifier credentials are set (no credits spent) |
| `/?name=James` | Personalizes the greeting ("Hey, James!", followed by "Tired and Run Down? …"), as an ad link would pass it. Without it there is no greeting; the line opens with "Tired and Run Down?". First word only, letters, apostrophes and hyphens, capped at 24 characters; without it the greeting is "Hey there!" |
| `/?loc=naples` | Pins the clinic (ids in `lib/demo/locations.ts`; aliases such as `reno`, `newport`). Without it, browser geolocation picks the nearest location, falling back to Huntington Beach if location is denied |
| `/?orb=1a` … `1d`, `2`, `3`, `4` | Picks the orb design. Aurora (`1a`, Pearl) is the default; `1b` Sunrise, `1c` Deep glass, `1d` Halo are its variations, and `1` means `1a`. `/orbs` previews every option side by side (`/orbs?set=aurora` for just the Aurora options). Orbs live in `components/orbs/` |

**Start over** on the confirmation (and on the emergency and medical screens) resets the walkthrough; otherwise reload the page.

Each sign's usable result promotes one plain-language question to the top. Thirst and nausea are asked in every path.

| Sign (from the `pulse` model) | Promoted question |
| --- | --- |
| `fatigue` | Is low energy one of your main concerns today? |
| `dehydration` | Are you feeling thirsty or dried out? (the existing thirst question moves up) |
| `stress` | Have you been feeling stressed or stretched thin lately? |
| `anxiety` | Have you been feeling tense or unsettled lately? |
| `mood-disruption` | Have you been feeling low or run down lately? |

Customer copy never names a sign or says the voice found anything. Recommendations quote only the customer's own answers.

## Locations, prices and brand assets

- `lib/demo/locations.ts` lists seven real DRIPBaR locations with addresses, coordinates and list prices taken from each location's page on thedripbar.com (schema.org data, Nov 24, 2026). Drip and add-on prices follow the chosen location. The landing card shows the location's name, the distance away (from geolocation, else a sample "2.5m away"), and open status ("Open", "Closes soon" in the last hour, or "Closed"), all on one line. Its **Get an IV** button skips the voice step but not the safety check: it goes to the safety questions, then the standard questions, recommendations and booking.
- `public/brand/dripbar-logo.svg` and `dripbar-mark.svg` are vector traces of The DRIPBaR's official logo files (`/brand/logo.png` and the site icon on thedripbar.com), which the site publishes only as raster images. `dripbar-wordmark.svg` is the logo cropped to just the DRIPBaR letters and filled black, used in the header.
- `public/maps/` holds a small map thumbnail per location, cut from OpenStreetMap tiles by `node scripts/build-location-maps.mjs` (rerun it after adding a location). The images ship with the app, so the landing needs no map key or network. If a thumbnail is missing, a plain street-grid placeholder with the pin shows instead. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright); the © on each thumbnail links there.
- On load the greeting types in first; the add-on tiles then spring up one after another (Motion, `motion/react`), timed from `typedRevealMs` in `components/TypedParagraph.tsx`. With reduced motion they appear without delay or movement.
- Tapping + on a shot adds it to the visit cart (`components/Cart.tsx`), a bag icon with a count badge. It stays hidden while the cart is empty and pops in with the first add-on. On the landing it sits in a white top bar beside the location card; on later screens it is fixed top right. It stays on every screen except recording, the safety stops and the booked confirmation. Tapping it opens a sheet listing the add-ons with prices, a remove button for each and a total.
- Product and add-on images in `public/products/` are original generated images.

## Optional: live Amplifier analysis

**Verified with real credentials (Nov 30, 2026).** A 20-second speech clip sent through the app to the `pulse` model came back in about 10 seconds with all five signs scored, and the voice screen showed the matching sentence.

1. Copy `.env.example` to `.env.local` and set **both** `AMPLIFIER_ACCOUNT_ID` and `AMPLIFIER_API_KEY` (server-only). Amplifier requires the `X-Account-ID` header on every request, so with only the key set the API returns 401 and the app keeps live mode off.
2. Restart `npm run dev` and open `http://localhost:3000`. Live mode turns on by itself when both are set (`?live=0` turns it off). Tapping **I'm feeling…** starts recording straight away, with a line under the orb saying the recording goes to Amplifier Health when it stops. When it stops, by tapping the orb or at 22 seconds, it is sent at once. Closing the recording first sends nothing.
3. While recording, a typing line above the orb and pills below it (Voice, Pitch, Loudness, Pace, Pauses, Clarity) check off as seconds of speech add up (`components/ListeningChecks.tsx`). They track how much of your voice has been captured, not results. While it analyzes, the line steps through "Analyzing your voice", "Compiling voice signals", "Matching biomarkers", "Checking pace and pauses" and "Matching you to drips" (no vendor name on this screen). When the result arrives, the app opens the matches on its own: the screen leads with what it heard in one line, such as "Sounds like you may be dehydrated and fatigued.", above drips matched to the flagged signs (`voiceSigns` in `lib/demo/recommend.ts`), skipping the safety check and questions. Under that line, `components/VoiceData.tsx` charts what Amplifier measured in two glass cards styled after a health-dashboard reference: **Voice signals**, a four-step level bar for each of the five signs with a flagged count, and **Wellness biomarkers**, ring gauges for Energy & rest, Stress & mood and Focus & drive with a score out of 100. Each ring score averages Amplifier's wellness biomarkers for that group (its `extended_metrics`, flipped where needed so higher is better). A source line reads "Live · Amplifier Health" with the model version, or "Demo sample · simulated values" in demo mode. Amplifier does not return a biological age. Narratives, vocal features, sign scores and signs outside the demo (such as blood pressure) stay on the server. Dehydration leads with 100% Hydration; fatigue, stress, anxiety and low mood lead with Powerpack and add the between-visit options. A recording that can't be used goes to the quick questions instead, still without the safety check.

How it works:

- The browser records 22 seconds (15 seconds minimum), so a full clip clears Amplifier's 20-second recommended minimum after encoding. It encodes mono 16 kHz WAV, then stops the microphone and drops the samples.
- `POST /api/amplifier/analyze` forwards the file as multipart `audio` (typed `audio/wav`; Amplifier rejects untyped uploads) to `POST /v2/models/pulse/analyze`, with `X-Account-ID` and `X-API-Key` added on the server. The `pulse` model scores fatigue, dehydration, stress, anxiety and mood disruption from one recording, for 75 credits.
- The browser polls `GET /api/amplifier/jobs/{id}` (a proxy for `GET /v2/jobs/{job_id}`) every 3 seconds and gives up after 45 seconds. Real jobs finish in about 10 seconds.
- The server reads `result.signals` and `result.audio_quality.issues`, ignoring signs outside the demo's five. It returns only the strongest sign, its level and any other sign flagged at `consider` or above, never raw scores or narratives. Audio and payloads are not logged.
- `lib/demo/state.ts` (`voiceSentence`) turns that into the sentence: flagged signs read as "Sounds like you may be dehydrated", a `low` level as "a little fatigued", and `none` as "Sounds like you're doing pretty well."
- Microphone denial, poor audio, bad credentials, failed or timed-out jobs, and the wait limit all fall back to the standard questions, showing the real status. A **Use the demo sample instead** link switches back to the labeled sample.

Anyone with the link can run a live check, so the live routes keep credit use bounded (`lib/amplifier/access.ts`, `lib/amplifier/routes.ts`):

- Before each upload the server reads the Amplifier account itself: it refuses new checks once the account has started 60 jobs in the last 24 hours or has fewer than 300 credits left. These limits hold across every server instance because they come from Amplifier. If the account can't be read, the upload is refused.
- Each server instance also allows 15 uploads per visitor and 30 in total per 15 minutes, plus 200 polls.
- The upload body is read as a stream and dropped as soon as it passes 3 MB, so an oversized request is never held in memory. A 22-second clip is about 700 KB.
- Each upload returns a signed job token, and a poll without the matching token gets 403, so the job proxy can't be used to read other jobs on the account.
- `GET /api/amplifier/status` returns only `{ live }`. Every page sends headers that stop other sites from framing the app.

**Without credentials:** `node scripts/mock-amplifier.mjs 4010` runs a local stand-in. Start the app with `AMPLIFIER_ACCOUNT_ID=x AMPLIFIER_API_KEY=mock-good AMPLIFIER_BASE_URL=http://localhost:4010 npm run dev`. The API keys `mock-bad-key`, `mock-noisy`, `mock-failed` and `mock-slow` exercise the failure routes.

Reference: [Quickstart](https://docs.amplifierhealth.com/guides/quickstart/) · [Audio requirements](https://docs.amplifierhealth.com/guides/audio-requirements/) · [Interpreting results](https://docs.amplifierhealth.com/guides/interpreting-results/)

## 75-second demo script

Open `http://localhost:3000` (fatigue sample). Hold the phone, or present it from the laptop browser.

1. **The ad (0:00).** "Sunday morning, someone taps our Facebook ad and lands here: their nearest DRIPBaR, how far away it is and when it closes, and a greeting that asks how they're doing." Tap the **I'm feeling…** bar (allow the microphone if the browser asks).
2. **Voice check-in (0:10).** "Tapping it starts the recording right away: *Start speaking… tell us how this morning is going.*" Speak for a few seconds; the rings around the orb follow your voice. Tap the orb to stop. "The audio is discarded on the spot; in demo mode the result is simulated and labeled that way. Then a short thinking state." *(No mic in the room? The same screen plays with a simulated level.)*
3. **Matched to their voice (0:25).** "While it analyzes, it compiles the voice signals and matches biomarkers, then opens the matches on its own, headed by what it heard: *Sounds like you may be fatigued.*"
4. **Recommended for you (0:35).** "No forms and no extra tap: the voice result goes straight to matches. Powerpack ($224) leads because the voice check suggested fatigue, with 100% Hydration ($109) next to it. Evolve membership and Oral Supplements appear for between visits. Each is a product card with its own image, price and a **+** button; every option is framed as *a clinician confirms at your visit*." Tap **+** on Powerpack, tap a product name to open its details sheet (why it's here), then **Book my visit**.
5. **Booked (0:50).** Tap **Request 11:40 a.m.** "A simulated confirmation, with no appointment or charge. It carries what the check-in found: *Main concern is low energy.*"
6. **Close (1:00).** "Swap the sample for a live Amplifier analysis and the same flow runs on the customer's real voice." Tap **Start over**.
