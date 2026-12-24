# Imprint

**Everything leaves a mark.**

Imprint is a browser-based generative art atelier. Each studio turns real human input — a day's
hours, a piece of text, a recording, a typing rhythm — into a reproducible art print. It is not
an AI image generator: the artwork is a deterministic transformation of measured input, drawn on
Canvas 2D.

Built as Day 23 of a 31-day build challenge.

Four studios are live:

| Studio | Input | Signature artwork |
|---|---|---|
| **Dayprint** | activities, durations, categories, mood | Fluid, Mosaic, Collage, Ink |
| **Wordprint** | free text | AI found poetry + manual blackout, expressive typography |
| **Soundprint** | microphone recording, uploaded audio or synthesized sample | Ink strands |
| **Keyprint** | typing rhythm captured only inside its textarea | Ridges |

Every studio ships a sample input and exports a 2400 px PNG with no UI or watermark. Prints save
to a local gallery in `localStorage` and re-render from stored data. Legacy gallery entries keep
their historical renderers.

## Landing & living background

The landing page is a small living exhibition. One fixed viewport-sized Canvas 2D artwork runs
continuously behind the page from hero through footer: dense topographic contours woven from fine
multicolored gold, copper, teal, violet and blue threads, slowly morphing as one field. The hero
keeps full artwork brightness; a gradual page veil reduces artwork intensity to ~20% behind the
studio cards, engine strip and footer with no hard boundary.

- Pointer movement bends the contour field locally; click/tap creates a ripple and fine rings.
- Pause/resume, visible-moment PNG export, `prefers-reduced-motion` static composition,
  visibility/offscreen pause and adaptive grid/level/DPR quality are included.
- The home header, headline, description, principles and CTAs float over the artwork with
  localized shading and warm light-on-dark typography; both site themes remain supported.
- Studio exhibit cards show real preview prints from each studio's own analyzer and sample data;
  Dayprint uses vibrant Mosaic and Wordprint uses expressive Flowing lines typography.

## Wordprint AI found poetry

Wordprint's primary action is **Find a poem**. One request sends the passage's indexed words to a
Vercel serverless endpoint (`api/wordprint-poem.ts`), which asks Anthropic Claude Haiku 5.5 for
three distinct found-poem selections as structured word-index arrays. The prompt prioritizes
transformative erasure, literary coherence, necessary articles/prepositions/conjunctions and
genuinely distinct interpretations (for passages over 60 words, at least two poems connect
non-adjacent source sentences). The server validates every index (in range, strictly increasing,
unique, exactly three distinct poems) and reconstructs poem text from the original words only —
it never invents or rearranges words. Users can switch between the three poems without another
API call, refine words manually, save to the gallery and export PNG.

- Model: `claude-haiku-5-5` (verified against Anthropic's models overview, pricing and structured
  output docs; $0.10 / MTok input and $0.50 / MTok output for prompts up to 100,000 tokens).
- Server-side key only: `ANTHROPIC_API_KEY` lives in `.env.local` for local development and in
  Vercel Project Settings → Environment Variables for deployment. It is never sent to the browser.
- Abuse protection: strict input limits (8–400 words, 6,000 characters), request body cap, same-origin
  check, per-IP and per-instance rate limits, in-flight caps, timeouts and duplicate-request
  deduplication. The client also disables the action while a request is in flight and aborts stale
  requests when the passage changes. In-memory limits are per warm serverless instance.
- If the endpoint is not configured or Anthropic fails, the UI shows an error and does not
  substitute rule-based poem generation.
- Manual blackout layout uses the full canvas, preserves punctuation surfaces and keeps selection
  hitboxes and 2400 px exports consistent.

## Privacy

- **Local by default.** Dayprint, Soundprint, Keyprint, manual Wordprint editing, typography,
  gallery storage and PNG export all run in the browser. Audio analysis happens on decoded buffers
  in the page; recordings are never uploaded. Keyprint listens only inside its own textarea.
