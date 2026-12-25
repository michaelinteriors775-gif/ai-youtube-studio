import "server-only";

import type { VideoModel, VideoRequest, VideoResponse } from "@/lib/video/protocol";

export interface VideoAdapter {
  configured(env: NodeJS.ProcessEnv): boolean;
  generate(req: VideoRequest, model: VideoModel, signal: AbortSignal): Promise<VideoResponse>;
  /** `job` has already passed `validJob`. */
  poll(job: string, signal: AbortSignal): Promise<VideoResponse>;
  cancel(job: string): Promise<void>;
  validJob(job: string): boolean;
  /** Output hosts the download proxy may fetch for this provider, and the headers it needs. */
  outputHost(host: string): boolean;
  outputHeaders?(): Record<string, string>;
}
