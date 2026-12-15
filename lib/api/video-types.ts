// Shared by the video services (lib/api/higgsfield.ts, lib/api/byteplus.ts).

/** A problem with the video service; the message is written for the person and shown as it is. */
export class VideoApiError extends Error {}

/** Where a clip stands at the video service. */
export type VideoJobState = { state: "queued" | "running" } | { state: "done"; videoUrl: string } | { state: "failed"; error: string };
