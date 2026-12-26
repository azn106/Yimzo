import type { SlskdAudioMetadata } from './slskd-tag-verification.js';

interface FfprobeJson {
  format?: {
    duration?: string | number;
    tags?: Record<string, unknown>;
  };
  streams?: Array<{
    duration?: string | number;
    tags?: Record<string, unknown>;
  }>;
}

/** Parse the stable ffprobe JSON fields used for Downtify-style tag verification. */
export function parseSlskdAudioMetadataJson(output: string): SlskdAudioMetadata {
  try {
    const parsed = JSON.parse(output) as FfprobeJson;
    const tags = { ...(parsed.streams?.[0]?.tags ?? {}), ...(parsed.format?.tags ?? {}) };
    const getTag = (name: string): unknown =>
      Object.entries(tags).find(([key]) => key.toLocaleLowerCase() === name)?.[1];
    const rawArtist = getTag('artist');
    const artists = Array.isArray(rawArtist)
      ? rawArtist.map((value) => String(value).trim()).filter(Boolean)
      : String(rawArtist ?? '').split(/\s*;\s*|\s*\|\s*/).map((value) => value.trim()).filter(Boolean);
    const rawDuration = parsed.format?.duration ?? parsed.streams?.[0]?.duration ?? 0;
    const duration = Number(rawDuration);
    return {
      title: String(getTag('title') ?? '').trim() || undefined,
      artists: artists.length ? artists : undefined,
      duration: Number.isFinite(duration) && duration > 0 ? Math.floor(duration) : undefined,
    };
  } catch {
    return {};
  }
}
