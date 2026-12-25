# Kiln Studio

An all-in-one production studio for YouTube: plan, script, storyboard,
generate, edit, design thumbnails and publish — in one web app.

**Status: Phase 8 of 9 complete (foundation; script, storyboard and assistant; voice; images; animation; video editor; thumbnails, music & sound, SEO; YouTube publishing).** See [docs/PROGRESS.md](docs/PROGRESS.md).

## What works today

- **Projects** — create, rename, edit details, duplicate, delete, status
  pipeline, per-project workspace, autosaving notes, export settings,
  revision snapshots with restore, export/import as JSON.
- **Asset Library** — drag-and-drop or pick video/audio/image files. Duration,
  dimensions, poster frames and audio waveforms are computed in the browser.
  Search, filter, sort, tag, assign to projects, bulk move/delete, preview,
  download. Everything is stored locally in IndexedDB.
- **Content Calendar** — month view by target date, drag to reschedule,
  click a day to plan a new video.
- **Integrations dashboard** — live server-side check of which AI/YouTube
  providers are configured (key presence only, never values), with setup steps
  and free/paid labels.
- **Overview** — real counts only, production board, upcoming dates.
- **Script Studio** — streamed AI script drafts from a brief, selection-aware
  rewrite/expand/shorten/tone tools, ideas, research brief, hooks, outros,
  titles, description, hashtags; live word count and runtime. Needs one text
  AI provider (Ollama is free and local).
- **Storyboard** — script to scenes with image/animation prompts, camera,
  music, SFX and characters; per-scene regeneration; CSV/Markdown/JSON export.
- **AI Assistant** — project-aware chat whose proposed changes run only when
  you press Apply.
- **Voice Studio** — browse your ElevenLabs voices, save voice profiles,
  narrate a script or storyboard sentence by sentence, redo single lines,
  join the full narration or one scene with pauses, and download it or save it
  to the Asset Library. Needs `ELEVENLABS_API_KEY` (free tier available);
  browser-voice previews are free but can't be exported.
- **Image Studio** — generate images from a prompt or a storyboard scene with
  style presets, shapes, seeds and an avoid-list; use reference or start images;
  give characters reference images for consistency; fill in every scene that has
  no image in one batch. Results go to the Asset Library. Providers: Cloudflare
  Workers AI (free daily allowance), OpenAI, fal.ai, Replicate (paid) — any one
  is enough.
- **Animation Studio** — turn scene images into clips. Free pan & zoom moves render
  in your browser to MP4 at no cost; AI image-to-video uses fal.ai (Wan 3.0, MiniMax
  H3, Veo 3.1 Fast, Kling 3) or Replicate (Wan 2.7), paid per second, with the
  estimated cost shown before each clip. Each scene gets a suggestion with its
  reason; one batch animates every scene that has an image.
- **Video Editor** — build a first cut from the storyboard in one click (clips or
  images, narration and captions), then edit on a multi-track timeline: trim, split,
  move, transitions, looks, pan & zoom, text, volume and fades, with undo. Exports
  MP4 at 720p, 1080p or 4K and 24, 30 or 60 fps, in 16:9, 9:16 or 1:1, rendered free
  in your browser and saved to the Asset Library.
- **Thumbnail Studio** — layered thumbnails with text, shapes and images (library, Image
  Studio or a video frame), templates from your title and scenes, background removal on
  your device, previews at YouTube sizes, and exports at 1280×720 (under 2 MB), 1920×1080
  or 3840×2160 that become the project thumbnail. Free.
- **Music & Sound** — free music beds and sound effects made in your browser, ideas from
  the storyboard's music and sound notes, licence tracking for every file, and one-click
  placement in the edit. Optional ElevenLabs sound effects and music (music needs a paid
  ElevenLabs plan).
- **YouTube SEO** — title options checked against YouTube's limits, chapters from the
  edit's real scene times, credits built from asset licences, tag budget and hashtag
  checks, AI suggestions, and the full description ready to copy.
- **Channel Manager** — connect your channel through Google's own sign-in (official
  YouTube APIs, free within Google's daily quota), see uploads and analytics, and publish
  a project: upload its export with the SEO title, description and tags, schedule it,
  answer made-for-kids, disclose AI content, then set the thumbnail, captions and
  playlist. Uploads can pause and resume, even after a reload.
- Every other module has a page stating its phase and required integrations.

## Run locally

Requires Node.js 20.9+.

```bash
npm install
cp .env.example .env.local   # optional: add provider keys
npm run dev
```

Open http://localhost:3000.

## Deploy to Vercel

1. Push this folder to a GitHub repository.
2. Import it in Vercel (framework preset: Next.js — no extra config).
3. Add any provider keys under Project Settings → Environment Variables.
   For YouTube, add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `AUTH_SECRET`, and add
   `https://<your-domain>/api/youtube/callback` as a redirect URI in Google Cloud.

No database is needed: user data stays in each user's browser. AI features
need one text provider (see `.env.example`). For a public deployment set
`STUDIO_BASIC_AUTH=user:password` so strangers cannot spend your AI credits.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build (also type-checks) |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript only |

## Docs

- [Architecture](docs/ARCHITECTURE.md) — where work runs, data model, provider adapters, security
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md) — all nine phases
- [Progress report](docs/PROGRESS.md)
