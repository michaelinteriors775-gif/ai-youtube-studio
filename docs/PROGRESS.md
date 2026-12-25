# Progress report

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Foundation: architecture, identity, shell, projects, media import, asset library | **Complete** |
| 2 | Script Studio, AI Assistant, Storyboard | **Complete** |
| 3 | Voice Studio | **Complete** |
| 4 | Image Studio | **Complete** |
| 5 | Animation Studio | **Complete** |
| 6 | Video Editor | **Complete** |
| 7 | Thumbnails, Music & SFX, SEO | **Complete** |
| 8 | YouTube integration | **Complete** |
| 9 | Testing, performance, security, deployment hardening | Not started |

---

## Phase 1 — Foundation (2026-12-19)

### Delivered

**Shell & identity**
- "Kiln Studio" identity: warm graphite palette, ember accent, Instrument Sans /
  Instrument Serif / JetBrains Mono, custom mark.
- Sidebar with all 16 modules grouped Workspace / Create / Produce / Publish /
  System; later-phase modules carry a `P#` marker.
- Mobile/tablet drawer, skip link, visible focus styles, reduced-motion support.
- Command palette (Ctrl/⌘ K): modules, projects, "New project", "Import media".
- Toast notifications.

**Projects** (`/projects`, `/projects/[id]`)
- Create (name, format, niche, description, target date), rename inline or via
  dialog, duplicate, delete (optionally with its media), status pipeline.
- Filter by status, search, sort.
- Workspace: production pipeline overview, project media (drop to import
  directly into the project), notes with debounced autosave, export settings
  (720p/1080p/4K, 24/30/60 fps, 16:9/9:16/1:1).
- Revision history: manual snapshots, automatic snapshot when opened after 6 h
  of changes, restore with a safety snapshot taken first (max 30 per project).
- Export a project as `.kiln.json`; import it back from My Projects.

**Media import & Asset Library** (`/assets`)
- Drag-and-drop anywhere on the library or a project, or file picker.
- In-browser analysis: duration, dimensions, poster frame (Canvas), audio
  waveform (Web Audio, files ≤ 150 MB). Sequential import queue with per-file
  status and clear errors (unsupported type, >2 GB, storage full).
- Files stored as Blobs in IndexedDB; persistent storage requested on first import.
- Filter by type and project, search names and tags, sort, multi-select
  (click, Shift-range, Ctrl+A), bulk move to project, bulk delete (Delete key).
- Inspector: preview (image / video / audio + waveform), rename, tags, project
  assignment, metadata, download original, delete.

**Content Calendar** (`/calendar`) — month grid by target date, drag to
reschedule, drop on "Unscheduled" to clear a date, click a day to plan a project.

**Settings** (`/settings`)
- Integrations dashboard backed by `GET /api/integrations`: 8 providers, cost
  tier (free / local / free tier / paid), capabilities, setup steps, required
  env var names with set/missing state. Values are never sent to the client.
- Storage usage by type, persistent-storage request, full JSON backup,
  "delete all local data" with typed confirmation.

**Overview** (`/`) — onboarding checklist, real counts only, production board
by status, upcoming dates, recent media, build-phase indicator.

**Later-phase modules** — each has a page stating its phase, what it will do,
any free path, and the live configuration status of compatible providers.
No mock generation UI.

### Verification

- `tsc --noEmit`: clean. `eslint src`: clean. `next build`: all 21 routes
  build (static, plus partial prerender for `/projects/[id]` and a dynamic
  `/api/integrations`).
- Browser-tested against the production build:
  - Created a project via dialog → redirected to its workspace.
  - Dropped a PNG, WAV, WebM (generated in-browser) and a `.txt`: three imported
    with correct duration/dimensions/poster/400-point waveform; `.txt` rejected
    with "Unsupported file type".
  - Inspector: audio playback from IndexedDB, tagging, project assignment —
    verified in IndexedDB.
  - Ctrl+A + bulk "Move to project" — verified in IndexedDB.
  - Notes autosave → snapshot → edit → restore: notes reverted and a
    "Before restore" snapshot was created.
  - Calendar drag-to-reschedule persisted the new date.
  - Duplicate and delete (keeping media) behaved correctly.
  - Command palette search + Enter navigation.
  - Integrations API with dummy keys set: status flips to configured; the key
    value does not appear in the response.
  - Mobile (375 px): drawer, overview, workspace — no horizontal overflow.
  - No console errors.

### Issues found and fixed during testing

- Dialog focus: `showModal()` focused the close button instead of the first
  field → dialog now focuses `[data-autofocus]` / first field.
- `new Date()` and `usePathname()` blocked prerender under Cache Components →
  `useClientDate()` hook and Suspense-wrapped pathname readers.
- `Select` width overrides ignored (CSS order) → width resolved explicitly.
- Asset grid breakpoints measured the viewport, not the panel → container queries.
- Project card cover preferred a dark video frame → images preferred.

### Known limitations (by design for Phase 1)

- Data lives in one browser. No sync between devices until Postgres + object
  storage are introduced (planned with auth, before phase 8).
- Project export contains the document and asset metadata, not media files.
- An asset belongs to at most one project; duplicating a project does not copy media.
- Very large videos (multi-GB) depend on the browser's IndexedDB quota.
- No automated test suite yet (planned for phase 9; timeline logic in phase 6
  will get unit tests as it is written).

## Phase 2 — Script Studio, Storyboard, AI Assistant (2026-12-19)

### Delivered

- **Text AI layer.** One server route, `POST /api/ai/text`, streams NDJSON
  events (`start`, `text`, `done`, `error`). Prompts are built on the server
  from an allowlist of tasks (`src/server/ai/prompts.ts`); the browser sends
  only task inputs. Three adapters:
  - **Anthropic Claude** (official `@anthropic-ai/sdk`, default model
    `claude-opus-5-5`, `ANTHROPIC_MODEL` overrides). Structured tasks use
    JSON-schema output. **Server-side refusal fallbacks are enabled**
    (`server-side-fallback-2026-07-01`, `fallbacks: "default"`): if Claude
    declines a request on safety grounds, the API retries it on a fallback model.
    Refusals that remain are shown as a clear message.
  - **OpenAI-compatible** endpoint (OpenAI, Groq, OpenRouter, Together, LM
    Studio, vLLM…), streamed over SSE.
  - **Ollama** (local, free), NDJSON with JSON-schema `format`.
  Provider errors (bad key, quota, rate limit, unreachable, model missing,
  context too long, refusal) are mapped to plain messages. The user picks the
  provider when more than one is configured; the choice is remembered.
- **Request guard.** Same-origin check, per-IP rate limit
  (`AI_RATE_LIMIT_PER_MINUTE`, default 30), 400 KB body limit. Optional
  site-wide HTTP Basic auth with `STUDIO_BASIC_AUTH=user:pass` (`src/proxy.ts`)
  — recommended for any public deployment, since AI calls spend your credits.
