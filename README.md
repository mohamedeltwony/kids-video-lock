# Kids Video Lock

A Windows video player for young children with a daily allowance: videos play whenever the child opens the player,
up to 30 minutes of watching a day, and never between bedtime and wake time. When the minutes are used up it shows a
cheerful waiting page: a big blue truck carries an hourglass, and its sand and a road with the day's stops (lunch,
nap, sleep) show a child who cannot read or tell time that the videos come back after sleeping. Parents keep a
password that opens the player at any time.

It is the desktop companion of [YouTube Lock for Little Kids](https://github.com/mohamedeltwony/youtube-lock-for-kids)
and shares its painted waiting page (three pictures that take turns, one a day) and rules. The extension keeps fixed session times; this player uses a daily allowance, and
the two count separately. The interface is in Egyptian Arabic and runs right to left.

| Used up for today | Time to watch | At night |
|---|---|---|
| ![The truck carries the hourglass](docs/waiting.png) | ![A big play button](docs/session.png) | ![The truck sleeps under the moon](docs/night.png) |

## What it does

- **A daily allowance, any time of day.** 30 minutes by default (the parent can change it; a note appears above the
  60-minute guideline). Opening the player, or double-clicking a video once it is the default player, goes straight
  to the videos while minutes are left: big pictures on signboards along a road, so no reading is needed.
- **Only watching counts.** Time is counted while a video actually plays, not while it is paused or while the child
  looks at the pictures. The count starts again each calendar day.
- **Locked at night.** From bedtime to wake time (20:00 to 07:00 by default) the player shows the sleeping truck, even
  with minutes left.
- **Fail-locked.** Usage is saved every 15 seconds and survives a restart. If the usage record cannot be read, today's
  allowance counts as used up, not as fresh. A crash or restart never leaves parent access open.
- **Parents choose the videos.** Every video in the chosen folders shows until a parent hides one; from then on only
  the picked videos show, and new ones wait until a parent picks them.
- **A gentle end.** A small hourglass in the corner of the video shows the minutes left today, and grows when 5 minutes
  and then 1 minute are left. When the allowance runs out the video stops, the "finished" scene shows, and the player
  stays locked until tomorrow's wake time.
- **A password for parents** (PBKDF2, with a growing wait after five wrong tries) opens the player for 15, 30 or 60
  minutes, or until it is closed. Only a parent can close the full-screen window.
- **MP4 and MKV** play directly (H.264, VP9 or AV1 video). Files that cannot play, such as old AVI or WMV, never reach
  the child; they are listed on the parent page for a one-time conversion.
- **Minutes watched today** appear on the parent page. Parent viewing is not counted.
- **Private.** No account, no network access, no analytics. Settings live in one file in `%APPDATA%\Kids Video Lock`.

## Why these limits

The default of 30 minutes a day sits under the
[World Health Organization](https://www.who.int/news/item/24-04-2019-to-grow-up-healthy-children-need-to-sit-less-and-play-more)
guidance for children under five: no more than 1 hour of screen time, and less is better. These are general
guidelines, not medical advice. Motion is slow on purpose: nothing flashes and the waiting page makes no sound. The
sand keeps running so a child who comes back can see how far it has moved, and `prefers-reduced-motion` is respected.

## What it does not stop

This player locks the way a young child actually opens videos: the player's own icon and double-clicking a video
file. On a Windows account shared with adults it cannot stop someone from deliberately:

- opening another player that is already installed (Media Player, Films & TV, VLC);
- dragging a video into a web browser, or using Explorer's preview pane;
- changing the computer's clock or date to get more minutes, or using Task Manager;
- deleting the player's settings file (this also resets the password and today's minutes);
- copying the videos to another device.

If the child gets a Windows child account of their own, Microsoft Family Safety can block the other players and set
a daily device limit on top of this; see the install guide.

## Install

Arabic step-by-step guide: [INSTALL-ar.md](INSTALL-ar.md). In short:

1. Download `Kids Video Lock Setup x.y.z.exe` from the Releases page and run it. It installs for the current user,
   with no administrator rights. The build is not code-signed, so Windows SmartScreen asks first: **More info** ›
   **Run anyway**.
2. Choose a password on the page that opens. The parent page then opens for setup.
3. **Make it the default video player.** Windows 10 and 11 do not let an app make itself the default, so the parent
   page asks for it: **افتح إعدادات ويندوز** opens Settings on this app's own Default Apps page
   (`ms-settings:defaultapps?registeredAppUser=Kids%20Video%20Lock`, Windows 11 with the April 2023 update or later;
   older versions open the general Default Apps page). Press **Set default** there if it is shown, otherwise choose
   Kids Video Lock for `.mp4`, `.mkv`, `.webm`, `.mov` and `.m4v`. The parent page shows when that is done, and keeps
   offering the button while it is not.
4. **ضيف فولدر**: add the folders with the child's videos (the Videos folder is included by default).

What the installer writes, all for the current user (`HKCU`): the ProgID `KidsVideoLock.Video` with a quoted open
command, the player under "Open with" for those five types, and `Capabilities` plus a `RegisteredApplications` entry so
Windows lists it on the Default Apps page. It claims only types the player can play. The uninstaller removes all of
it, and resets a type's default only if it still points at this player. Defined in `build/installer.nsh`; the parent
page reads the parent's choice from each type's `UserChoice` key (`src/main/defaults.js`).

**Not yet verified on a Windows PC:** the registry entries, the Settings link, the default-player check and the
uninstaller cleanup are checked against the build script and with unit tests on macOS only.

## Development

Requires Node 22.

```bash
npm install
npm start                              # run the player
npm test                               # unit tests + check that shared files match the extension
node scripts/make-test-media.mjs       # synthetic MP4/MKV/AVI test videos (needs ffmpeg)
node tests/e2e.mjs                     # end-to-end run of the real player
node tests/states.mjs                  # screenshots of every child screen, motion and digit checks
DEBUG=electron-builder npm run dist:win && npm run check:installer   # the registry entries are in the installer
node tests/realtime.mjs                # about 7 minutes on the real clock with a 3-minute allowance
npm run dist:win                       # Windows x64 installer in dist/
```

GitHub Actions builds and tests on Windows on every push and uploads the installer and the screenshots.

`src/shared/` is copied unchanged from the extension (`SOURCE.json` records the commit); `scripts/check-shared.mjs`
fails if it drifts. The lock page (`src/renderer/lock.js`) is the extension's, with three changes: the message
bridge, the play button, and what happens after the password.

### How it is built

- `src/main/main.js`: one full-screen window, the schedule timer, parent access (memory only), the close guard, and
  two private URL schemes: `kids-app://` for the pages and `kids-video://` for videos. Videos are served by an id the
  main process handed out, never by path, and only while minutes are left (and it is daytime) or parent access is open.
- `src/main/allowance.js`: the daily allowance as pure time logic (tested with a fixed clock in
  `tests/allowance.test.js`). The extension's fixed-session `src/shared/schedule.js` is kept unchanged but no longer
  drives the player.
- `src/main/password.js`, `store.js`, `library.js`: password, settings file (atomic writes with a backup), and
  folder scanning and video streaming.
- `src/renderer/`: the lock page, the picture grid, the player and the parent page.

## Licence

MIT. Fonts: Baloo Bhaijaan 2, SIL Open Font License (`src/shared/fonts/OFL.txt`).
