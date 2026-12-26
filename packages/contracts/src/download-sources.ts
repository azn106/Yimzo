import { z } from 'zod';

export const DownloadSourceIdSchema = z.enum([
  'youtube_music',
  'youtube',
  'soundcloud',
  'soulseek',
  'deemix',
]);
export type DownloadSourceId = z.infer<typeof DownloadSourceIdSchema>;

export const DownloadSourceConfigSchema = z.object({
  id: DownloadSourceIdSchema,
  enabled: z.boolean(),
  timeoutMs: z.number().int().min(1_000).max(120_000).default(30_000),
  maxAttempts: z.number().int().min(1).max(5).default(2),
});
export type DownloadSourceConfig = z.infer<typeof DownloadSourceConfigSchema>;

const DEFAULT_PROVIDER_CONFIGS: DownloadSourceConfig[] = [
  { id: 'youtube_music', enabled: true, timeoutMs: 30_000, maxAttempts: 2 },
  { id: 'youtube', enabled: true, timeoutMs: 30_000, maxAttempts: 2 },
  { id: 'soundcloud', enabled: false, timeoutMs: 30_000, maxAttempts: 2 },
  { id: 'soulseek', enabled: false, timeoutMs: 30_000, maxAttempts: 2 },
  { id: 'deemix', enabled: false, timeoutMs: 30_000, maxAttempts: 2 },
];

export const SoulseekDownloadSettingsSchema = z.object({
  timeoutSeconds: z.number().int().min(1).max(120).default(20),
  searchRetries: z.number().int().min(1).max(100).default(5),
  searchPollSeconds: z.number().int().min(1).max(300).default(15),
  downloadTimeoutSeconds: z.number().int().min(30).max(3600).default(600),
  queuedTimeoutSeconds: z.number().int().min(15).max(3600).default(180),
  maxParallelDownloads: z.number().int().min(1).max(8).default(3),
  pollIntervalSeconds: z.number().int().min(1).max(30).default(5),
  pollMaxAttempts: z.number().int().min(1).max(300).default(60),
  matchMinScore: z.number().int().min(0).max(100).default(5),
  durationToleranceSeconds: z.number().int().min(1).max(120).default(10),
  durationTolerancePercent: z.number().int().min(1).max(100).default(15),
  mixDurationTolerancePercent: z.number().int().min(1).max(200).default(50),
  extensions: z.array(z.string().min(1)).max(20).default(['mp3', 'flac']),
  avoidFormats: z.array(z.string().min(1)).max(20).default([]),
  extensionsWhitelist: z.boolean().default(false),
  minBitrate: z.number().int().min(0).max(10_000).default(0),
  maxBitrate: z.number().int().min(0).max(10_000).default(0),
  strictFormatPriority: z.boolean().default(false),
  downloadAttempts: z.number().int().min(1).max(50).default(5),
  advanced: z.boolean().default(false),
  unknownBitrate: z.enum(['auto', 'allow', 'reject']).default('auto'),
  formatMinBitrate: z.record(z.number().int().min(0).max(10_000)).default({}),
  preferBitrate: z.boolean().default(false),
});
export type SoulseekDownloadSettings = z.infer<typeof SoulseekDownloadSettingsSchema>;
export const DEFAULT_SOULSEEK_DOWNLOAD_SETTINGS: SoulseekDownloadSettings = SoulseekDownloadSettingsSchema.parse({});

/**
 * Ordered source preferences. Array order is the user's priority order;
 * disabled and not-yet-implemented providers are never selected by the worker.
 */
export const DownloadSourcesSettingsSchema = z.object({
  fallbackEnabled: z.boolean().default(true),
  soulseek: SoulseekDownloadSettingsSchema.default({}),
  providers: z.array(DownloadSourceConfigSchema)
    .min(1)
    .max(DownloadSourceIdSchema.options.length)
    .default(DEFAULT_PROVIDER_CONFIGS)
    .superRefine((providers, context) => {
      const seen = new Set<DownloadSourceId>();
      providers.forEach((provider, index) => {
        if (seen.has(provider.id)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index, 'id'],
            message: `Duplicate download source: ${provider.id}`,
          });
        }
        seen.add(provider.id);
      });
    }),
});
export type DownloadSourcesSettings = z.infer<typeof DownloadSourcesSettingsSchema>;

export const DEFAULT_DOWNLOAD_SOURCES_SETTINGS: DownloadSourcesSettings = {
  fallbackEnabled: true,
  soulseek: DEFAULT_SOULSEEK_DOWNLOAD_SETTINGS,
  providers: DEFAULT_PROVIDER_CONFIGS,
};

export function getEnabledDownloadSourceIds(
  settings: DownloadSourcesSettings,
  implementedProviders: readonly DownloadSourceId[],
): DownloadSourceId[] {
  const implemented = new Set(implementedProviders);
  return settings.providers
    .filter((provider) => provider.enabled && implemented.has(provider.id))
    .map((provider) => provider.id);
}
