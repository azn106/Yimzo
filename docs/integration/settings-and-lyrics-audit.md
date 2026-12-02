# Settings and lyrics implementation audit

**Audit basis**
- Yimzo `develop/phase-1-foundation` at `f0fe34451f885b32371390c9814067efcaa93993`
- Yimsta `main` at `80d5d9706bf0161d03d0af7021dd2315e5561d40`

This is a source inspection only. No code was changed as part of this audit, and no build or test suite was run.

## 1. Current Yimzo client state

The imported `apps/client/src/pages/Settings.tsx` is still the legacy combined Settings page. It combines lyrics appearance, media-library administration, downloader configuration, background music and karaoke startup defaults. It is restricted to users with the administrator role.

It is not yet split into the three product-owned settings experiences:
- Yimly: jukebox playback, queue, background music, display/theme and audio.
- Yimsta: karaoke playback, lyrics, TV Stage and session/guest preferences.
- Yimzo Management: users, library, processing, diagnostics, backups/updates and deployment URLs.

The current page must be decomposed by ownership when the separate app navigation/settings surfaces are implemented. Do not copy the entire administrator-only page into Yimsta unchanged: the user-facing karaoke appearance controls and administrator-only system controls have different access requirements.

## 2. Lyrics appearance: current UI versus saved model

The imported Yimzo client currently has one visible font-family selector and one visible font-size slider in the highlighted tab. The unhighlighted tab explicitly says font, size, weight and spacing are shared with highlighted typography; it offers a separate unhighlighted colour and opacity. This visible UI is broadly consistent with the requested single-size behaviour.

However, `apps/client/src/utils/lyricsSettings.ts` still defines both `highlighted.size` and `unhighlighted.size`, and also stores font/weight/spacing/text-case values under both states. Its defaults differ: highlighted size is 48px and unhighlighted size is 20px. `resolveLyricsSettings()` independently resolves both values and does not force them to match. Legacy or externally supplied settings can therefore retain contradictory values even though the UI currently exposes only one size control.

Yimsta's `packages/shared/src/lyrics-settings.ts` has the same split highlighted/unhighlighted settings shape and the same 48px/20px defaults. Its resolver independently sanitizes the two sizes and fonts. This is a shared-contract issue, not merely a UI presentation issue.

The lyrics renderer `apps/client/src/components/AutoResponsiveLyrics.tsx` currently uses the highlighted style's font size and line spacing for its layout calculations and sets the diagnostic unhighlighted size to the same base size. Its active word rendering also uses the highlighted style for the shared text metrics. This is useful existing behaviour to preserve, but it does not remove the conflicting legacy fields from persisted settings or the API contract.

**Required correction:**
- Define one canonical `fontFamily` and one canonical `fontSize` for all lyric text.
- Keep highlighted and unhighlighted colour separate.
- Keep any genuinely independent effects (such as opacity) only if still desired and supported by the selected renderer.
- Migrate legacy saved settings deterministically, using the existing highlighted typography as the canonical source where the UI already treated it as shared.
- Ignore or remove stale unhighlighted font/size values after migration; never allow them to override the shared values.
- Test equality of computed font size for highlighted and unhighlighted text in every renderer and in LRC/eLRC modes.

## 3. Fixed renderer styles

The current imported client has one `AutoResponsiveLyrics` renderer and no built-in renderer registry or persisted renderer/style identifier. There is no current style selector or capability declaration.

The architecture defines the target: preserve the existing Yimly renderer as Style 1/default, then add separately versioned fixed renderers over the shared lyrics timing engine. A selected style identifier must be validated against the renderers shipped in the client. Renderer layout and animation remain fixed; shared appearance controls are applied only where the renderer declares support.

## 4. Existing Yimsta API and persistence

Yimsta currently provides:
- `GET/PUT /api/karaoke/settings/lyrics` for default lyrics appearance settings.
- `PUT /api/karaoke/sessions/:id/lyrics-settings` for room-specific lyrics settings.
- `GET/PUT /api/settings` for shared platform settings.
- `GET/POST/DELETE /api/fonts` and font-serving routes for custom font files.

The default lyrics appearance is persisted through the shared settings store. Room-specific lyrics settings are stored with the karaoke session. The room update route requires the host or an administrator. The default appearance update route currently requires an authenticated user.

The current `LyricsAppearancePayloadSchema` validates the request envelope (`settings` as a record of unknown values), not the full appearance model, renderer ID or single-font-size invariant. The shared resolver supplies defaults but currently preserves separate highlighted/unhighlighted font and size values. Therefore the server does not yet enforce the renderer and typography rules.

**Required ownership change:**
- Replace installation-wide default appearance as the signed-in user's preference source with a user-owned preference record/API contract. Authenticated users may read and update their own preferences; one user's write must never modify another user's values.
- Retain an installation-level default only as a fallback for unauthenticated or guest-only sessions and for users who have not configured preferences. It is not an override of a signed-in user's saved preferences.
- At session start, resolve the authenticated host's preferences and publish them as the room's active appearance.
- The host's active appearance is authoritative for every guest and TV Stage client in that room. Guests cannot write appearance settings into the room.
- If the host updates preferences during a session, broadcast the new appearance to the room without changing playback position, lyric offsets/calibration or audio state.
- A new session uses its new host's preferences. Preserve a room's current host appearance until that session ends or host ownership changes according to the session's explicit host-transfer rules.
- Remove or deprecate the legacy room-level appearance write route as a guest-editable setting path. If retained internally for the resolved host snapshot, it must only be writable by trusted server-side session orchestration, not arbitrary guest clients.
- Keep calibration and playback timing separate from appearance preferences.
- Font upload/installation should be managed centrally, while Yimsta Settings selects from the fonts made available to the installation.

## 5. Remaining implementation detail

The following are not yet decided and must be confirmed before implementation:
1. Which legacy controls to retain beyond font family, one shared font size, highlighted/unhighlighted colours and fixed-style selection. The legacy page also has opacity, text case, alignment, vertical alignment, line counts, letter spacing and line spacing.
2. Whether custom font upload remains an administrator-only Management capability while Yimsta Settings only selects from installed fonts. The architecture direction is central font installation, but the exact role/permission workflow needs definition.

The preference scope is now decided: lyrics style and appearance are **user-based**. Each user's preferences follow them across devices. During a shared karaoke session, the **host's** preferences determine the appearance for all guests and TV Stage clients; guests cannot override it. An installation default remains only as a fallback for unauthenticated/guest-only sessions or users without saved preferences.

## 6. Current status

- Architecture requirements documented in `docs/architecture/settings-and-lyrics.md`.
- Existing Yimzo Settings page and lyrics settings model inspected.
- Existing Yimsta shared lyrics settings model, API routes and session persistence inspected.
- User preference ownership and host-controlled room presentation requirements confirmed and documented.
- No application implementation changes made to the Settings page, lyrics settings model, renderer or API.
- No build, typecheck, runtime test or migration has been executed.
