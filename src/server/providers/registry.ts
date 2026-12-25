import "server-only";

/**
 * Provider registry. The single source of truth for which external services
 * Kiln Studio can use, what each one unlocks, and how it is configured.
 *
 * Status is derived from environment variables at request time. Values are
 * NEVER returned to the client — only whether they are present.
 */

export type ProviderCapability = "text" | "image" | "video" | "voice" | "music" | "transcription" | "youtube";

export type CostTier = "free" | "free-tier" | "paid" | "local";

export interface ProviderDefinition {
  id: string;
  name: string;
  capabilities: ProviderCapability[];
  cost: CostTier;
  costNote: string;
  /** All must be set for the provider to count as configured. */
  env: string[];
  /** Optional env vars (shown in setup, not required). */
  optionalEnv?: string[];
  features: string[];
  setup: string[];
  docsUrl: string;
  /** Phase in which Kiln Studio starts calling this provider. */
  phase: number;
}

export const PROVIDERS: ProviderDefinition[] = [
  {
    id: "ollama",
    name: "Ollama (local models)",
    capabilities: ["text"],
    cost: "local",
    costNote: "Free. Runs open models on your own computer.",
    env: ["OLLAMA_BASE_URL"],
    optionalEnv: ["OLLAMA_MODEL"],
    features: ["Scripts, rewrites, hooks, titles", "Storyboard scene breakdowns", "AI Assistant"],
    setup: ["Install Ollama and pull a model, e.g. `ollama pull llama3.1`.", "Set OLLAMA_BASE_URL=http://localhost:11434 in .env.local. OLLAMA_MODEL defaults to llama3.1.", "Local only: a Vercel deployment cannot reach a model on your PC."],
    docsUrl: "https://ollama.com",
    phase: 2,
  },
  {
    id: "anthropic",
    name: "Anthropic Claude",
    capabilities: ["text"],
    cost: "paid",
    costNote: "Pay per token. Strong long-form writing and structured output.",
    env: ["ANTHROPIC_API_KEY"],
    optionalEnv: ["ANTHROPIC_MODEL"],
    features: ["Scripts and research", "Storyboards with structured scenes", "AI Assistant with project context"],
    setup: ["Create an API key in the Claude Console (platform.claude.com).", "Add ANTHROPIC_API_KEY to .env.local and to your Vercel project's environment variables.", "Uses claude-opus-5-5 by default; set ANTHROPIC_MODEL to use another model (e.g. claude-sonnet-5-5 or claude-haiku-5-5 for lower cost)."],
    docsUrl: "https://platform.claude.com/docs",
    phase: 2,
  },
  {
    id: "openai-compatible",
    name: "OpenAI-compatible endpoint",
    capabilities: ["text"],
    cost: "free-tier",
    costNote: "Works with Groq, OpenRouter, Together and others — several offer free tiers.",
    env: ["OPENAI_COMPAT_BASE_URL", "OPENAI_COMPAT_API_KEY", "OPENAI_COMPAT_MODEL"],
    optionalEnv: ["OPENAI_COMPAT_MAX_TOKENS"],
    features: ["Scripts, SEO text, assistant"],
    setup: ["Pick a provider with an OpenAI-compatible API (e.g. Groq).", "Set OPENAI_COMPAT_BASE_URL (including /v1, e.g. https://api.groq.com/openai/v1), OPENAI_COMPAT_API_KEY and OPENAI_COMPAT_MODEL.", "Optional: OPENAI_COMPAT_MAX_TOKENS caps output length (default 8192) for providers with lower limits."],
    docsUrl: "https://console.groq.com/docs/openai",
    phase: 2,
  },
  {
    id: "elevenlabs",
    name: "ElevenLabs",
    capabilities: ["voice", "music"],
    cost: "free-tier",
    costNote: "Free monthly credit allowance; paid plans for more, for commercial use, and for music.",
    env: ["ELEVENLABS_API_KEY"],
    optionalEnv: ["ELEVENLABS_BASE_URL"],
    features: ["Narration in many voices and languages", "Per-sentence regeneration", "Voice library with previews", "Sound effects from a description", "Music from a description (paid plans only)"],
    setup: ["Create an API key in your ElevenLabs account (Developers → API keys). Give it Text to Speech and Voices read access.", "If you restrict the key, also allow Sound Effects and Music for Music & Sound.", "Add ELEVENLABS_API_KEY to .env.local and to your Vercel environment variables.", "Optional: ELEVENLABS_BASE_URL for a data-residency host, e.g. https://api.eu.residency.elevenlabs.io.", "The free plan has a monthly credit allowance; commercial use of the audio needs a paid plan, and music generation is for paid plans only."],
    docsUrl: "https://elevenlabs.io/docs",
    phase: 3,
  },
  {
    id: "cloudflare",
    name: "Cloudflare Workers AI",
    capabilities: ["image"],
    cost: "free-tier",
    costNote: "10,000 free neurons a day (roughly 50–200 FLUX.1 schnell images); paid Workers plans can go beyond that.",
    env: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"],
    features: ["Free text-to-image drafts (FLUX.1 schnell)", "Scene images for the storyboard"],
    setup: ["In the Cloudflare dashboard, copy your Account ID (Workers & Pages overview).", "Create an API token with the \"Workers AI\" template (Workers AI Read + Edit).", "Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in .env.local and your Vercel environment.", "The free allowance resets daily at 00:00 UTC. FLUX.1 schnell makes one fixed size and has no seed."],
    docsUrl: "https://developers.cloudflare.com/workers-ai/",
    phase: 4,
  },
  {
    id: "openai",
    name: "OpenAI",
    capabilities: ["image", "transcription"],
    cost: "paid",
    costNote: "Pay per use (GPT Image is billed per token). Its Speech API retires on 6 Jan 2027, so the studio uses ElevenLabs for voice.",
    env: ["OPENAI_API_KEY"],
    features: ["GPT Image 2.6 generation with strong prompt following", "Reference images for consistent characters", "Whisper transcription for captions (phase 6)"],
    setup: ["Create an API key on the OpenAI platform.", "Add OPENAI_API_KEY to .env.local and your Vercel environment.", "OpenAI may ask you to verify your organization before GPT Image models work."],
    docsUrl: "https://platform.openai.com/docs",
    phase: 4,
  },
  {
    id: "fal",
    name: "fal.ai",
    capabilities: ["image", "video"],
    cost: "paid",
    costNote: "Pay per image or megapixel (FLUX.1 schnell about $0.003, FLUX1.1 pro about $0.04 an image). Video is billed per second: Wan 3.0 from $0.05/s, Veo 3.1 Fast $0.10/s, Kling 3 Pro $0.112/s.",
    env: ["FAL_KEY"],
    features: ["Fast FLUX text-to-image (schnell, dev, FLUX.2, 1.1 pro)", "Kontext image editing for consistent characters", "Image-to-video: Wan 3.0, MiniMax H3 Max, Veo 3.1 Fast, Kling 3 Pro"],
    setup: ["Create a key in the fal dashboard (Keys).", "Add FAL_KEY to .env.local and your Vercel environment.", "Jobs run in fal's queue; the studio polls them and downloads the results."],
    docsUrl: "https://fal.ai/docs",
    phase: 4,
  },
  {
    id: "replicate",
    name: "Replicate",
    capabilities: ["image", "video", "music"],
    cost: "paid",
    costNote: "Pay per image for official FLUX models (schnell $0.003, dev $0.025, 1.1 pro $0.04). Video models are billed per run at the price on each model page.",
    env: ["REPLICATE_API_TOKEN"],
    features: ["FLUX text-to-image and image-to-image", "Kontext image editing", "Image-to-video: Wan 2.7", "Music models (later phase)"],
    setup: ["Create an API token at replicate.com (Account → API tokens).", "Add REPLICATE_API_TOKEN to .env.local and your Vercel environment.", "Results are deleted by Replicate after an hour; the studio saves them to your Asset Library right away."],
    docsUrl: "https://replicate.com/docs",
    phase: 4,
  },
  {
    id: "youtube",
    name: "YouTube Data API (Google OAuth)",
    capabilities: ["youtube"],
    cost: "free",
    costNote: "Free within Google's daily quota: 100 uploads a day plus 10,000 units for everything else (updates 50, thumbnails 50, captions 400).",
    env: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "AUTH_SECRET"],
    features: ["Connect your channel with Google OAuth: no password sharing", "Resumable uploads with metadata, thumbnails, captions and playlists", "Visibility, scheduled publishing and AI-content disclosure", "Uploads list and YouTube Analytics"],
    setup: ["Create a Google Cloud project and enable YouTube Data API v3 and YouTube Analytics API.", "Set up the OAuth consent screen (Google Auth Platform). While it is in Testing, add your Google account as a test user.", "Create a Web application OAuth client and add the redirect URI shown in Channel Manager (…/api/youtube/callback).", "Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and AUTH_SECRET (32+ random characters), then restart.", "To let other people connect their channels, Google must verify your app for the YouTube scopes."],
    optionalEnv: ["GOOGLE_REDIRECT_URI", "YOUTUBE_RATE_LIMIT_PER_MINUTE"],
    docsUrl: "https://developers.google.com/youtube/v3",
    phase: 8,
  },
];

