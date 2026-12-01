# Settings and lyrics presentation architecture

## Settings model

Each user-facing experience provides its own settings interface, organised around the job of that experience:

- **Yimly (Jukebox):** playback and queue defaults, background music, display/theme and audio preferences.
- **Yimsta (Karaoke):** lyric style and appearance, LRC/eLRC preferences, lyric calibration/synchronisation, TV Stage, session/guest controls and karaoke playback/audio.
- **Yimzo (Management):** users and permissions, library/media storage, download and processing configuration, health/diagnostics, backups/updates and app URL/deployment configuration.

Yimzo Core remains the single owner of shared settings data and validation. Shared settings include authentication/security, shared users and permissions, media-library configuration, server/API configuration and global platform branding/preferences. Each app surfaces the settings relevant to its experience through its own UI and the shared API. Do not create separate settings databases or duplicate shared configuration stores.

Settings contracts must define ownership, defaults, validation, permissions, persistence scope and whether a setting is global, installation-wide or user/session-specific. Secrets must never be returned to clients after initial configuration; expose safe status/rotation workflows instead.

## Karaoke lyrics: renderer and appearance separation

The lyrics system has two independent layers:

1. **Shared lyrics engine:** parses and plays LRC/eLRC timing, applies offsets/calibration, tracks the current playback position and emits the active line/word state.
2. **Fixed visual renderers:** display that state using a selected built-in design. A renderer must not own or modify timing, offsets, parsing or playback state.

### Built-in styles

- Preserve the current Yimly lyrics presentation as **Style 1**, the default and compatibility baseline.
- Additional styles are fixed, versioned, built-in renderers introduced by product releases.
- Each user's selected style is saved as a **user preference** and follows that user across devices when signed in.
- Users may select among the styles installed in that release. They cannot freely customise renderer layout, positioning, animation or internal typography rules.
- A style must declare its supported capabilities (for example LRC line highlighting, eLRC word highlighting, TV Stage/fullscreen support and appearance-control support).
- If a style cannot support a format or setting, the UI must communicate that limitation; never silently change timing or fall back to a different font size.

### User appearance controls

Yimsta Settings provides per-user appearance controls, applied wherever that user's preference is the active presentation source:

- **Font family:** one selected family for highlighted and unhighlighted lyrics.
- **Font size:** one value for all lyric text. Highlighted and unhighlighted text must always use the same size; no per-state scaling or independent highlighted-size control.
- **Highlighted lyric colour:** configurable.
- **Unhighlighted lyric colour:** configurable.
- Optional controls, where supported by the selected style: outline colour/strength, shadow colour/strength and lyric-panel/background opacity.

Styles may use their own fixed effects and transitions, but must respect the shared font family and single font size. Highlighting may change colour or use a style-defined effect; it must not resize the text independently.

### User ownership and active-session presentation

- Persist each user's selected style and appearance values against that authenticated user in Yimzo Core. Preferences follow the user across devices; they are not installation-wide settings.
- The active karaoke **host's** preferences control the shared lyrics appearance for that room, including every guest display and the TV Stage.
- Guests cannot override the active room's appearance. Their own preferences remain saved and apply when they host their own session.
- When a different host starts a session, that host's preferences become the room's active appearance.
- Resolve and publish the host's preferences as the room's active presentation state when a session starts. If the host changes their preferences during an active session, update all connected room clients consistently without pausing/restarting audio or resetting lyric timing/calibration.
- TV Stage must use the same active host appearance as the room; it must not independently select the TV viewer's personal preferences.
- Unauthenticated/guest-only sessions must use the documented installation default appearance until an authenticated host is present.
- Session state may contain the resolved active appearance snapshot needed for consistent room rendering, but it must not become an independently editable guest or per-device override. Keep playback timing and lyric calibration separate from appearance preferences.

### Preview and persistence

- Provide a live preview of the selected renderer and appearance settings in Yimsta Settings.
- Changing style or appearance must not alter LRC/eLRC source data, timestamps, calibration offsets, playback position or session queue state.
- Applying settings during an active hosted session must not pause or restart audio. Renderer changes should transition safely without resetting the lyrics engine.
- Store a stable renderer identifier, not a display label or implementation-specific component path, so labels can evolve without invalidating saved preferences.
- Validate preference ownership on the API: a user may read/update their own preferences; administrative support access, if provided, must be explicitly permissioned and audited.

### Required tests

- LRC and eLRC timing remains identical across renderers.
- Highlighted and unhighlighted text use the same computed font size for every renderer and in LRC/eLRC modes.
- Shared font family and colour preferences are applied consistently.
- Unsupported style capabilities are represented accurately in the settings UI.
- Switching style or appearance during playback does not interrupt audio or reset lyric timing/offsets.
- User preferences survive reload/reconnect and are available across that user's devices.
- A host's preferences are applied identically to all guests and TV Stage clients in that room.
- Guests cannot write or broadcast an appearance override for a room they joined.
- A new host's preferences apply to their new session; an existing room's active appearance remains controlled by its current host.
- Unauthenticated sessions use the documented installation default.
