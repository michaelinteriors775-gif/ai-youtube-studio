# Deployment & Operations

## Environment Variables

Required for the application to run:

- **`GOOGLE_CLIENT_ID`** — OAuth client ID for YouTube integration. Get it from [Google Cloud Console](https://console.cloud.google.com/).
- **`GOOGLE_CLIENT_SECRET`** — OAuth client secret (keep private; never commit).

Optional integrations (features will show "not configured" if not set):

- **`ANTHROPIC_API_KEY`** — Claude API key for text generation features.
- **`OPENAI_COMPAT_BASE_URL`**, **`OPENAI_COMPAT_API_KEY`**, **`OPENAI_COMPAT_MODEL`** — For OpenAI-compatible providers.
- **`OLLAMA_BASE_URL`** — For local Ollama instances.
- **`ELEVENLABS_API_KEY`** — For voice synthesis.
- **`CLOUDFLARE_ACCOUNT_ID`**, **`CLOUDFLARE_API_TOKEN`** — For Cloudflare Workers (if using Functions).
- **`REPLICATE_API_TOKEN`** — For image/video generation via Replicate.
- **`FAL_KEY`** — For FAL.ai services.
- **`STUDIO_BASIC_AUTH`** — Basic auth username:password for public deployments (e.g., `user:pass`). If set, all routes require this credential.

## Vercel Deployment

### Quick Start

1. Push this repository to GitHub.
2. Go to [vercel.com](https://vercel.com) and import the repository.
3. Set environment variables in the project settings.
4. Deploy.

### Configuration

- **Node Version**: This project uses Node.js 26. Vercel defaults to a recent LTS; specify 26 in `vercelignore` or the project dashboard if needed.
- **Build Command**: `npm run build` (default).
- **Start Command**: `npm run start` (default).

Vercel automatically handles:
- HTTPS with auto-renewal
- Serverless functions for API routes
- Static asset caching
- Automatic deployments on push

### Production Setup

For production deployments:

1. **Secrets Management**: Use Vercel's environment variable UI to set all secrets. Never commit `.env` files.
2. **Google OAuth**: Configure the authorized redirect URI in [Google Cloud Console](https://console.cloud.google.com/) to match your deployed domain (e.g., `https://your-studio.vercel.app/api/youtube/callback`).
3. **Rate Limiting**: The app uses in-memory rate limiting (100 requests/minute per IP). For distributed deployments, consider adding a cache layer like Redis.

## Security Headers

The app sets the following security headers on all responses:

- **Content-Security-Policy**: Restricts frames, disables inline scripts, limits object/form origins.
- **X-Frame-Options**: `DENY` — the app will not be embedded.
- **X-Content-Type-Options**: `nosniff` — prevents MIME-sniffing attacks.
- **Referrer-Policy**: `strict-origin-when-cross-origin` — only send referrer when navigating same-domain.
- **Permissions-Policy**: Disables microphone, camera, geolocation, payment, USB, browsing-topics.
- **Strict-Transport-Security**: `max-age=63072000` (2 years) — enforce HTTPS.

No `X-Powered-By` header is sent to avoid leaking server info.

## Running Locally

### Prerequisites

- Node.js 26+
- npm 10+

### Setup

```bash
npm install
npm run dev
# Open http://localhost:3000
```

### Environment (.env.local)

Create a `.env.local` file (ignored by git):

```
GOOGLE_CLIENT_ID=your-client-id
GOOGLE_CLIENT_SECRET=your-secret
ANTHROPIC_API_KEY=your-key  # optional
```

## Testing

### Unit Tests

```bash
npm test
```

Runs 56 unit tests covering model validation, SEO, YouTube integration, server guards, etc.

### End-to-End Tests

```bash
npm run test:e2e
```

Runs 48 E2E tests in Chromium, covering all dashboard pages, file import, YouTube flow, and security.

### Type Checking

```bash
npm run typecheck
```

### Linting

```bash
npm run lint
```

## CI/CD

A GitHub Actions workflow runs on every push to `main` and all pull requests:

1. Installs dependencies (`npm ci`).
2. Type checks (`npm run typecheck`).
3. Lints code (`npm run lint`).
4. Runs unit tests (`npm test`).
5. Builds the project (`npm run build`).
6. Installs browsers and runs E2E tests (`npm run test:e2e`).
7. Uploads test report artifacts.

All checks must pass before merging.

## Limitations

- **In-Memory Rate Limiting**: Rate limits are stored in memory. Each process tracks independently; in multi-instance deployments, you may need a shared cache.
- **IndexedDB Storage**: User data lives in browser storage only — no server-side persistence. Clearing IndexedDB loses all projects and assets.
- **No Sync**: This version does not sync projects to cloud storage (Postgres + R2). Data is local to each browser/tab.
- **Mock Testing**: E2E tests use a mock Google API server locally; live YouTube API integration requires valid credentials.

## Troubleshooting

### "GOOGLE_CLIENT_ID is not set"

The YouTube channel page shows this when the env var is missing. Set it in your environment and restart.

### Rate Limiting Errors

If you see 429 responses, you've exceeded the 100 req/min limit per IP. Wait a minute and retry.

### IndexedDB Quota Exceeded

If the browser runs out of IndexedDB quota, clear old projects/assets or enable persistent storage in the app.

### Playwright Test Failures

If E2E tests time out or fail:

1. Ensure a build exists (`npm run build`).
2. Run with `PW_CHANNEL=chrome` for system Chrome (faster than Chromium).
3. Check logs for errors: `npm run test:e2e -- --debug`.

## Support & Resources

- **API Reference**: [Claude API Docs](https://anthropic.com/docs/api/)
- **YouTube Integration**: [Google API Docs](https://developers.google.com/youtube/v3)
- **Next.js**: [Next.js Docs](https://nextjs.org/docs)
- **TypeScript**: [TypeScript Handbook](https://www.typescriptlang.org/docs)
