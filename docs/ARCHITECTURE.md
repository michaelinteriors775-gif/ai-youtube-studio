# Kiln Studio — Architecture

Kiln Studio is a single web application that takes a YouTube video from idea to
exported file: script → storyboard → images → animation → voice → edit →
thumbnail → publish. This document describes how it is built and, as important,
**where each kind of work runs** so the platform stays cheap to operate.

## 1. Guiding principles

1. **Browser first.** Anything the user's machine can do (media probing,
   waveform analysis, thumbnails, timeline playback, rendering via WebCodecs,
   FFmpeg.wasm fallback) runs in the browser. Server cost scales with *AI
   calls*, not with editing.
2. **Providers are adapters.** No AI vendor is hard-wired. Each capability
   (text, image, video, voice, music, background removal, transcription) has a
   TypeScript interface; vendors implement it. Unconfigured providers are shown
   as "needs setup", never faked.
3. **Secrets stay server-side.** API keys live in environment variables and are
   only read inside route handlers / server code. The client receives booleans
   ("configured: true"), never key material.
4. **Long work is a job, not a request.** Generations that take longer than a
   few seconds are submitted to the provider's async API, tracked as a job
   record, and completed by webhook or polling. Vercel Functions only start and
   check jobs; they never sit waiting on a 3-minute video render.
5. **Honest UI.** A feature is either implemented, or it is visibly marked with
   the phase that will deliver it and the integration it needs.

## 2. Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Framework | Next.js 16 (App Router, Cache Components), React 19, TypeScript | Vercel-native, server + client in one repo |
| Styling | Tailwind CSS v4, design tokens in `globals.css` | Fast, consistent, no runtime cost |
| Motion | `motion` (Framer Motion) | Purposeful transitions only |
| Icons | `lucide-react` | Consistent, tree-shaken |
| Client state | `zustand` | Small stores per domain (projects, assets, UI) |
| Local persistence | IndexedDB via `idb` | Stores projects and **media blobs** locally — free, offline, no upload |
| Media (Phase 6) | WebCodecs + `mp4-muxer`, Web Audio API, Canvas/WebGL; FFmpeg.wasm fallback | Browser rendering = zero server cost |
| Database (later) | PostgreSQL (Neon or Supabase free tier) + Drizzle ORM | Added when cloud sync / multi-device is introduced |
| YouTube auth (Phase 8) | OAuth 2.0 code flow + PKCE, tokens sealed in an HttpOnly cookie | No accounts or database needed; Auth.js can be added with cloud sync |
| Object storage (later) | Cloudflare R2 (no egress fees) via presigned uploads | Large media never passes through a Vercel Function |
| Jobs (Phase 4+) | Provider async APIs + webhooks; optional Inngest/Trigger.dev for orchestration | Long-running AI jobs outside request lifetime |

## 3. Where work runs

```
┌──────────────────────────── Browser ────────────────────────────┐
│ UI • IndexedDB (projects, assets, blobs) • media probing        │
│ waveforms • poster frames • timeline engine • WebCodecs render  │
└───────────────┬─────────────────────────────────────────────────┘
                │ JSON only (prompts, job ids, status)
┌───────────────▼──────────── Vercel (Next.js) ───────────────────┐
│ Route handlers: /api/integrations, /api/ai/* (short calls),     │
│ /api/jobs/* (submit + status), /api/webhooks/* (provider done)  │
│ Reads secrets from env. Never streams large media.              │
└───────────────┬─────────────────────────────────────────────────┘
                │ HTTPS with server-side keys
┌───────────────▼──────────── External ───────────────────────────┐
│ LLM (Anthropic / OpenAI-compatible / local Ollama)              │
│ Image (Replicate, fal, Stability, local ComfyUI)                │
│ Video (Replicate/fal-hosted models, Runway, Luma)               │
│ Voice (ElevenLabs, OpenAI TTS; browser SpeechSynthesis preview) │
│ YouTube Data API v3 (OAuth)                                     │
└─────────────────────────────────────────────────────────────────┘
```

Generated media is downloaded by the browser from the provider's (or R2's)
URL straight into IndexedDB, so it becomes a normal asset in the library.

## 4. Source layout

