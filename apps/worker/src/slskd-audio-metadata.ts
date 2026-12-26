import type { SlskdAudioMetadata } from './slskd-tag-verification.js';

interface FfprobeJson {
  format?: {
    duration?: string | number;
    tags?: Record<string, unknown>;
  };
  streams?: Array<{
    codec_type?: string;
    duration?: string | number;
    tags?: Record<string, unknown>;
  }>;
}

/** Parse the stable ffprobe JSON fields used for Downtify-style tag verification. */
export function parseSlskdAudioMetadataJson(output: string): SlskdAudioMetadata {
  const parsed = JSON.parse(output) as FfprobeJson;
  const audioStream = parsed.streams?.find((stream) => stream.codec_type === 'audio') ?? parsed.streams?.[0];
  const tags = { ...(audioStream?.tags ?? {}), ...(parsed.format?.tags ?? {}) };
  const getTag = (name: string): unknown =>
    Object.entries(tags).find(([key]) => key.toLocaleLowerCase() === name)?.[1];
  const artistCandidates = [getTag('artist'), getTag('album_artist'), getTag('albumartist')];
  const rawArtist = artistCandidates.find((value) =>
    Array.isArray(value) ? value.length > 0 : String(value ?? '').trim().length > 0,
  );
  const artists = Array.isArray(rawArtist)
    ? rawArtist.map((value) => String(value).trim()).filter(Boolean)
    : String(rawArtist ?? '').split(/\s*;\s*|\s*\|\s*/).map((value) => value.trim()).filter(Boolean);
  const rawDuration = parsed.format?.duration ?? audioStream?.duration ?? 0;
  const duration = Number(rawDuration);
  return {
    title: String(getTag('title') ?? '').trim() || undefined,
    artists: artists.length ? artists : undefined,
    duration: Number.isFinite(duration) && duration > 0 ? Math.floor(duration) : undefined,
  };
}