- **Script Studio** (`/script/[id]`). Brief (topic, format, length, structure,
  tone, audience, style, language, words per minute, writer notes, research
  toggle) → streamed script draft shown for review (replace / append / discard;
  replacing snapshots the old script first). Selection-aware Rewrite, Expand,
  Shorten, Simplify, Punchier, Apply tone with optional direction. Live spoken
  word count and runtime against target (headings and `[cues]` excluded),
  checkpoints, copy, `.txt` download, autosave. Tools: video ideas (kept per
  project), research brief (model knowledge, with `[VERIFY]` markers — no web
  search), hooks, outros, titles (with length guidance), description, hashtags
  and keywords. All results are reviewed before they touch the project.
- **Storyboard** (`/storyboard/[id]`). Script → scenes with narration, visual,
  image prompt, animation prompt and style, duration, camera, music, SFX and
  characters. Regenerating over existing scenes asks first and snapshots.
  Per-scene regeneration of chosen fields with old/new preview (narration is
  never regenerated). Full manual editing, reorder, duplicate, delete with undo,
  character sheet for consistent prompts, visual style, stale-script warning,
  narration coverage. Export as CSV shot list, Markdown, JSON; copy all prompts.
- **AI Assistant** (`/assistant`). One conversation per project plus a general
  studio thread, stored locally. The assistant sees a context block built from
  the project (details, notes, script, packaging, scene list, characters, media
  counts, other projects) — viewable via "What it can see". It can propose
  actions (rename, status, target date, description, niche, append notes,
  replace/append script, create project); each appears as a card and only runs
  when you press **Apply**. Invalid proposals are shown as non-runnable.
- Project workspace pipeline links to the script and storyboard with real word
  and scene counts; "Ask the assistant" opens the project's thread.
- IndexedDB upgraded to version 2 (adds `threads`); Phase 1 data migrates in place.

### Verification

- `tsc --noEmit`, `eslint src`, `next build` (24 routes): clean.
- End-to-end against a local mock of all three provider APIs (a test fixture
  outside the app, never shipped). Checked: streaming for each adapter; the
  Anthropic request shape (model, effort, JSON-schema output, fallback beta
  header); script generation → review → apply; selection-only transform; ideas,
  titles, tags (normalised hashtags); persistence after reload; storyboard
  generation with character linking; replace-confirmation; per-field scene
  regeneration; CSV/MD/JSON exports; assistant streaming, Markdown rendering,
  action apply (status change persisted), invalid action handling, applied-action
  notes fed back to the model, create-project from the studio thread,
  conversation switching; provider 429 surfaced with Retry; corrupt provider
  preference recovers.
- No provider configured: every AI control disabled with a setup notice; manual
  editing still works.
- Guard: missing/foreign Origin → 403, unknown task/provider → 400, oversized
  body → 413, rate limit → 429, Basic auth → 401 without/with wrong credentials.
- `/api/integrations` never contains key values.
- 375 px: no horizontal overflow on Script Studio, Storyboard, Assistant, project page.
- Phase 1 regression: all routes render; no console errors.

### Issues found and fixed during testing

- Default storyboard scene count used the target length (40 scenes for a
  51-word draft) → now based on the script's actual narration length.
- Anthropic client could pick up an ambient `ANTHROPIC_AUTH_TOKEN` from the
  host → it now uses only `ANTHROPIC_API_KEY`.

### Known limitations

- **The Anthropic adapter was verified against a mock of the Messages API, not
  the live API** (no key was used). Same for the OpenAI-compatible and Ollama
  adapters. A first real call with your own key is the remaining check.
- Research uses the model's own knowledge; there is no web search. Facts are
  marked `[VERIFY]` for you to check.
- The rate limit is in memory per server instance (on Vercel, per function
  instance). It limits abuse but is not a global quota; use `STUDIO_BASIC_AUTH`
  or Vercel protection for public deployments.
- Long generations are bounded by the host's function timeout (`maxDuration`
  300 s); a 30-minute script on a slow local model may need splitting.
- Conversations and scripts live in this browser only, as with all Phase 1 data.


## Phase 3 — Voice Studio (2026-12-20)

### Delivered

