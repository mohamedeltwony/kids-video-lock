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