- **The one opt-in exception:** clicking **Find a poem** in Wordprint sends that passage's words to
  this site's serverless endpoint and then to Anthropic for poem selection. Do not use it for text
  you do not want sent to Anthropic. A short-lived in-memory cache prevents duplicate charges; it
  holds the returned selections, not the raw passage.
- Soundprint releases microphone streams, recorder, playback nodes and the shared AudioContext on
  studio exit, unmount and source replacement.
- No accounts, analytics, database, AI image generation or third-party runtime dependencies. Fonts
  load from Google Fonts with system fallbacks.

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # typecheck + production build → dist/
npm run preview      # serve the production build
```

### Local setup for AI poem discovery

```bash
cp .env.example .env.local
# put your Anthropic API key in .env.local:
# ANTHROPIC_API_KEY=sk-ant-...
npm run dev
```

The Vite dev server mounts the same `/api/wordprint-poem` handler locally. `.env.local` and all
`.env.*` files are git-ignored (`.env.example` is the safe template).

Verification scripts (Node, no browser required):

```bash
npm run verify       # determinism, input sensitivity, layout, AI validation, gallery, seed rules
npm run poem-eval    # live 5-passage AI quality/latency/cost report (needs ANTHROPIC_API_KEY)
npm run contact-sheet
npm run mosaic-sheet
npm run studios-sheet
```

`node .verify/scripts/smoke.js` runs the render-combination smoke test after `npm run verify`
compiles the scripts.

## Engine

- **Deterministic seeds:** same input + settings + variation reproduces the same print. Palette,
  format, background, presentation and website theme are excluded from the seed; Regenerate changes
  only the variation salt.
- **Presentation:** Artwork mode is the default; Editorial print adds title, stats and legend.
- **Palettes:** nine curated inks and three grounds (Paper, Tinted, Midnight). The website theme
  never changes artwork rendering or exports.
- **Formats:** square, portrait and landscape; 2400 px long-edge PNG export.
- **Local gallery:** `imprint.gallery.v1` in `localStorage`, max 24 entries, re-rendered at full
  resolution from stored data.
- **Soundprint:** Ink strands, mic/upload/sample, in-browser playback, cleanup on exit/unmount/source
  replacement.
- **Keyprint:** Ridges with variation-seeded live-stable geometry; captures timing/type only.
- **Dayprint:** Fluid, Mosaic, Collage and Ink; legacy geometry/flow/orbit kept for old entries.

## Project structure

```text
api/
  wordprint-poem.ts          # Vercel serverless endpoint (Anthropic call + validation + abuse limits)
src/
  engine/
    wordprintPoem.ts         # shared AI limits, index validation, prompt, cost estimate
    render.ts                # print pipeline, seeds, export, gallery thumbnails
    studios/                 # Dayprint (fluid/mosaic/collage/ink), Wordprint, Soundprint, Keyprint
    analyze/                 # text, audio, keystroke, day and print-data builders
  components/                # editor shell, landing, hero, previews, gallery, settings
  studios/                   # studio UIs
scripts/
  verify.ts smoke.ts         # reproducibility, validation and render smoke checks
  poem-eval.ts               # five-passage live AI poem evaluation
  *-sheet.ts                 # visual verification sheets
SPEC.md DECISIONS.md         # product spec and decision log
```

## Deployment

Vercel settings:

- **Framework Preset:** Vite
- **Install Command:** `npm install`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Node.js:** 20.x or 22.x (built-in `fetch`, `AbortController`, Web Audio/browser APIs)
- **Serverless function:** `api/wordprint-poem.ts` is auto-detected; no `vercel.json` is required.
- **Environment variable:** `ANTHROPIC_API_KEY` — server-side only, set for Production, Preview
  and Development. Do not prefix with `VITE_`. No other environment variables are required.
- `.env.local` is local-only and ignored; `.env.example` documents the key name without a secret.
- No other backend, database or infrastructure is required.

MIT licensed. See [LICENSE](./LICENSE).
