# Decisions

Dated record of choices made while building. Each says what was chosen, what was not, and why.

## 2026-11-12

- **Own Electron player, not a fork of mpv.net, MPC or VLC.** The extension's schedule, lock page, drawings and
  fonts carry over almost unchanged, and nothing has to become GPL. Cost: a ~115 MB installer.
- **Electron 44.10.0, electron-builder 26.18.0.** The newest releases that were at least two weeks old on the day.
- **Shared Windows account stays.** Mohamed's choice. The player therefore locks only the way a child opens videos
  (its icon, double-clicking a file once it is the default player). Other players, browsers, the clock and Task
  Manager are out of scope and listed in the README.
- **Videos are served by id, never by path**, and only during a session or parent access. Pages cannot navigate,
  open windows or reach the network.
- **Wrong-password wait capped at 15 minutes** (Fable review). The extension's uncapped wait could have locked a parent
  out for days after a child pressed keys. The extension still has the uncapped version.
- **Settings file: a busy or locked file is an error, not "empty"** (Fable review), so a Windows file lock cannot erase
  the password.
- **Truck "bob" on the lock page pauses after 60 s** via `src/renderer/lock-rest.css`. The shared `lock.css` starts
  the bob with a more specific selector than the one that pauses it; the extension has the same bug.
- **Parent picks favourites** (Mohamed). Before any choice every video shows; after the first change only picked
  ones show, and new videos wait for a parent.
- **Picker look: direction C "stops on the road"** (Mohamed, from three rendered directions scored 4.3–4.4).
- **Picker copy «يلا نختار!» / «دوس على الصورة اللي عايزها.»** (Mohamed).
- **Grader minors fixed** (meza-design-review, PASS WITH MINORS): one row centred, the truck kept clear of the first
  sign, no extra scroll with up to six videos, rows shrink in short windows, a hover lift on signs.
- **Pause sign larger than the back sign** (a small step beyond the mockup, where both were equal): a child pressing at
  random should pause, not leave the video. The grader scored the equal signs 3 on "primary action".
- **A video that shows no picture within 12 s counts as broken** and moves to the parent's list, so the child is
  never left on a black screen.
- **Not published.** Mohamed was away; the parent session said publish nothing. The repository is local only; the
  GitHub Actions workflow is ready but has never run.
- **Windows package: per-user NSIS installer (x64), built on the Mac without Wine**, plus a zip of the same app as a
  fallback. Unsigned, so SmartScreen asks once. It has not been run on real Windows.

### Daily allowance (2026-11-12, later the same day)

- **Fixed sessions replaced by a daily allowance, player only** (Mohamed): videos play whenever the child opens the
  player, up to 30 minutes a day, still locked from bedtime to wake time (20:00–07:00 by default). The YouTube
  extension keeps its fixed times; the two count separately.
- **Only playing time counts**; paused time and time in the picker do not. The count resets each calendar day.
- **The approved screens are reused with their state names**: "session" = minutes left, "finished" = just ran out
  (ten minutes), "wait" = used up, waiting through the evening with the "after we sleep and wake up" line, "night" =
  bedtime to wake. No wording changed, so no new design directions or grading were needed.
- **With minutes left, the player opens straight on the videos** (the picker), not on the lock page with a play
  button: the child should be able to just open it. First run still opens the password setup.
- **Usage is written every 15 seconds** while a video plays; a hard crash can lose at most that much, in the child's
  favour. Simpler and kinder to the disk than writing every second.
- **Fail-locked usage**: if the settings file exists but neither it nor its backup can be read, today's allowance is
  recorded as used up. A busy or locked file is an error and keeps the player locked.
- **Bedtime must be later than wake time**, so a night never crosses an unknown boundary.
- **The extension's `schedule.js` stays in `src/shared/` unchanged** (with its tests and the drift check), so switching
  back to sessions later is a small change; the player's logic is in `src/main/allowance.js`.
- **Changing the Windows clock or date to get more minutes is out of scope** and listed under the README's limits.

### Default video player (1.2.0, 2026-12-22)

- **Asked on first run, confirmed by the parent in Settings** (Mohamed, 2026-11-13: ask to become the default player on
  install). Windows 10 and 11 do not let an app make itself the default; Microsoft's supported route is to register
  `Capabilities` + `RegisteredApplications` and open `ms-settings:defaultapps?registeredAppUser=<name>`
  (learn.microsoft.com, "Launch the Default Apps settings page").
- **The prompt is in the app, not the installer.** The one-click installer has no page to show Arabic steps on, and it
  starts the player when it finishes; the first thing the parent does is choose the password, and the parent page
  then opens with the steps and the button. Opening Settings from the installer would also repeat on every update.
- **After the first password the parent page opens for 15 minutes without asking again** (setup: default player,
  folders). Only possible when no password exists yet.
- **Only the five types the player plays are claimed** (`.mp4 .mkv .webm .mov .m4v`). 1.1.0 also registered `.avi` and
  `.wmv`, which it cannot play; those were dropped.
- **The open command is written quoted** by our script after electron-builder's own, which leaves the path (with
  spaces) unquoted.
- **The uninstaller resets a type's old-style default only if it still points at this player.**
- **The child's lock page is not touched**: it is being redrawn in the extension, and the default-player prompt lives on
  the parent page.

### The painted waiting page (2026-12-22)

- **The extension's redrawn page is shared unchanged** (`youtube-lock` commit `2f5cd7f`): `glass.js`, `sand.js`,
  `scenes.js`, `journey.js`, `lock.css`, `art/` and the fonts, checked by `scripts/check-shared.mjs`. `draw.js` is gone.
  The player's `lock.js` and `lock.html` are the extension's with the player's edits marked `PLAYER`; `lock.html` sets
  `<base href="../shared/">` so the shared `scenes.js` finds `art/` without being edited (CSP `base-uri 'self'`).
- **The sand never stops** (Mohamed's new rule in the extension's DESIGN.md), so the player's "motion rests after 60 s"
  override (`lock-rest.css`) and its test were removed; the screenshot test now checks the sand is still moving after a minute.
- **Meanings in the player:** the sand runs from the moment today's minutes ran out to tomorrow's wake time ("finished",
  then "after we sleep and wake up"). At night the road is the rest of that day: from the run-out, or from that
  morning's wake time if the minutes were never used up, to tomorrow's wake. Bedtime is then a stop on it, so the truck
  sleeps at its moon while the sand runs on, as in the extension. Before, the night road started at bedtime and had no
  sleep stop. This is the simplest picture that stays true: the sand always counts down to the next time he can watch.
- **Corner hourglass and picker glass:** the extension's painted glass (book days `b_glass`, otherwise `c_glass`, as
  its own corner does), drawn by the shared `Sand` from today's minutes used. `src/renderer/painted.js`.
- **Picker restyled only as far as needed:** soft painted sky instead of flat yellow, a cream road instead of ink and
  orange, cream frames with a warm rim (like the lock page's play button) instead of ink frames, the day's painted toy
  truck. Layout, copy and the stops-on-a-road idea are unchanged.
- **App icon** remade from the painted glass (`build/icon.html`).
- **Tests run hidden and silent** (Mohamed asked, 2026-12-22): in test mode the window is never shown or focused, has no
  Dock icon, and the app is muted; the test clips are plain soft colours with no audio. Screenshots come from the page.