```
src/
  app/                    Routes (one folder per studio module) + /api handlers
  components/
    shell/                AppShell, Sidebar, Topbar, CommandPalette
    ui/                   Button, Dialog, Badge, EmptyState, Progress, Toaster…
    projects/             Project cards, dialogs, workspace panels
    assets/               Import dropzone, asset grid, asset inspector
    modules/              Status pages for modules scheduled in later phases
  config/                 navigation.ts, modules.ts (phase/integration metadata)
  lib/
    db/                   IndexedDB schema + repositories (projects, assets, revisions)
    media/                probe.ts (metadata, poster frame, waveform), formats.ts
    format.ts, id.ts      Helpers
  stores/                 zustand stores: projects, assets, toasts
  server/
    providers/            Provider registry + capability interfaces (server only)
docs/                     Architecture, implementation plan, progress report
```

Rules: pages compose components; components never touch IndexedDB directly
(they go through stores → repositories); nothing under `src/server` is
imported by client code.

## 5. Data model (local)

IndexedDB database `kiln-studio`, version 5:

| Store | Key | Contents |
| --- | --- | --- |
| `projects` | `id` | Project document: metadata, status, format, export settings, script, storyboard, narration, the editor timeline (`TimelineDoc`, Phase 6), the thumbnail design (`ThumbnailDoc`) and SEO document (`SeoDoc`, Phase 7), and the YouTube publish settings and link (`YouTubeLink`, Phase 8) |
| `assets` | `id` | Asset metadata: kind, mime, size, duration, dimensions, tags, `projectId`, poster/waveform data, and an optional licence (Phase 7). Index on `projectId`, `createdAt` |
| `blobs` | asset `id` | The original file `Blob` (kept separate so listing assets is fast) |
| `revisions` | `id` | Snapshots of a project document for restore. Index on `projectId` |
| `threads` | `id` (project id or `studio`) | AI Assistant conversation: messages and applied/dismissed action outcomes |
| `voiceProfiles` | `id` | Saved voice: provider, voice id and labels, model, settings |
| `takes` | `id` | Generated audio for one narration sentence (`Blob`). Index on `projectId`; freed with the project |
| `imageJobs` | `id` | One image generation run: provider, model, prompt, style, settings, input asset ids, status, the provider job refs needed to resume, and the asset ids of its results. Index on `projectId`; removed with the project |
| `videoJobs` | `id` | One clip: `local` (pan & zoom) or an AI provider, model or camera move, prompt, start image asset id, length, resolution, shape, sound, seed, estimate, status, the provider job ref for resuming, and the resulting asset id. Index on `projectId`; removed with the project |

Project documents carry a `schemaVersion` so later phases can migrate them.
When Postgres arrives, the same repository interfaces get a remote
implementation; the UI does not change.

## 6. Provider adapters

`src/server/providers/registry.ts` declares every provider: capability,
env vars it needs, free/paid tier, and the features it unlocks.
`GET /api/integrations` returns status (configured or not) per provider by
checking `process.env` at request time — values are never returned.

Text generation (Phase 2) is described in section 8, voice (Phase 3) in section 9. Planned capability interfaces:

```ts
interface TextProvider   { generate(req: TextRequest): AsyncIterable<string> }
interface ImageProvider  { submit(req: ImageRequest): Promise<JobRef>; status(id): Promise<JobStatus> }
interface VideoProvider  { submit(req: VideoRequest): Promise<JobRef>; status(id): Promise<JobStatus> }
interface VoiceProvider  { listVoices(): Promise<Voice[]>; synthesize(req: TtsRequest): Promise<AudioResult> }
```

## 7. Security

- Keys only in env vars (`.env.local` locally, Vercel project settings in prod).
- No `NEXT_PUBLIC_` prefix on any secret.
- YouTube uses OAuth 2.0 (PKCE + state) with the scopes `youtube.force-ssl`,
  `youtube.readonly` and `yt-analytics.readonly`; Google passwords are never
  seen or stored. Tokens stay server-side in an AES-256-GCM sealed HttpOnly
  cookie (see §14).
- Webhooks are verified by signature before a job is marked complete.
- Imported media never leaves the browser in Phase 1.
- AI routes accept only same-origin requests, are rate limited per IP and
  size-limited; set `STUDIO_BASIC_AUTH` to put the whole site behind a password.

## 8. Text AI (Phase 2)

```
browser                               server
runTask(task, input) ──POST /api/ai/text──▶ guard (origin, rate limit, size)
  (src/lib/ai/client.ts)                  buildPrompt(task, input)   ← allowlisted tasks only
                                          resolveTextProvider(preferred)
                        ◀── NDJSON ───── provider.stream(spec, signal)
  start · text · done · error             anthropic | openai-compatible | ollama
```

