# Kiln Studio — Implementation Plan

Each phase ends with: test the features, fix errors, check desktop/tablet/mobile
layouts, verify integration status, confirm earlier phases still work, and
update `PROGRESS.md`.

## Phase 1 — Foundation (this phase)

- Next.js + TypeScript + Tailwind project, Vercel-ready, documented.
- Visual identity: warm graphite surfaces, ember accent, Instrument Sans + JetBrains Mono.
- App shell: sidebar with all 16 modules, mobile drawer, command palette (Ctrl/⌘K), keyboard accessible.
- Project management: create, rename, edit details, duplicate, delete, status pipeline,
  per-project workspace, notes with autosave, revision snapshots + restore,
  export/import project JSON.
- Local media import: drag-and-drop or picker; video/audio/image; metadata probing,
  poster frames, audio waveforms; per-file progress and errors.
- Asset Library: grid, filters (type, project), search, sort, inspector with preview,
  rename, tags, assign to project, download, delete; storage usage.
- Overview dashboard with real counts only.
- Content Calendar driven by project target dates.
- Settings: integrations dashboard (live server-side status, setup steps, free/paid),
  storage management, backups.
- Every later module has a page stating its phase, what it will do, and its required integrations.

## Phase 2 — Script Studio, AI Assistant, Storyboard

- `TextProvider` adapters: Anthropic, OpenAI-compatible (covers Groq/OpenRouter/Together), Ollama (local, free).
- Streaming route handler `/api/ai/text` (short-lived, streams tokens).
- Script editor with formats/duration/niche/tone/audience; actions (ideas, rewrite, expand,
  shorten, hooks, outros, titles, descriptions, hashtags, keywords).
- Storyboard: script → scenes (structured JSON output), per-scene edit/regenerate, character sheet.
- Assistant panel with project context and permission-gated actions.

## Phase 3 — Voice Studio

- **Done (2026-12-20).** `VoiceProvider` adapter: ElevenLabs. OpenAI TTS was dropped because OpenAI retires its Speech API on 6 Jan 2027. Browser SpeechSynthesis for free previews (not exportable — labelled).
- Whole-script and per-scene narration, per-sentence regeneration, voice profiles, waveform preview, downloads.

## Phase 4 — Image Studio

- **Done (2026-12-20).** Adapters: Cloudflare Workers AI (free tier), OpenAI GPT Image, fal, Replicate. Stability was dropped (FLUX on fal/Replicate covers it); local ComfyUI is deferred because it needs a per-install workflow.
- Job records + polling/webhooks; style presets, aspect ratios, negative prompts, variations, history,
  img2img, character-consistency references.

## Phase 5 — Animation Studio

- **Done (2026-12-20).** fal.ai (Wan 3.0, MiniMax H3 Max, Veo 3.1 Fast, Kling 3 Pro) and Replicate (Wan 2.7) image-to-video; OpenAI Sora was shut down on 24 Sep 2026, so it is not offered. Free pan & zoom rendered in the browser with WebCodecs. Parallax is not built yet.
- `VideoProvider` adapters (image-to-video, text-to-video).
- Free in-browser motion: Ken Burns pan/zoom/parallax rendered locally.
- Recommendation engine per scene; cost/time estimate and provider availability before submit.

## Phase 6 — Video Editor

- Timeline engine (pure TS model + commands for undo/redo), multi-track video/audio/text/image.
- Canvas/WebGL compositor for preview; Web Audio mixer with fades.
- Subtitles from Whisper (transformers.js in-browser, free) or a provider; word-level captions.
- Export: WebCodecs encoder + mp4-muxer (720p/1080p/4K where supported, 24/30/60 fps,
  16:9/9:16/1:1); FFmpeg.wasm fallback. Autosave and restore.

- **Done (2026-12-21).** Multi-track timeline with undo/redo, Canvas 2D compositor shared by preview and export, Web Audio mix with fades, and WebCodecs export via mediabunny (MP4, WebM fallback; no FFmpeg.wasm). Captions come from the narration text and take timing; Whisper transcription of imported audio is deferred.

## Phase 7 — Thumbnail Studio, Music & SFX, SEO

- Layered canvas editor (text, shapes, images, effects), 1280×720 export, templates,
  background removal (in-browser model, free).
- Audio library: user imports + licensed/CC0 sources with licence metadata stored per asset.
- SEO tools on top of `TextProvider`.

- **Done (2026-12-21).** Thumbnail Studio with layers, templates, frame grabs, on-device background removal (MODNet, Apache-2.0) and exports up to 3840×2160. Music & Sound with free on-device music beds and effects, optional ElevenLabs sound effects and music, per-asset licences and add-to-edit. YouTube SEO with checked titles, chapters from the edit, credits from licences, a tag budget and the assembled description. Freesound was dropped: its API terms allow only non-commercial use, and downloading originals needs OAuth. No bundled music library, because its licence for every user's monetised channel can't be guaranteed.

## Phase 8 — YouTube

- Google OAuth, YouTube Data API v3: channel info, resumable uploads, metadata,
  thumbnails, privacy, `publishAt` scheduling, basic analytics (YouTube Analytics API).
- Clear labels for things only possible in YouTube Studio.

- **Done (2026-12-21).** Channel Manager with connect and disconnect, uploads list and analytics; a publish page per project with settings saved on the project, a required made-for-kids answer, the synthetic-media disclosure, scheduling, and a resumable upload that can pause and resume after a reload, followed by thumbnail, captions and playlist; details can be updated later. Auth.js was dropped: without user accounts or a database, a small OAuth flow with PKCE and an encrypted HttpOnly cookie is simpler and keeps tokens out of the browser. Chunks go through the server for the same reason. Scopes: `youtube.force-ssl`, `youtube.readonly` and `yt-analytics.readonly`. Tested against a local mock of Google, since no credentials were available.

## Phase 9 — Hardening

- Unit tests (Vitest) for timeline/model logic, Playwright end-to-end flows,
  performance budgets, security review, Postgres + R2 sync, deployment docs.
