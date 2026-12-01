# UI Preservation Contract

## Objective

Yimzo must feel as close as possible to Yimly. The existing Yimly Karaoke and Jukebox interfaces are the visual and interaction baseline. Yimzo is a rebrand and backend integration, not a wholesale redesign.

## Preserve by default

- Page layouts, information hierarchy, navigation and responsive behaviour.
- Home/start-session flow and room joining.
- Library browsing, search, artist/album presentation and music selection.
- Jukebox playback, queue and continuous/background playback behaviour.
- Karaoke room layout, host/guest interactions and queue management.
- TV Stage/player presentation and playback controls.
- LRC line timing, eLRC word timing, fullscreen lyrics and lyric presentation.
- Existing settings and user-facing interaction patterns where they remain in scope.

## Allowed changes

- Replace Yimly branding/assets with approved Yimzo branding.
- Change data access from Yimly's local persistence/API assumptions to the Yimzo API.
- Adapt authentication, response mapping and realtime transport to the Yimzo contracts.
- Fix verified defects and improve accessibility, responsiveness or performance without changing established workflows.
- Add Management functionality required by the platform.

## Change control

Any material change to a Yimly screen or interaction must be documented with:
1. Existing Yimly behaviour.
2. Proposed Yimzo behaviour.
3. Reason the change is necessary.
4. Regression tests or screenshots demonstrating parity.

Do not replace Yimly screens with generic admin templates. Do not simplify features merely to make backend integration easier. Where API contracts differ, prefer an adapter/compatibility layer over rewriting established UI components.

## Required acceptance evidence

For each migrated experience, provide before/after screenshots at desktop, tablet/mobile and TV Stage dimensions where relevant, plus interaction regression tests for critical workflows.
