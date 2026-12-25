import type { LucideIcon } from "lucide-react";
import {
  Frame,
  Calendar,
  Clapperboard,
  FolderKanban,
  Gauge,
  Image as ImageIcon,
  LayoutPanelTop,
  Library,
  Mic,
  Music4,
  PenLine,
  Search,
  Settings,
  Sparkles,
  Wand2,
  MonitorPlay,
} from "lucide-react";

export type ModuleId =
  | "overview"
  | "assistant"
  | "script"
  | "storyboard"
  | "images"
  | "animation"
  | "voice"
  | "editor"
  | "thumbnails"
  | "audio"
  | "seo"
  | "channel"
  | "calendar"
  | "assets"
  | "projects"
  | "settings";

export type ModuleGroup = "Workspace" | "Create" | "Produce" | "Publish" | "System";

export interface StudioModule {
  id: ModuleId;
  label: string;
  href: string;
  icon: LucideIcon;
  group: ModuleGroup;
  /** Phase in which the module becomes functional. */
  phase: number;
  summary: string;
  /** What the module will do once built (shown on its status page). */
  capabilities?: string[];
  /** Provider capabilities it depends on (keys of ProviderCapability). */
  needs?: string[];
  /** What already works for free, without any integration. */
  freePath?: string;
}

export const MODULES: StudioModule[] = [
  { id: "overview", label: "Overview", href: "/", icon: Gauge, group: "Workspace", phase: 1, summary: "Your studio at a glance." },
  { id: "projects", label: "My Projects", href: "/projects", icon: FolderKanban, group: "Workspace", phase: 1, summary: "Every video has its own workspace." },
  { id: "assets", label: "Asset Library", href: "/assets", icon: Library, group: "Workspace", phase: 1, summary: "Imported and generated media, stored in your browser." },
  { id: "calendar", label: "Content Calendar", href: "/calendar", icon: Calendar, group: "Workspace", phase: 1, summary: "Projects on the calendar by target publish date." },
  {
    id: "assistant", label: "AI Assistant", href: "/assistant", icon: Sparkles, group: "Create", phase: 2,
    summary: "A production assistant that knows your current project.",
    capabilities: ["Full production plans from an idea", "Script review and hook improvements", "Missing-scene detection", "Voice and animation style recommendations", "Runs app actions only after you approve them"],
    needs: ["text"],
    freePath: "Works with a local Ollama model at zero cost.",
  },
  {
    id: "script", label: "Script Studio", href: "/script", icon: PenLine, group: "Create", phase: 2,
    summary: "Ideas, research, scripts, hooks, titles and descriptions.",
    capabilities: ["Shorts, long-form, documentary, explainer, Top 10, storytelling formats", "Duration, niche, tone, audience and style controls", "Rewrite, expand, shorten, hooks and outros", "Titles, descriptions, hashtags and SEO keywords"],
    needs: ["text"],
    freePath: "Works with a local Ollama model or a free-tier Groq key.",
  },
  {
    id: "storyboard", label: "Storyboard", href: "/storyboard", icon: LayoutPanelTop, group: "Create", phase: 2,
    summary: "Turns a script into editable, regenerable scenes.",
    capabilities: ["Scene narration, visuals, image and animation prompts", "Camera, duration, music and SFX suggestions", "Regenerate a single scene", "Character consistency sheet"],
    needs: ["text"],
  },
  {
    id: "images", label: "Image Studio", href: "/images", icon: ImageIcon, group: "Produce", phase: 4,
    summary: "Text-to-image, image-to-image and editing.",
    capabilities: ["2D, 3D, anime, cinematic, whiteboard, stick-figure, documentary styles", "Aspect ratio, resolution, negative prompts", "Variations, history and regeneration", "Character reference images for consistency"],
    needs: ["image"],
  },
  {
    id: "animation", label: "Animation Studio", href: "/animation", icon: Wand2, group: "Produce", phase: 5,
    summary: "AI image-to-video and free pan & zoom clips for each scene.",
    capabilities: ["Per-scene suggestion: free pan & zoom or AI video, with the reason", "Push-in, pull-out, pan and tilt presets", "Cost estimate before every AI clip", "Free in-browser pan & zoom (Ken Burns), exported as MP4"],
    needs: ["video"],
    freePath: "Pan & zoom clips render in your browser at no cost.",
  },
  {
    id: "voice", label: "Voice Studio", href: "/voice", icon: Mic, group: "Produce", phase: 3,
    summary: "Narration for whole scripts, scenes or single sentences.",
    capabilities: ["Voices by gender, accent, language and emotion", "Speed and pitch where supported", "Per-sentence regeneration", "Voice profiles and waveform previews"],
    needs: ["voice"],
    freePath: "Browser speech synthesis for previews (not exportable).",
  },
  {
    id: "editor", label: "Video Editor", href: "/editor", icon: Clapperboard, group: "Produce", phase: 6,
    summary: "Multi-track timeline editing and in-browser rendering.",
    capabilities: ["Build a first cut from the storyboard", "Video and image, audio and text tracks", "Trim, split, duplicate, move, undo/redo, shortcuts", "Transitions, looks, captions and audio fades", "MP4 export at 720p/1080p/4K, 24/30/60 fps"],
    freePath: "Editing and rendering run entirely in your browser — no paid service needed.",
  },
  {
    id: "thumbnails", label: "Thumbnail Studio", href: "/thumbnails", icon: Frame, group: "Publish", phase: 7,
    summary: "Layered thumbnail editor with templates and exports up to 3840×2160.",
    capabilities: ["Layers: images, text, shapes; templates; undo", "Images from the library, Image Studio or a video frame", "Background removal on your device (people)", "Exports at 1280×720 (under 2 MB), 1920×1080 and 3840×2160"],
    freePath: "Everything runs in your browser; background removal downloads a 26 MB open model once.",
  },
  {
    id: "audio", label: "Music & Sound", href: "/audio", icon: Music4, group: "Produce", phase: 7,
    summary: "Music beds and sound effects with licence tracking.",
    capabilities: ["Free music beds and sound effects made on your device", "Ideas from storyboard music and sound notes", "Licence tracking and one-click add to the edit", "Optional ElevenLabs sound effects and music"],
    freePath: "The built-in generators are free and need no account.",
  },
  {
    id: "seo", label: "YouTube SEO", href: "/seo", icon: Search, group: "Publish", phase: 7,
    summary: "Titles, descriptions, tags and chapters.",
    capabilities: ["Title options checked against YouTube limits", "Chapters from the edit's real scene times", "Credits built from asset licences", "Tag budget and hashtag checks"],
    freePath: "Checks, chapters and credits work without AI; suggestions use your text provider.",
  },
  {
    id: "channel", label: "Channel Manager", href: "/channel", icon: MonitorPlay, group: "Publish", phase: 8,
    summary: "Upload, schedule and track videos through the official YouTube API.",
    capabilities: ["Connect with Google OAuth: your password is never seen", "Resumable uploads with title, description and tags from YouTube SEO", "Thumbnail, captions and playlist after upload", "Visibility, scheduling, made-for-kids and AI disclosure", "Uploads list and YouTube Analytics"],
    needs: ["youtube"],
    freePath: "Free within Google's daily API quota; needs your own Google Cloud OAuth client.",
  },
  { id: "settings", label: "Settings", href: "/settings", icon: Settings, group: "System", phase: 1, summary: "Integrations, storage and backups." },
];

export const MODULE_GROUPS: ModuleGroup[] = ["Workspace", "Create", "Produce", "Publish", "System"];

export const CURRENT_PHASE = 8;

export function getModule(id: ModuleId): StudioModule {
  const m = MODULES.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown module ${id}`);
  return m;
}

export function moduleForPath(pathname: string): StudioModule | undefined {
  if (pathname === "/") return getModule("overview");
  return MODULES.filter((m) => m.href !== "/").find((m) => pathname === m.href || pathname.startsWith(m.href + "/"));
}