- `src/lib/ai/protocol.ts` — shared task ids, input types, stream events.
- `src/server/ai/prompts.ts` — system prompts, JSON schemas, token budgets per
  task. Inputs are coerced and truncated. Project data in assistant prompts is
  wrapped as data, not instructions.
- `src/server/ai/{anthropic,openai-compatible,ollama}.ts` — adapters; all
  respect the request's abort signal, so Stop cancels upstream generation.
- `src/lib/ai/useAiTask.ts` — React hook: status, streamed text, stop, retry.
- Model output never changes data directly. Script and storyboard results go
  through review panels; assistant actions are parsed by a strict validator
  (`src/lib/assistant/actions.ts`) and run only on **Apply**. Destructive
  replacements snapshot first.

## 9. Voice (Phase 3)

```
browser                                     server
fetchVoices / speak ──POST /api/voice/*──▶ guardVoice (origin, "voice" rate-limit bucket, size)
  (src/lib/voice/client.ts)                validate voice id, model allowlist, ≤ 5,000 chars
                         ◀── MP3 bytes ── elevenlabs.synthesize  (xi-api-key stays server-side)
  X-Character-Cost header                  errors → { code, message }
```

- `src/lib/voice/protocol.ts` defines the models (character limits, whether
  each accepts neighbouring-sentence context), the voice settings and the error codes.
- `src/lib/voice/narration.ts` is pure logic:
  - Splits text into sentences (`Intl.Segmenter`).
  - Builds segments from the script or the storyboard.
  - Reconciles segments, so takes whose text is unchanged survive a rebuild.
  - Tracks each take's state: missing, ready, text changed or voice changed.
  - Sets pause lengths.
- `src/lib/voice/audio.ts` handles audio in the browser:
  - Decodes each take and resamples it to 44.1 kHz with `OfflineAudioContext`.
  - Joins the takes with pauses and short fades.
  - Encodes a 16-bit mono WAV and computes waveform peaks.
- The project document stores `narration` (segments plus take metadata).
  Audio blobs live in the `takes` store. A take records the text and the
  voice it was made with, which is how "out of date" is detected without
  re-requesting anything.
- Browser `speechSynthesis` powers the free previews only. It can't be
  captured to a file, so the UI never offers to export it.

## 10. Images (Phase 4)

```
browser (stores/imageJobs)                       server
run() ── POST /api/images/generate ──▶ guardImages(origin, "images" bucket, ≤ 4.2 MB)
                                         validate model, prompt, aspect, count, seed, inputs (data URLs)
                                         adapter.generate ─▶ provider
       ◀── {status:"done", images:[{data}|{url}]} or {status:"pending", job}
follow() ── POST /api/images/status ──▶ "images-poll" bucket, adapter.validJob, adapter.poll
cancel() ── POST /api/images/cancel ──▶ adapter.cancel (best effort)
outputBlob(url) ── POST /api/images/fetch ──▶ allowlisted output hosts only; ≤ 3 re-checked
                                              redirects; JPEG/PNG/WebP ≤ 25 MB; auth header
                                              only for the provider's own host
       ──▶ useAssets.addGenerated(blob) ──▶ Asset Library (tags: ai-image, style)
```

- **Adapters** (`src/server/images/*`) share one interface: `configured`,
  `generate`, plus `poll`, `cancel`, `validJob`, `outputHost` and
  `outputHeaders` for async providers. Errors map to one set of codes
  (`not_configured`, `auth`, `credits`, `content_policy`, `rate_limited`,
  `expired`, …), each with a plain message. The model catalogue in
  `src/lib/images/protocol.ts` is shared by client and server. For each
  model it records the aspects, seed support, maximum per request, input
  images, strength, quality, maximum prompt length and cost line.

  | Provider | Call | Results |
  | --- | --- | --- |
  | Cloudflare Workers AI | `POST /accounts/{id}/ai/run/@cf/black-forest-labs/flux-1-schnell` with `prompt` and `steps` only | base64 JPEG, sync |
  | OpenAI | `/v1/images/generations`, or `/v1/images/edits` with `images[].image_url` data URLs; custom `WxH` sizes in multiples of 16; WebP | base64, sync |
  | fal | queue `POST queue.fal.run/{model}`; status, result and cancel on `{owner/app}/requests/{id}`; `X-Fal-Store-IO: 0` | URLs on `*.fal.media` (kept 1 day) |
  | Replicate | `POST /v1/models/{owner}/{name}/predictions` with `Prefer: wait=25`; poll and cancel by prediction id | URLs on `replicate.delivery` (kept 1 hour; fetched with the token) |

  Each adapter takes an optional base-URL override, used for tests against
  a local mock: `CLOUDFLARE_API_BASE_URL`, `OPENAI_BASE_URL`, `FAL_QUEUE_URL`
  and `REPLICATE_API_BASE_URL`.
