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

/**
 * Ordered source preferences. Array order is the user's priority order;
 * disabled and not-yet-implemented providers are never selected by the worker.
 */
export const DownloadSourcesSettingsSchema = z.object({
  fallbackEnabled: z.boolean().default(true),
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
