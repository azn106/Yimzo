import { z } from 'zod';

export const UserRoleSchema = z.enum(['admin', 'user']);
export type UserRole = z.infer<typeof UserRoleSchema>;

const optionalTrimmedDefault = (fallback: string, maxLen: number) =>
  z.preprocess(
    (value) => {
      if (typeof value !== 'string') return value;
      const trimmed = value.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    },
    z.string().min(1).max(maxLen).default(fallback),
  );

const PublicAppUrlSchema = z.string().trim().min(1).max(2048).transform((value, ctx) => {
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
  const candidate = hasScheme ? value : `https://${value}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid public hostname or URL' });
    return z.NEVER;
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Only HTTP or HTTPS URLs are accepted' });
    return z.NEVER;
  }
  if (!parsed.hostname || parsed.username || parsed.password || value.includes('?') || value.includes('#')) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'URL must contain only a public hostname and optional port' });
    return z.NEVER;
  }
  if (parsed.pathname !== '' && parsed.pathname !== '/') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'App URLs cannot contain a path' });
    return z.NEVER;
  }

  return `https://${parsed.host}`;
});

export const AppUrlsSchema = z.object({
  yimly: PublicAppUrlSchema,
  yimsta: PublicAppUrlSchema,
  yimzo: PublicAppUrlSchema,
});
export type AppUrls = z.infer<typeof AppUrlsSchema>;

export const SetupRequestSchema = z.object({
  username: z.string().trim().min(2).max(40).regex(/^[a-zA-Z0-9._-]+$/),
  password: z.string().min(6).max(128),
  libraryName: optionalTrimmedDefault('Main Karaoke Library', 80),
  libraryPath: optionalTrimmedDefault('/media', 512),
  appUrls: AppUrlsSchema.optional(),
});
export type SetupRequest = z.infer<typeof SetupRequestSchema>;

export const LoginRequestSchema = z.object({
  username: z.string().trim().min(1).max(80),
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const CreateUserRequestSchema = z.object({
  username: z.string().trim().min(2).max(40).regex(/^[a-zA-Z0-9._-]+$/),
  password: z.string().min(6).max(128),
  role: UserRoleSchema.default('user'),
});
export type CreateUserRequest = z.infer<typeof CreateUserRequestSchema>;

export const UpdateUserRequestSchema = z.object({
  role: UserRoleSchema.optional(),
  password: z.string().min(6).max(128).optional(),
});
export type UpdateUserRequest = z.infer<typeof UpdateUserRequestSchema>;

export const UserSummarySchema = z.object({
  id: z.number().int().positive(),
  username: z.string(),
  role: UserRoleSchema,
  createdAt: z.string(),
});
export type UserSummary = z.infer<typeof UserSummarySchema>;

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(6).max(128),
  revokeOtherSessions: z.boolean().optional().default(true),
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const UserSessionDtoSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  expiresAt: z.string(),
  lastUsedAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  userAgent: z.string().nullable(),
  isCurrent: z.boolean(),
});
export type UserSessionDto = z.infer<typeof UserSessionDtoSchema>;

export const GuestJwtClaimsSchema = z.object({
  sub: z.string().min(1),
  role: z.literal('guest'),
  sessionId: z.string().min(1),
  controllerId: z.string().min(1),
  displayName: z.string().min(1).max(40),
  clientType: z.enum(['singer', 'display']),
  jti: z.string().min(8),
  iat: z.number().int(),
  exp: z.number().int(),
});
export type GuestJwtClaims = z.infer<typeof GuestJwtClaimsSchema>;

export const UserJwtClaimsSchema = z.object({
  sub: z.number().int().positive(),
  username: z.string(),
  role: UserRoleSchema,
  type: z.literal('user'),
  jti: z.string().min(8),
  iat: z.number().int(),
  exp: z.number().int(),
});
export type UserJwtClaims = z.infer<typeof UserJwtClaimsSchema>;

export const MediaTicketClaimsSchema = z.object({
  sub: z.union([z.number().int().positive(), z.string().min(1)]),
  actorKind: z.enum(['user', 'guest']),
  purpose: z.literal('media:stream'),
  songId: z.number().int().positive(),
  sessionId: z.string().min(1).optional(),
  controllerId: z.string().min(1).optional(),
  userSessionJti: z.string().min(8).optional(),
  guestTokenJti: z.string().min(8).optional(),
  jti: z.string().min(8),
  iat: z.number().int(),
  exp: z.number().int(),
});
export type MediaTicketClaims = z.infer<typeof MediaTicketClaimsSchema>;