- **Jobs** (`src/stores/imageJobs.ts`).
  - A request for more images than the model allows per call is split into
    chunks, two at a time; a fixed seed becomes seed, seed+1, …
  - Fatal errors (auth, credits, content policy) stop the remaining chunks.
    Network and rate-limit errors are retried while polling, with back-off
    from 1.5 s to 4 s, for up to 10 minutes.
  - Each change is written to IndexedDB, so a reload resumes jobs that have
    remote refs.
  - Input images are downscaled in the browser to JPEG data URLs before
    sending.
- **Prompts.** The prompt is composed as: the user's prompt, then "Style: …"
  (the preset), then "Avoid: …" (the preset's and the user's avoid-list). A
  scene prompt comes from `composeImagePrompt` with the scene's characters,
  and their `referenceAssetId` images are attached when the model accepts
  inputs.
- **Data links.** `Scene.imageAssetId` and `Character.referenceAssetId` point
  at assets. Deleting an asset clears them, and the project thumbnail
  (`stores/assets.ts`). A duplicated project shares the same assets.

## 11. Video (Phase 5)

```
browser (stores/videoJobs)                         server
 ├─ local: lib/video/motion.ts                     (nothing)
 │    OffscreenCanvas → WebCodecs → mediabunny → MP4/WebM Blob → asset
 └─ AI: lib/video/client.ts ── POST /api/video/generate ─▶ server/video/{fal,replicate}
                              POST /api/video/status   ─▶ adapter.poll
                              POST /api/video/cancel   ─▶ adapter.cancel
        fal CDN (direct) or   POST /api/video/fetch    ─▶ server/media-proxy.ts
```

- **Models** (`src/lib/video/protocol.ts`) list each model's allowed lengths,
  resolutions, shapes, sound, seed and avoid-list support, and its published
  price per second. The form shows only these, and the generate route
  rejects anything else.
- **Adapters** (`src/server/video/`) map the request to each model's own
  fields and return `{status:"pending", job}` or `{status:"done", url}`.
  fal job refs are `owner/app::requestId`, and only known apps are accepted.
  Base-URL overrides for tests are the same as for images.
- **Jobs** (`src/stores/videoJobs.ts`).
  - Local renders run one at a time; progress is kept in memory.
  - AI jobs poll at 4, 5, 7 then 10 s, for up to 20 minutes.
  - Every change is written to IndexedDB; on load, running AI jobs with a
    provider ref are followed again, and others are marked interrupted.
  - A finished clip becomes an asset (tags `pan-zoom` or `ai-video`). If its
    scene had no clip, it becomes `Scene.videoAssetId`.
- **Media proxy** (`src/server/media-proxy.ts`), shared with images:
  - only the provider's output hosts (http only for test overrides);
  - at most 3 redirects, each re-checked;
  - content-type check;
  - a streamed byte cap (300 MB for video, 25 MB for images).

## 12. Editor (Phase 6)

Everything runs in the browser; the editor makes no server calls.

```
project.timeline (TimelineDoc, in IndexedDB with the project)
        │ open / autosave (600 ms debounce, flush on leave)
        ▼
stores/editor.ts ── doc, undo/redo snapshots, selection, playhead, zoom
        │
        ├─ lib/editor/model.ts     pure operations (move, trim, split, …)
        ├─ lib/editor/assemble.ts  storyboard + narration ─▶ TimelineDoc
        ├─ lib/editor/render.ts    drawFrame(ctx, doc, t)  ◀── shared ──┐
        ├─ lib/editor/mix.ts       audio sources, gain envelopes        │
        ├─ lib/editor/player.ts    preview: <video> per clip + Web Audio ┤
        └─ lib/editor/export.ts    CanvasSink frames ─▶ drawFrame ───────┘
                                   OfflineAudioContext chunks
                                   ─▶ mediabunny Output (MP4, or WebM)
                                   ─▶ OPFS scratch file ─▶ Asset Library
```