export interface ProviderStatus {
  id: string;
  name: string;
  capabilities: ProviderCapability[];
  cost: CostTier;
  costNote: string;
  configured: boolean;
  missing: string[];
  env: string[];
  optionalEnv: string[];
  features: string[];
  setup: string[];
  docsUrl: string;
  phase: number;
  /** Model name for text providers (names are not secrets). */
  model: string | null;
}

export function providerStatuses(env: NodeJS.ProcessEnv = process.env): ProviderStatus[] {
  return PROVIDERS.map((p) => {
    const missing = p.env.filter((k) => !env[k] || !env[k]!.trim());
    return {
      id: p.id,
      name: p.name,
      capabilities: p.capabilities,
      cost: p.cost,
      costNote: p.costNote,
      configured: missing.length === 0,
      missing,
      env: p.env,
      optionalEnv: p.optionalEnv ?? [],
      features: p.features,
      setup: p.setup,
      docsUrl: p.docsUrl,
      phase: p.phase,
      model: modelFor(p.id, env),
    };
  });
}

/** Which model a text provider will use. Mirrors the defaults in server/ai. */
function modelFor(id: string, env: NodeJS.ProcessEnv): string | null {
  if (id === "anthropic") return env.ANTHROPIC_MODEL?.trim() || "claude-opus-5-5";
  if (id === "ollama") return env.OLLAMA_MODEL?.trim() || "llama3.1";
  if (id === "openai-compatible") return env.OPENAI_COMPAT_MODEL?.trim() || null;
  return null;
}