- **Server TTS layer** (`src/server/voice/elevenlabs.ts`, `POST /api/voice/voices`,
  `POST /api/voice/speak`): the ElevenLabs key never leaves the server. Same
  guard as the AI route (same-origin, body size limit) with its own rate-limit
  bucket (`VOICE_RATE_LIMIT_PER_MINUTE`, default 120). Inputs are validated:
  voice id format, model allowlist, ≤ 5,000 characters, settings clamped.
  ElevenLabs errors map to plain messages (bad key, out of credits, plan
  doesn't allow this, voice removed, rate limited, text too long).
- **Voice library** (`/voice`): your ElevenLabs voices with search, filters
  (gender, accent, language, use case), preview clips and "load more".
- **Voice profiles**: a saved voice, model (Multilingual v2, Flash v2.5, v3,
  v4) and settings (stability, similarity, style, speed 0.7–1.2×, speaker
  boost). Each profile has a "Generate sample" test that costs characters, and
  is labelled that way.
- **Narration** (`/voice/[project]`): the script or the storyboard scenes are
  split into sentences (headings and `[cues]` skipped). Generate all missing
  sentences (asks first above ~1,500 characters; runs two at a time; can be
  stopped; retries rate limits twice) or redo any one sentence. Neighbouring
  sentences are sent as context so a redone line matches its surroundings.
  Each sentence shows whether its audio is ready, out of date (text edited)
  or from another voice. Updating from a changed script keeps the audio of
  unchanged sentences.
- **Export**: join the full narration or one storyboard scene, with pauses
  (tight / natural / relaxed) between sentences, paragraphs and scenes. Play it
  with a seekable waveform, download it as a WAV, or save it to the Asset
  Library (tagged `narration`, assigned to the project).
- **Free preview**: your browser's built-in voice reads sentences or the whole
  narration at no cost. It is labelled everywhere as preview-only, because
  browsers can't record it to a file.
- **Without a key**: a setup notice explains what is missing. Splitting,
  editing, browser preview, playback and export of audio already made all
  still work.
- Wiring: the project pipeline's Voice step links to the narration page and
  shows "N of M voiced". The storyboard has a **Narrate** link. The assistant
  sees the narration status. Duplicating a project copies its audio; deleting
  a project frees it.
- Data: IndexedDB v3 adds `voiceProfiles` and `takes` (audio per sentence).

### Decisions

- **ElevenLabs only, no OpenAI TTS.** When Phase 3 resumed, you said "continue"
  without choosing, so I went with my recommendation. OpenAI's docs say every
  Speech API model shuts down on **6 Jan 2027**, about three weeks from now. The
  `VOICE_PROVIDER_IDS` list and the adapter shape leave room for another
  provider later.
- Sentence audio is kept as the MP3 ElevenLabs returns (`mp3_44100_128`, which
  works on the free tier). The joined export is WAV because browsers can't
  encode MP3 natively.

### Verification

- `tsc --noEmit`, `eslint src` and `next build` (27 routes) are clean.
- API routes against a mock ElevenLabs server:
  - Requests from another origin get 403.
  - Bad voice id or unknown model get 400; unknown voice 404; out of credits 402.
  - The voice rate limit returns 429 after the limit and doesn't use up the AI bucket.
  - Settings outside the allowed range are clamped (stability 3 → 1, speed 9 → 1.2).
  - Context text is sent only to models that support it (not v3).
  - Flash models get text normalisation turned on.
  - The `character-cost` header is passed back.
  - No key appears in any response or page.
- Browser, end to end:
  - Voice library: search, accent filter.
  - Profile: create, sample generation, sample cleared when a setting changes, save.
  - Split a script: headings, cues and a very short sentence handled.
  - Generate all 6 sentences: a 429 was retried and succeeded.
  - Edit one sentence: shown as "Text changed"; redid only that one, and the old audio was deleted.
  - Joined 18.4 s narration: plays with a waveform and saves to the Asset Library (WAV, 400-point waveform, tagged).
  - Script edited afterwards: the "changed" banner appears; updating kept 5 of 7 sentences' audio.
  - The out-of-credits error stopped the run with a clear message.
  - Storyboard mode: grouped by scene, joined one scene.
  - No-key mode, as described above.
  - Duplicate copies its audio (new ids); delete frees it (no orphaned audio left).
  - Layout at 375 px on all main pages; all 16 module routes return 200.
  - No console errors after the fixes below.
- Phase 1 and 2 regression: AI streaming through the Ollama adapter (mock), the
  integrations panel, project workspace, script and storyboard pages.

### Issues found and fixed during testing

- The browser-voice check differed between the server and the browser, which
  caused a React hydration error on voice pages. It now reads after hydration.
- `/voice` overflowed by 30 px at phone width (grid columns didn't shrink).
- Sentence boxes were taller than needed (a base style overrode the compact size).
- The end-of-run toast was fired from inside a state update (it could fire twice).
- "Update sentences" replaces edits made only in the narration. The banner now says so.

### Known limitations

- **Tested against a mock of the ElevenLabs API, not the live service** (no
  key was used). The request shapes come from ElevenLabs' current API
  reference. A first real generation with your key is the remaining check.
- Joined narration is WAV: about 5 MB per minute. It is stored in this browser
  like all other assets.
- Browser-voice previews can't be exported (a browser limitation, stated in the UI).
- Pitch can't be set for ElevenLabs voices (their API has no pitch control).
  The UI says to pick a different voice instead.
- Audio for sentences you remove from a narration stays stored until you undo,
  or until the project is deleted.

## Phase 4 — Image Studio (2026-12-20)

### Delivered

- **Four image providers, all optional and server-side.** Keys are read on
  the server only; the browser never sees them.
  - Cloudflare Workers AI, FLUX.1 schnell. This is the **free** route: 10,000
    neurons a day, roughly 50–200 images.
  - OpenAI GPT Image 2.6, Flare and Sunburst. Paid; takes up to 6 reference
    images.
  - fal.ai: FLUX schnell, FLUX.2, dev, pro 1.1 and Kontext. Paid; runs on a
    queue.
  - Replicate: FLUX schnell, dev (image-to-image), 1.1 pro and Kontext pro.
    Paid; returns results later, by polling.
  - With no provider configured, the studio explains what to set up and keeps
    Generate disabled. Prompts, library images, scene images and character
    references still work.
- **Image Studio** (`/images`, `/images/[id]`).
  - Prompt; link to a storyboard scene, which fills the prompt from the
    scene's image prompt, its characters' looks and their reference images.
  - 12 style presets.
  - Shapes 16:9, 9:16, 1:1, 4:3 and 3:4, defaulting to the project's format.
  - 1–4 images; seed; quality (OpenAI).
  - An avoid-list. None of these models has a negative prompt, so it is added
    to the prompt as "Avoid: …" and the form says so.
  - Input images per model: references, start image with a strength slider,
    or the image to edit for Kontext.
  - The exact text sent is shown before you generate.
  - The cost of each model is shown next to it.
- **Jobs and history.**
  - Every run is saved in the browser with its status, settings and results.
  - Async jobs are polled. A job left running when the page closes resumes
    on the next visit; one that can't be resumed is marked "Interrupted".
  - Cancel is sent to the provider as well.
  - "More like this" re-runs with a new seed; "Reuse settings" loads a run
    back into the form.
  - Removing a run from history keeps or deletes its images, your choice.
- **Results are library assets.**
  - Every image is saved to the Asset Library in the project, tagged
    `ai-image` and the style name.
  - Remote outputs (fal, Replicate) are downloaded through a server proxy
    that accepts only each provider's own output hosts, follows at most 3
    redirects and re-checks each one, accepts only JPEG/PNG/WebP up to 25 MB,
    and sends the Replicate token only to Replicate's host.
- **Storyboard integration.**
  - Scenes tab: per-scene Generate, "Generate N missing" (with a cost
    confirmation), pick from library, clear. A scene's first generated image
    becomes its picture if it has none.
  - Characters tab: reference images, sent automatically with that
    character's scenes to models that take input images.
  - The storyboard's scene cards show the image and link to "Generate image"
    or "Change image".
  - The project pipeline shows "N of M scenes" for Images.
  - The AI Assistant's context includes the image status.
- **Viewer.** Download; use the image for a scene; make it a character's
  reference; use it as an input image; delete it.
- Deleting an asset anywhere (viewer, Asset Library) now also clears it from
  scenes, character references and the project thumbnail.
- Separate rate-limit buckets: `IMAGE_RATE_LIMIT_PER_MINUTE` (generate,
  default 60) and `IMAGE_POLL_RATE_LIMIT_PER_MINUTE` (status, default 600).
- The local database moved to version 4, which adds the `imageJobs` store.

### Verification

- Typecheck, lint and production build are clean (32 routes).
- **Every provider was tested against a local mock** that follows each API's
  documented request and response shapes. No real provider was called.
  - Cloudflare:
    - It got only `prompt` and `steps`.
    - Its 429 ("daily free allowance") is reported as rate-limited.
  - OpenAI:
    - 1536×864 for 16:9; low quality.
    - The character reference went through `/v1/images/edits`.
    - `moderation_blocked` is reported as a content-policy error.
  - fal:
    - It got the queue headers (`X-Fal-Store-IO: 0`, 1-day lifecycle).
    - The `image_size` enum and seed were passed through.
    - Kontext got the `image_url` data URL.
    - Cancel reached the provider.
  - Replicate:
    - flux-dev got `image` and `prompt_strength` 0.6.
    - Four outputs were downloaded through the proxy with the token.
    - 402 is reported as a credits error.
    - A job was resumed after a page reload.
- **API checks:**
  - 403 without a same-origin `Origin`.
  - 400 for an unknown model, or for Kontext without an image.
  - 503 when the provider isn't configured.
  - An unknown job id is rejected.
  - The proxy rejects other hosts and cloud metadata addresses.
  - An expired output returns 410.
- **In the browser:**
  - Single runs, the scene batch with one rate-limited scene, auto-assign,
    references, start images, cancel, reload during a job, remove with
    "Delete images too".
  - Deleting a character's reference image clears it from the character and
    the scene.
  - With no providers, the setup notice shows and Generate stays disabled.
  - 375 px: no horizontal overflow on any tab.
  - No new console errors.
- **Regression:**
  - All 16 module pages return 200.
  - Script and storyboard editors load.
  - AI text streaming via Ollama works.
  - Voice pages load.
  - Settings lists Cloudflare Workers AI.

### Issues found and fixed during testing

- Deleting an image in the Asset Library left dangling scene, character and
  thumbnail references. Cleanup now happens in the assets store, for every
  place an asset can be deleted.
- A job on a fixed-size model (Cloudflare) listed the form's shape. It now
  shows "fixed size".

### Known limitations

- **Tested against mocks, not live APIs.** Request shapes follow the
  providers' published docs (checked 2026-12-20). A real key for each
  provider should be tried once before relying on it.
- Replicate does not publish its exact `aspect_ratio` / `output_format`
  enums outside the signed-in schema. Only the common ratios are sent.
- fal documents data-URL inputs for "some models"; Kontext was not confirmed.
  If it rejects them, the studio shows the provider's error.
- Cloudflare's FLUX.1 schnell has one fixed size and no seed. The form
  disables both.
- Replicate deletes outputs after 1 hour and fal after 1 day. A job resumed
  after that reports the images as expired, because results are saved to the
  library as soon as they arrive.
- Local ComfyUI / Stable Diffusion is deferred: each install needs its own
  workflow file. Stability AI was not added; FLUX on fal/Replicate covers the
  same ground.
- Reference images are downscaled in the browser (1024 px for OpenAI, 768 px
  for others) to keep requests small.
- Images live in this browser's storage, like all assets until the Postgres
  and object storage phase.

## Phase 5 — Animation Studio (2026-12-20)

### Delivered

- **Animation Studio** (`/animation`, `/animation/[id]`): a project picker
  ("N of M scenes animated"), then a clip form, a Scenes tab and a Clips tab.
- **Free pan & zoom clips** rendered in the browser (`src/lib/video/motion.ts`):
  seven camera moves (push in, pull out, pan left/right, tilt up/down, push in
  and drift), strength, 3–20 s, 16:9 / 9:16 / 1:1, 720p or 1080p. Frames are
  drawn on an OffscreenCanvas and encoded with WebCodecs through
  [mediabunny](https://mediabunny.dev) (MPL-2.0) into MP4 (H.264), or WebM if
  the browser can't encode H.264. Nothing is uploaded and nothing is charged.
  Renders run one at a time with a progress bar.
- **AI image-to-video** through the server (`/api/video/{generate,status,cancel,fetch}`):
  - fal.ai: Wan 3.0, MiniMax H3 Max (also works from text alone), Veo 3.1 Fast,
    Kling 3 Pro.
  - Replicate: Wan 2.7.
  - Each model's own lengths, resolutions, shapes, sound, seed and avoid-list
    are offered, and the server checks them again.
  - Keys stay on the server; same-origin check and per-IP rate limits
    (`VIDEO_RATE_LIMIT_PER_MINUTE`, `VIDEO_POLL_RATE_LIMIT_PER_MINUTE`).
- **Cost shown before every AI clip**: "Estimated cost: $0.80 (8 s × $0.10/s)",
  from the provider's published per-second price for that resolution and sound
  setting; the button repeats it. Where the API publishes no price (Replicate's
  Wan 2.7) the form says so instead of guessing. No run time is promised
  (providers don't publish one); elapsed time is shown while it runs.
- **Jobs survive reloads.** AI jobs keep the provider's job id in IndexedDB
  and are picked up again on reload (20-minute limit). A local render that a
  reload interrupts is marked "Interrupted… Render it again". Cancel stops the
  provider job.
- **Per-scene suggestion** with its reason (`src/lib/video/recommend.ts`):
  pan & zoom when the scene's camera notes or animation prompt describe a
  camera move over a still, AI video when they describe subjects moving.
  Rule-based on the scene's own words, not a model, and shown as a
  suggestion. Without an AI provider the free move is offered instead.
- **Batch**: "Animate N scenes" fills every scene that has an image and no
  clip, following the suggestions. AI is opt-in in the dialog, with the
  total estimate.
- **Scene links**: `Scene.videoAssetId`. A scene's first finished clip
  becomes its clip; "Use for scene…", "From library" (video picker) and
  "Clear" change it. Deleting the asset clears it everywhere.
- Clips list: preview, download, again/retry, reuse settings, remove (keep or
  delete the clip).
- Wired in: project pipeline row ("N of M scenes"), storyboard scene cards
  ("Animate" / "Change clip" link and a Clip marker), assistant context line,
  Settings provider notes. Without a video key, the page shows which keys to
  add and that they are paid.
- **Refactor**: the image download proxy and the new video one share
  `src/server/media-proxy.ts` (host allowlist, re-checked redirects, type
  check, streamed byte cap).

### Decisions

- OpenAI's video API (Sora) was shut down on 24 Sep 2026, so it is not
  offered; the setup notice says so.
- fal is the main AI provider (several models, published per-second prices,
  queue API). Replicate is offered for Wan 2.7 only; its other video models'
  input schemas could not be verified.
- Start images are downscaled in the browser to a 1280 px JPEG and sent as
  data URLs.
- Finished fal videos are fetched straight from fal's CDN when it allows it,
  and otherwise through `/api/video/fetch`, because a serverless function's
  response size is limited.

### Verification

- `tsc`, ESLint and `next build` are clean (37 pages).
- **API against a local mock of fal and Replicate:**
  - Request bodies matched the documented field names and types for all five
    models (Wan `start_image_url` + integer duration; Veo `"8s"` and
    `generate_audio`; Kling `"10"` with no seed or shape; H3 text-only;
    Replicate `first_frame`).
  - Polling worked; fal's result URL was read from `video.url`.
  - The download proxy returned the MP4. Replicate's request carried the
    token. Unknown hosts were refused (400) and expired files returned 410.
    An image URL was refused as "not a supported video".
  - Rejected: wrong duration for the model, missing start image, non-data-URL
    image, foreign origin (403), unknown job. Replicate 402 came back as "no
    credit". Cancel returned 204 and reached the provider.
- **Browser:**
  - Pan & zoom render: 8 s, 1920×1080, `video/mp4`, about 30 s to render.
    The first and last frames differ, so it really moves.
  - The MP4 was then served by the mock as the "AI" output, so AI clips were
    real playable files.
  - AI clips: Veo with sound showed $0.80 → $1.20 when sound was ticked.
    Wan was refused by the safety check, with the message shown. A clip
    auto-assigned to an empty scene.
  - Replicate showed "price not published". Reload mid-job resumed and
    finished; cancel worked; a render interrupted by reload was marked
    interrupted; retry re-rendered and assigned.
  - Batch dialog; video picker; deleting a clip used by two scenes cleared
    both.
  - Storyboard link pre-fills the scene. No-key setup notice shown, with AI
    disabled.
  - 375 px: no horizontal overflow on either tab. No new console errors.
- **Regression:** all 16 module routes return 200; Ollama streaming
  (`script.transform`) works; Cloudflare image generation works; the image
  download proxy (now shared code) works.

### Known limitations

- **Tested against mocks only.** No real fal or Replicate account was used,
  so these are unconfirmed against the live services:
  - that fal accepts data-URL start images for these models (if it doesn't,
    its error is shown; the fix would be an upload to fal storage first);
  - the owner/app status paths inferred for `alibaba/…` and `minimax/…`;
  - Replicate's Wan 2.7 input schema (taken from its README) and output
    shape.
- Kling 3 Pro's price differs between fal's model page ($0.112/s) and its
  pricing table ($0.14/s); the estimate uses the model page.
- The direct-from-CDN download path wasn't exercised (the mock is plain HTTP),
  only the proxy fallback.
- On Vercel, a proxied download is limited by the function's response size
  and time limits; very large clips may need the direct path.
- Pan & zoom needs WebCodecs (current Chrome, Edge, Safari; Firefox 130+).
  Otherwise the option is disabled with the reason.
- Local renders can't resume after a reload; they are marked interrupted.
- Text-to-video without an image works only with MiniMax H3; no parallax
  (depth) effect yet.

## Phase 6 — Video Editor (2026-12-21)

### Delivered

- **Editor** (`/editor`, `/editor/[id]`): a project picker, then a
  multi-track editor per project. The timeline is saved in the project
  (`project.timeline`) with a 600 ms debounced autosave and a flush when the
  page is left; the header shows the save state.
- **Timeline model** (`src/lib/editor/model.ts`, pure TypeScript): visual,
  audio and text tracks; visual clips (video or image) with in-point, framing,
  pan & zoom camera move, look (8 filters), opacity, transition in (cut, fade,
  crossfade, wipe, slide) and fade out; audio clips (library audio or Voice
  Studio takes) with volume and fades; text clips (caption, title, lower
  third) with size, colour and word highlight. Operations: add, move (also
  between tracks of the same kind), trim either edge, split (the camera move
  continues across the cut), duplicate, delete, add/rename/reorder/remove
  tracks, mute and hide.
- **Build from storyboard** (`assemble.ts`): one click places every scene's
  chosen clip, or its image with a suggested pan & zoom, timed to the
  narration takes, plus the narration itself and captions made from the
  narration text. A report says which scenes have no picture (left as gaps)
  and which sentences have no audio. Rebuilding is one undo step. When the
  narration changes in Voice Studio, a banner offers to update only the
  narration and caption tracks.
- **Editing UI**: media bin (this project's media, optionally all projects;
  drag onto a track or add at the playhead; import), preview with transport,
  timeline with ruler scrubbing, snapping to clip edges and the playhead, zoom,
  multi-select, drag to move or trim, audio waveforms, and an inspector for
  every clip property and track volumes. Undo/redo (100 steps; one step per
  drag). Keyboard shortcuts with a help dialog (`?`). Below 1024 px the layout
  stacks, with Properties and Media in tabs.
- **Preview** (`player.ts`): the same Canvas 2D compositor as the export
  (`render.ts`), real video elements for video clips, and a Web Audio mix with
  per-clip and per-track gain and fades.
- **Export** (`export.ts`): rendered in the browser with WebCodecs through
  mediabunny. 720p, 1080p or 4K; 24, 30 or 60 fps; 16:9, 9:16 or 1:1. MP4
  (H.264 + AAC) where the browser can encode it, otherwise WebM. Progress with
  frame count, elapsed time and time remaining; cancel at any point. The file
  goes to the Asset Library (tagged `export`, with thumbnail and dimensions)
  and can be downloaded. Media that's missing is listed before export and left
  out. Free; nothing is uploaded.
- **Wiring**: the project page's Edit and Export steps link to the editor and
  show the cut length and number of exports; the assistant's context includes
  the timeline summary; asset deletion warns that timelines will show the
  media as missing; `CURRENT_PHASE = 6`.

### Decisions

- **One compositor for preview and export**, so what you see is what is
  rendered. Canvas 2D rather than WebGL: the effects used (filters, opacity,
  transforms, clipping) are all native to it.
- **Captions come from the narration text and take timing**, not
  transcription: sentence timing is exact; the highlighted word within a
  caption is estimated from character counts, and the inspector says so.
- **mediabunny for encoding and muxing** (already used in Phase 5) instead of
  mp4-muxer plus FFmpeg.wasm. No FFmpeg fallback: it is large and slow, and
  every browser that can run the rest of the editor has WebCodecs.
- **Undo stores document snapshots**: simple and safe for documents of this
  size.
- **Overlapping clips on one track are allowed**; the later one draws on top.
  Video clips stretched past their source hold the last frame, and the clip
  says so.

### Verification

- `tsc`, `eslint` and `next build` (38 pages) are clean.
- **Build from storyboard** on a 3-scene test project: the scene with a clip
  used the clip, the scene with only an image got a pan & zoom, the scene with
  neither was reported as a gap, 5 voiced sentences were placed with
  captions, and 2 without audio were reported.
- **Editing in the browser**: selection, split under the playhead, undo and
  redo, a real mouse drag to move a clip and to trim an edge, Alt+arrow
  nudges, inspector changes (look, camera move, crossfade, text), adding
  media and text at the playhead. The autosave survived a reload.
- **Playback**: 3.0 s of timeline played in 3.07 s of real time, with the
  frame and captions drawn correctly.
- **Export, checked by decoding the file**:
  - 16.8 s storyboard cut at 720p: 505 frames, 1.9 MB.
  - 13 s manual edit at 720p: 1280×720, 13.01 s long. Frames:
    - 0–8 s: the colour video.
    - 8.15 s and 8.4 s: the crossfade, with colour falling 118 → 12.
    - After 8.5 s: the black-and-white image (colour 0).
    - Audio: the tone is present for 0–6 s (RMS 0.21) and silent after.
  - 1080p export: 9 s.
  - 4K export cancelled at frame 15: no file was saved.
- **Missing media**: an image deleted from the library shows as "media
  missing" on its clip, "Missing" in the preview and a warning in the export
  dialog.
- **Layout**: at 375 px there is no horizontal overflow and the tabs work.
  Field ids are unique.
- **Console**: no errors from the app.
- **Regression**: all 16 module routes and `/api/integrations` return 200;
  assistant streaming (Ollama mock) works; Cloudflare image generation works.

### Issues found and fixed during testing

- **Keyboard shortcuts**: they checked the event target in a way that failed
  for keys sent to the document; they now use a proper element check.
- **Preview playback froze** while narration audio decoded: the clock
  restarted from the old position. It now keeps time on the wall clock
  until the audio is scheduled.
- **The saved export pointed at a scratch file** that was then deleted, so
  the library copy was unreadable. The finished file is now read into memory
  before the scratch file is removed.
- **Exports were saved without a thumbnail or dimensions**, because the
  library's probe was skipped. Now fixed.
- **React strict mode**: the media cache was disposed and then reused; it is
  now safe to reuse after `dispose()`.

### Known limitations

- **Transcription of imported audio isn't included.** Captions come from
  Voice Studio narration only; caption clips can also be typed by hand.
- **Exporting needs WebCodecs** (current Chrome, Edge and Safari; Firefox 130
  and later). Otherwise the export dialog says so and export is disabled.
- **4K encoding depends on the device's hardware encoder.** If it isn't
  supported, the export stops with a message.
- **The tab must stay open while exporting**, and some devices slow down
  rendering in background tabs.
- **Memory**: the finished file is read into memory once to save it, so very
  long 4K exports need memory equal to their size.
- **Undo history** is kept per editing session, not across reloads; the
  timeline itself is saved.
- **No keyframes, speed changes, chroma key or audio effects** beyond volume
  and fades.

## Phase 7 — Thumbnail Studio, Music & Sound, YouTube SEO (2026-12-21)

### Delivered

**Thumbnail Studio** (`/thumbnails`, `/thumbnails/[id]`)

- A layered editor on a 1280 × 720 canvas, with image, text and shape (box,
  circle, arrow) layers.
  - Layers can be moved, resized (handles also work on rotated layers), rotated
    and faded, and given a shadow. Moving snaps to the edges and centre lines;
    Alt turns snapping off.
  - Each layer can be hidden, locked, reordered or duplicated.
  - Undo and redo cover every change. One drag or one slider move counts as one
    step.
  - Keyboard shortcuts: arrows nudge (Shift for 10 px), `[` `]` change the
    order, Ctrl+D duplicates, Delete removes, Ctrl+Z / Ctrl+Shift+Z undo and
    redo.
- **Text** has four fonts (Anton, Bebas Neue, Instrument Sans, Instrument
  Serif, all from `next/font`), outline, background box, alignment, capitals
  and line spacing. Words wrapped in `*asterisks*` take the accent colour.
- **Images** can be cropped and zoomed, repositioned, mirrored, and adjusted
  for brightness, contrast, saturation and blur, with rounded corners and a
  border.
  - Pictures come from the library (including Image Studio's AI images), from
    a new import, or from a **frame of any video**, saved at the video's full
    resolution.
- **Background removal on the device**:
  - It uses MODNet (Apache-2.0) through transformers.js, with the ONNX runtime
    served from the app. The model (26 MB) downloads once from Hugging Face.
  - The cut-out is saved as a new image that keeps the source's licence; undo
    goes back to the original.
- **Templates** are built from the project's title and scene images: bold text
  left, caption band, centred headline, side by side (VS) and framed picture.
  A blank canvas is also available.
- **Previews** show the thumbnail at search-result, home-feed and
  suggested-video sizes with a length badge. An optional overlay marks where
  YouTube puts the length badge.
- **Export**:
  - Sizes: 1280 × 720 (JPEG quality is stepped down until the file is under
    2 MB), 1920 × 1080 and 3840 × 2160, as JPEG or PNG.
  - The file is saved to the library (tag `thumbnail`) and set as the
    project's thumbnail, and can be downloaded.
  - The page says when the design has changed since the last export.

**Music & Sound** (`/audio`, `/audio/[id]`)

- **Free generators that run on the device**. They synthesise sound with the
  Web Audio API and save it as WAV, with the licence "My own work". No samples
  are used.
  - Music beds: six moods (calm, uplifting, reflective, mysterious, tense,
    energetic) with chord, bass, melody and drum parts. Length is 10 s to 3 min
    and defaults to the edit's length. Tempo and key can be changed, and each
    variation is reproducible.
  - Sound effects: whoosh, riser, impact, pop, ding, shimmer, wind and room
    tone, with length, intensity and pitch controls.
- **Optional ElevenLabs** through new server routes. The key stays on the
  server.
  - `POST /api/audio/sfx` uses the sound effects model
    `eleven_text_to_sound_v3`, with length, loop and prompt influence.
  - `POST /api/audio/music` uses Music `music_v2_5` (paid ElevenLabs plans
    only), instrumental by default, 10 s to 3 min.
  - Results are saved to the library straight away, because they have already
    used credits. Their licence is "AI-generated", with the model named.
- **Ideas from the storyboard**: words in each scene's music and sound notes
  are matched to a mood or effect, and one click sets up the right generator.
  The text can also be sent to the ElevenLabs tabs.
- **Audio library** for the project or the whole library: play, import, edit
  the licence, and **add to the edit**.
  - A sound can be placed at 0:00 or at the start of any scene. A sound made
    from a scene idea starts at that scene.
  - Music goes onto a free Music track at 30% volume with fades, and is trimmed
    to the end of the edit. Effects go onto a "Sound effects" track. New tracks
    are added when the existing ones are busy.
- **Licence warnings**: audio in the edit with no licence, or with a
  non-commercial licence, is listed at the top of the page.

**YouTube SEO** (`/seo`, `/seo/[id]`)

- **One SEO document per project**, started from Script Studio's packaging and
  autosaved. Placeholder chapters in the drafted description are removed.
- **Search phrase**: titles and the opening lines of the description are
  checked for it.
- **Title**: the current title and saved options are checked side by side
  against the 100-character limit, the roughly 60 characters search results
  show, `<` `>`, use of capitals, repeated punctuation and hashtags in the
  title. Options can be added by hand or suggested by AI (`script.titles`).
- **Summary**: written by hand or by AI (`script.description`, with its
  chapters removed). An existing summary is replaced only after you confirm.
- **Chapters come from the edit**: each storyboard scene's first clip on the
  timeline sets its start time.
  - YouTube's rules are applied: the first chapter at 0:00, at least three
    chapters, each at least 10 s. Short chapters are merged with a neighbour,
    keeping the longer part's name.
  - Names can be edited. Without an edit, times are estimated from the
    storyboard, and the page says so.
- **Credits** are built from the licences of every image, clip and sound in the
  edit. Missing or non-commercial licences are flagged.
- **Tags and hashtags**:
  - A tag budget counted the way YouTube counts it (separators, and quotes
    around tags with spaces). Duplicates and tags over 100 characters are
    flagged.
  - Hashtag checks cover the three shown by the title and the limit of 60.
  - AI suggestions (`script.tags`) are offered for you to accept, with no
    search-volume claims.
- **Assembled description** with a live character count (5,000 limit), checks
  and Copy. Tags can be copied too. Publishing from the studio is Phase 8.

**Licences and wiring**

- **Every asset has an optional licence**: kind, author, source, credit line
  and notes. It is edited in the Asset Library inspector and on the Music &
  Sound page.
- **Project page**: the workspace has Sound, Thumbnail and SEO steps showing
  real state and linking to each module.
- **Assistant**: its context has a Publish section covering the thumbnail and
  SEO state.
- **Modules**: the module list and the phase number are updated to 7.

### Decisions

- **Background-removal model**:
  - Chosen: MODNet, Apache-2.0 and about 26 MB. It is made for people and
    portraits, and the button says so.
  - Rejected: RMBG-1.4 and 2.0 (non-commercial licence), ISNet (AGPL) and
    BiRefNet-lite (MIT, but 115–224 MB).
  - The ONNX runtime files are copied from `node_modules` into `public/ort/`
    by `predev`/`prebuild`, so nothing loads from a third-party CDN.
- **Freesound is not integrated.** Its API terms allow use "only for
  non-commercial purposes", and downloading original files needs OAuth. That
  doesn't fit monetised YouTube videos.
- **No bundled music library.** Licensing every bundled track for every user's
  monetised channel can't be guaranteed. The procedural generators make audio
  whose rights are clear, and imports carry the licence the creator records.
- **No AI generation inside the Thumbnail Studio itself.** AI images come from
  Image Studio, which already handles providers, costs and job resumption, and
  appear in the image picker.
- **The 2 MB limit at 1280 × 720** matches what the YouTube Data API's
  thumbnail upload is expected to accept; Phase 8 will confirm it. YouTube Help
  recommends 3840 × 2160, which is also offered.
- **SEO checks are rules, not scores.** No click or ranking predictions are
  made, and the page says so.

### Verification

- `next typegen`, `tsc --noEmit` and `eslint src` are clean, and
  `next build` passes. All 16 module routes return 200.
- **Thumbnail Studio** (browser):
  - Template applied; image imported through the picker. A real mouse drag
    moved the title, and Shift+arrow nudge and undo worked.
  - **Background removal ran for real**: the model downloaded and ran on the
    device. The saved cut-out PNG had alpha 0 in the background and 255 on the
    subject.
  - Exports: 1280 × 720 JPEG at 37 KB, and 3840 × 2160 PNG at 1.8 MB in
    1.6 s. Both were saved and set as the project thumbnail.
  - A frame grab at 0:04 was saved at 1920 × 1080 and added as a layer.
  - The design persisted across a reload, and the "changed since export" note
    appeared.
  - The 375 px layout has no horizontal overflow and uses Properties/Layers
    tabs.
- **Music & Sound**:
  - A 13 s "uplifting" bed decoded to exactly 13.0 s, stereo, peak 0.88. RMS
    was 0.005 in the first half-second, about 0.1 in the middle and 0.001 at
    the end.
  - Saved with the "own" licence.
  - Added to the edit: placed on a new "Music 2" track (the Music track was
    busy) at 0.3 volume with 1 s / 3 s fades.
  - An impact effect from a storyboard idea was placed at that scene's start
    (0:37) on a new "Sound effects" track. The Video Editor opened with both
    tracks.
  - Licence set to CC BY-NC: the warning appeared on the page and in SEO
    credits.
  - ElevenLabs routes, tested against a mock server:
    - Successful SFX and music requests.
    - A validation error from the provider (422) shown as its message.
    - Music on a plan without access (403) shown as "Your ElevenLabs plan
      does not include this model or feature."
    - Out-of-range length rejected before any call; cross-origin calls
      refused.
  - Tested through the UI too: an AI effect was saved with the "AI-generated"
    licence.
- **SEO**, on a seeded project (5 scenes, 90 s edit):
  - The project was seeded from packaging with placeholder chapters removed.
  - Chapters came out as 0:00 / 0:37 / 1:07 after merging two short scenes. An
    edit without scene markers gave the same result.
  - A chapter rename showed in the description.
  - Credits included the CC BY line, and the CC BY-NC sound was flagged.
  - AI title options and tag suggestions worked (Ollama mock).
  - The tag budget updated (71 → 159 of 500), and a duplicate tag was skipped.
  - Everything persisted across a reload. The 375 px layout fits.
- **Regression**:
  - Assistant streaming, Cloudflare image generation and the ElevenLabs
    voice list still work.
  - The project workspace shows the new steps.
  - The assistant's context includes the Publish section.

### Issues found and fixed during testing

- **Music beds ran longer than asked** (the ending rang out after the chosen
  length). The ending now fits inside it.
- **Preview names followed the controls, not the result.** After switching
  effect or mood, the old sound showed the new name. The name now comes from
  what was rendered.
- **Chapter names after merging**: the first rule kept the earlier scene's
  name even when it was only a few seconds of the chapter. Merges now go
  shortest-first and keep the longer part's name.
- **Edits assembled before Phase 7** have no scene markers on their clips.
  Chapters and "add at scene start" now fall back to matching clips to scenes
  by their image or video, in order.
- **Licence text fields** now save the field's own value when you leave it.

### Known limitations

- **ElevenLabs sound effects and music were tested against a mock**, not the
  live API, because no key was available. Request shapes follow ElevenLabs'
  published API reference. The commercial terms for each plan are
  ElevenLabs'; check them for your plan.
- **Background removal**:
  - It works best on people, and other subjects may be cut badly.
  - It runs on the CPU (WebAssembly) and can take several seconds.
  - The first use needs to reach huggingface.co. One 404 was logged during
    that first download, from the library looking for optional files; it did
    not happen on later runs.
- **The built-in music is simple synthesis**, suitable as background, not as
  a produced track.
- **Adding sound while the Video Editor is open in another tab**: that tab
  doesn't pick up the change and may overwrite it when it saves. Reload the
  editor after adding sound.
- **Thumbnail undo history** lasts for the editing session; the design itself
  is saved. Fonts are limited to the four bundled ones.
- **SEO output is copied into YouTube Studio by hand** until Phase 8 adds
  publishing through the YouTube API.

## Phase 8 — YouTube integration (2026-12-21)

### Delivered

- **Connecting a channel** (Channel Manager):
  - Google's own consent page through OAuth 2.0 (authorization code + PKCE +
    state). The studio never sees a Google password.
  - Scopes: `youtube.force-ssl` (upload and edit), `youtube.readonly` and
    `yt-analytics.readonly`. If Analytics isn't allowed, only the Analytics
    tab is turned off, with a note saying why.
  - Tokens are kept in an encrypted HttpOnly cookie (AES-256-GCM, key derived
    from `AUTH_SECRET`), limited to `/api/youtube`. Page scripts can't read it.
    Access tokens are refreshed on the server shortly before they expire.
  - Disconnect revokes the token at Google and clears the cookie.
  - Without Google settings, a setup card lists what's missing, the steps in
    Google Cloud, and the exact redirect URI with a Copy button.
- **Channel header**: name, handle, avatar, subscribers, public videos, views,
  a YouTube Studio link, and warnings when long uploads (over 15 minutes) aren't
  allowed or a permission is missing.
- **Uploads tab**: the channel's videos, newest first, with visibility,
  processing state, views, Watch and Edit in YouTube Studio links, and Load more.
- **Analytics tab**: 7, 28, 90 or 365 days. Views, watch time, average view,
  subscribers, likes and comments; a daily bar chart (views, watch time or
  subscribers) with hover details and a table view; top videos. It notes that
  YouTube's figures arrive two to three days late.
- **Publish page per project** (`/channel/[id]`, also the "Publish" step on the
  project page):
  - The file: project videos, exports first, with a warning over 15 minutes.
  - Title, description and tags come read-only from YouTube SEO (chapters and
    credits included), with a link to edit them there.
  - Settings saved with the project: visibility (private, unlisted, public or
    scheduled with a date and time), category (fetched for the channel's
    region), licence, languages, the **required** made-for-kids answer, the
    altered or synthetic content disclosure (with a hint when the edit uses
    AI-generated images, clips or voices), embedding, public like count and
    subscriber notifications.
  - After the upload: the custom thumbnail, captions built from the edit's
    captions track (SRT), and adding to a playlist. Each step shows its
    result, and a failed step can be retried.
  - Upload: a confirmation dialog, then a resumable upload in 4 MB chunks
    through the studio's server, with progress, speed and automatic retries
    with backoff. **Pause, and Resume even after a reload**: YouTube's upload
    session is saved with the project, and the studio asks YouTube how much
    it has before sending more. Discard drops a paused upload. The browser
    warns before you leave a page mid-upload.
  - After the upload: the live video state (polled while YouTube processes
    it), Watch and Edit in YouTube Studio links, and "Update details on
    YouTube". That button is highlighted when the title, description, tags
    or settings have changed since the last sync. Also replace thumbnail,
    upload captions, add to playlist, per-video analytics, and "Forget this
    upload". A warning appears when a different channel is connected.
  - Public uploads set the project to Published, and scheduled ones set its
    target date in the Content Calendar.
- **Elsewhere**: project cards and the workspace show the publish state; the
  assistant's context includes it; duplicated or imported projects keep the
  publish settings but not the link to the video; Settings → Integrations
  lists YouTube with its quota and setup steps.
- **Studio-only features** are listed clearly: monetisation, end screens and
  cards, comment moderation, Shorts remixing, and the rest of YouTube Studio.

### Decisions

- **Auth.js was not used.** The studio has no user accounts or database. It
  needs only a Google token for YouTube calls, so a small OAuth flow with
  PKCE and an encrypted cookie is simpler and keeps the token out of the
  browser.
- **Chunks are sent through the server**, not directly from the browser to
  Google. Sending them directly would mean giving the browser the access
  token. Each chunk is 4 MiB, under Vercel's 4.5 MB request body limit and a
  multiple of the 256 KiB YouTube requires. Upload session URLs are sealed
  before they reach the browser and checked on the way back.
- **Quota is shown where it's spent.** Uploads use a separate allowance of 100
  a day; everything else draws on 10,000 units a day (updates 50,
  thumbnails 50, captions 400, playlist adds 50, lists 1).
- **Thumbnails are capped at 4 MB** (YouTube allows 50 MB) because they also
  go through the server.

### Verification

- tsc, ESLint and `next build` are clean.
- Tested end to end against a **local mock of Google's OAuth, Data, upload and
  Analytics endpoints** (`GOOGLE_MOCK_BASE_URL`, honoured only for loopback
  hosts):
  - **OAuth.** Consent, the code exchange with PKCE checked, a cancelled
    consent ("You cancelled the Google sign-in…"), an expired or forged state,
    an unknown token (asks you to reconnect), and access-token refresh. Analytics
    not allowed turns off that tab, and its API returns a plain explanation.
  - **Request checks.** Cross-site reads and cross-origin writes are refused
    (403). Calls without a connection return `not_connected`.
  - **Uploads.**
    - A 1.3 MB upload scheduled for the next day: the request carried
      `privacyStatus: private` and `publishAt`; the thumbnail, two caption
      cues and the playlist add arrived at the mock.
    - A 9 MB public upload with a forced 503 on the second chunk: it retried
      on its own. It was paused during the retry and resumed after a reload,
      and the mock received bytes 0–4 MiB, then 4–8 MiB, then the rest with no
      gaps.
    - "Update details" sent the full status, including `embeddable` and
      `publicStatsViewable`.
    - Unlisted re-upload at 375 px.
  - **Pages.** Uploads list, Analytics (totals, daily, top videos, and per
    video with `video==ID`), Disconnect (revoke), and the setup card on a
    server without Google settings.
  - **Layout.** /channel and the publish page at 375 px and 1440 px with no
    horizontal overflow.
- **Regression.** All 16 modules return 200. Text AI streaming (mock Ollama),
  image generation (mock Workers AI) and the ElevenLabs voice list still work.

### Issues found and fixed during testing

- The thumbnail, captions and playlist steps didn't run after an upload. The
  page switched to the "On YouTube" panel before those steps were queued. They
  are now queued first.
- A processing video showed only "Processing" and hid its visibility. Both
  badges now show.
- On phones, the channel header buttons overflowed and the tabs wrapped. Both
  fixed.
- The AI-disclosure hint fired for any studio-made file, including the free
  on-device music. It now names only AI images, AI clips and AI voices or
  sounds that are actually in the edit.
- "1 public videos" is now "1 public video".

### Known limitations

- **Tested against a mock, not live Google**, because no Google Cloud
  credentials were available. Requests follow Google's published API
  reference. Run one private test upload after setting it up.
- **The tab must stay open while uploading.** Uploads pass through the
  studio's server in 4 MB requests, so they count toward Vercel bandwidth and
  function invocations. A paused or interrupted upload can be resumed later
  in the same browser. Google keeps an upload session for about a week.
- **Consent screen in Testing mode**: only test users you add can connect,
  and Google may expire their refresh tokens after 7 days (reconnect when asked).
  Public use by others needs Google's app verification for these scopes.
- **Custom thumbnails** need a phone-verified channel; the studio sends up to
  4 MB.
- **The connection is stored per browser** (a cookie), not per account.
  Changing `AUTH_SECRET` disconnects everyone.
- **Analytics lag** two to three days, and small channels may see zeros.
- **Comments, monetisation, end screens, cards and deletion** stay in YouTube
  Studio, and the page links there.

### Next: Phase 9

Hardening: unit and end-to-end tests, performance, a security review, and
deployment documentation.