- **Document** (`TimelineDoc`, version 1): `tracks` (visual, audio or text;
  the roles `narration` and `captions` mark tracks that "Build from
  storyboard" and "Update narration track" own) and a flat list of `clips`
  with `trackId`, `start` and `duration`. Clips refer to assets by id, or to
  Voice Studio takes; nothing is copied. `normalizeTimeline` validates
  imported and stored documents. Duplicating a project remaps take ids.
- **Drawing order**: visual tracks higher in the list are drawn on top; text
  is drawn above all visuals. Transitions blend with the clip that ends where
  this one starts on the same track.
- **Audio**: audio clips and the sound of video clips, with clip and track
  gain, fades and 5 ms edges against clicks; muted tracks are skipped.
- **Missing media** draws a labelled placeholder in the preview. It is left
  out of the export, with a warning beforehand.
- **Export**: frames are pulled per clip from mediabunny `CanvasSink`s at
  exact timestamps. Audio is mixed in 5 s chunks kept ahead of the video. The
  encoder writes to an OPFS file while rendering; the finished file is read
  back, saved as an asset tagged `export`, and the scratch file is deleted.
  Cancelling aborts and saves nothing.

## 13. Thumbnails, sound and SEO (Phase 7)

**Thumbnail Studio** (`lib/thumbnail/*`, `stores/thumbnail.ts`, `components/thumbnails/*`)

- **Document** (`ThumbnailDoc`, version 1): a background (solid or gradient)
  and an ordered list of layers (`image`, `text`, `shape`).
  - Positions are in a fixed 1280 × 720 unit space, so one design renders
    sharply at 1280, 1920 or 3840 wide.
  - Image layers refer to library assets by id. `normalizeThumbnail` validates
    the document on import.
- **Rendering**: `drawThumbnail` (Canvas 2D) is shared by the stage, the
  small-size previews, the template previews and the export.
  - Text is laid out with wrapping and `*accent*` runs.
  - Image layers are drawn through an offscreen canvas, so shadows follow
    transparency (cut-outs).
  - Fonts come from `next/font` CSS variables and are loaded before drawing.
- **Store**: zustand, with undo/redo as a stack of documents (100 steps).
  - A gesture (drag, slider, typing) previews changes and commits once at the
    end.
  - Saves to the project 600 ms after the last change, on `pagehide`, and when
    leaving the page.
- **Background removal** (`lib/thumbnail/cutout.ts`):
  - It uses transformers.js `background-removal` with `Xenova/modnet`, fp32,
    on the WASM backend with one thread.
  - The ONNX runtime `.mjs`/`.wasm` are copied into `public/ort/` by
    `scripts/copy-ort.mjs` (on `predev`/`prebuild`; the copy is git-ignored).
  - The model is fetched from Hugging Face and cached by the browser.
- **Export**: rendered at the chosen size; the result becomes an asset tagged
  `thumbnail`, and `project.thumbnailAssetId` points to it.

**Music & Sound** (`lib/audio/*`, `components/audio/*`)

```
 browser                                            server
 procedural.ts  OfflineAudioContext ─▶ WAV ─┐
                                            ├─▶ Asset Library (licence set)
 client.ts  ─▶ /api/audio/sfx|music ────────┘    guardAudio: same-origin + rate limit
                                                  server/voice/elevenlabs.ts
                                                  ─▶ ElevenLabs /v1/sound-generation, /v1/music
 placement.ts  placeSound(timeline, asset, role, at) ─▶ project.timeline
```

- **Procedural audio** is deterministic per seed (mulberry32): noise, filters,
  oscillators and envelopes.
  - Music beds follow a chord progression per mood, with pad, bass, arpeggio
    and drum parts, a compressor and a short delay "room".
  - Output is peak-normalised 16-bit WAV at 44.1 kHz.
- **ElevenLabs** reuses Voice Studio's server config and error mapping. The
  ElevenLabs 422 validation detail (an array) is now passed through as the
  message.
- **Placement** picks an audio track named for the role that is free over the
  clip's span, and adds a new track otherwise. Scene start times come from
  `sceneStartsInEdit` (see SEO).

**Licences** (`AssetLicense` on `Asset`, `LICENSES` in `lib/seo/model.ts`)

- Each licence kind records whether it needs credit and whether a monetised
  video may use it. `creditLine` builds the description credit unless one is
  written by hand.
- `components/assets/LicenseFields.tsx` is shared by the Asset Library and
  Music & Sound.

**SEO** (`lib/seo/model.ts`, `components/seo/SeoStudio.tsx`)

- **Document** (`SeoDoc`): search phrase, title and options, summary, footer,
  hashtags, tags, chapter-name overrides by scene id, and the include
  switches. It is seeded from Script Studio's packaging.
- **Checks** are pure functions that return `{ level, text }` and encode
  YouTube's published limits:
  - Titles: 100 characters.
  - Descriptions: 5,000 characters, with no `<` or `>`.
  - Tags: 500 characters as YouTube counts them.
  - Hashtags: three are shown by the title; YouTube ignores all of them above
    60.
- **Chapters** (`planChapters`):
  - Start times come from the first visual clip of each scene. Visual clips
    carry `sceneId` from Phase 7; for older edits, clips are matched to scenes
    by asset, in order. Without an edit, start times are estimated from
    storyboard durations.
  - YouTube's rules are then applied: 0:00 first, at least three chapters,
    each at least 10 s. The shortest chapter is merged first.
- **Credits**: `usedAssets` (visual and audio clips) → `creditLine`.
  `buildDescription` joins the summary, chapters, footer, credits and
  hashtags.
- **AI**: suggestions reuse the existing `script.titles`,
  `script.description` and `script.tags` tasks, so every text provider works
  without new prompts.

## 14. YouTube (Phase 8)

- **Server** (`src/server/youtube/`):
  - `config.ts`: scopes, Google endpoints (or `GOOGLE_MOCK_BASE_URL` on
    loopback for testing), env checks and the redirect URI.
  - `seal.ts`: AES-256-GCM with a key derived from `AUTH_SECRET` by HKDF, one
    purpose label per use.
  - `session.ts`: the OAuth flow and token cookie.
  - `api.ts`: Data API, resumable upload and Analytics calls.
  - `errors.ts`: maps Google's error reasons to plain messages and
    retryable statuses.
  - `route.ts`: same-origin guard and rate limit for every `/api/youtube/*` route.
- **OAuth**:
  - `GET /api/youtube/connect` stores `{state, PKCE verifier, redirect,
    returnTo}` in a sealed 10-minute cookie and redirects to Google with
    `access_type=offline` and `prompt=consent`.
  - `GET /api/youtube/callback` checks the state, exchanges the code with the
    verifier, and stores `{refresh, access, expiry, scopes}` in the sealed
    `kiln_yt` cookie (HttpOnly, `SameSite=Lax`, path `/api/youtube`, 180 days).
  - Each call refreshes the access token 60 s before it expires. On
    `invalid_grant` the cookie is cleared and the client is told to reconnect.
- **Upload** (resumable):
  1. `POST /api/youtube/upload` starts a YouTube upload session with the
     metadata and returns a **sealed handle** for the session URL.
  2. The browser reads the file from IndexedDB and `PUT`s 4 MiB chunks with
     the handle and offset. The server forwards each one with `Content-Range`.
     YouTube's 308 response gives the next offset; 200 or 201 gives the video.
  3. After a failure, and before resuming, `POST /api/youtube/upload/status`
     asks YouTube which bytes it has (`bytes */total`). An expired session
     (404) is reported as such.
  4. The handle is saved on the project as `youtube.pending`, so an upload
     can resume after a reload.
- **Follow-up steps**: thumbnail (`thumbnails.set`), captions
  (`captions.insert`, multipart, SRT from `captionsSrt(timeline)`) and
  playlist (`playlistItems.insert`). They are queued in `sessionStorage`
  before the project is saved, then run by the uploaded-video panel.
- **Updates**: `videos.update` with `snippet,status`, merged with the live
  video. `embeddable` and `publicStatsViewable` are always sent, because
  YouTube resets missing ones. `publishAt` is sent only while the video is
  private and has never been published. `syncedMeta` (the JSON of the last
  metadata sent) tells the page when details have changed since.
- **Project data**: `project.youtube: YouTubeLink | null`, containing
  `settings` (`PublishSettings`), `videoId`, `channelId`, `pending`, the follow-up
  timestamps and `syncedMeta`. Duplicates and imports keep only `settings`
  (`forkYouTube`).
- **Client**: `src/lib/youtube/` holds the protocol types, validation
  (`metaProblems`), the fetch client with chunk retry and backoff, and
  captions. The UI is in `src/components/channel/`.
