# Kids Video Lock

A Windows video player for young children that plays only during two short sessions a day. The rest of the time it
shows a cheerful waiting page: a big blue truck carries an hourglass, and its sand and a road with the day's stops
(lunch, nap, sleep) show a child who cannot read or tell time how long is left. Parents keep a password that opens
the player at any time.

It is the desktop companion of [YouTube Lock for Little Kids](https://github.com/mohamedeltwony/youtube-lock-for-kids)
and shares its schedule, drawings and rules. The interface is in Egyptian Arabic and runs right to left.

| Waiting | Time to watch | At night |
|---|---|---|
| ![The truck carries the hourglass](docs/waiting.png) | ![A big play button](docs/session.png) | ![The truck sleeps under the moon](docs/night.png) |

## What it does

- **Locked by default.** Opening the player, or double-clicking a video once it is the default player, shows the
  waiting page outside session times. If the player crashes or the computer restarts, it comes back locked.
- **Two 20-minute sessions a day**, at 10:00 and 17:00 unless you change them. At the set time a big button opens
  the child's videos as big pictures on signboards along a road. No reading is needed.
- **Parents choose the videos.** Every video in the chosen folders shows until a parent hides one; from then on only
  the picked videos show, and new ones wait until a parent picks them.
- **A gentle end.** A small hourglass sits in the corner of the video and grows 5 minutes and 1 minute before the end.
  When the session ends the video stops and the waiting page returns.
- **A password for parents** (PBKDF2, with a growing wait after five wrong tries) opens the player for 15, 30 or 60
  minutes, or until it is closed. Only a parent can close the full-screen window.
- **MP4 and MKV** play directly (H.264, VP9 or AV1 video). Files that cannot play, such as old AVI or WMV, never reach
  the child; they are listed on the parent page for a one-time conversion.
- **Minutes watched today** appear on the parent page. Parent viewing is not counted.
- **Private.** No account, no network access, no analytics. Settings live in one file in `%APPDATA%\Kids Video Lock`.

## Why these limits

The default of 40 minutes a day sits under the
[World Health Organization](https://www.who.int/news/item/24-04-2019-to-grow-up-healthy-children-need-to-sit-less-and-play-more)
guidance for children under five: no more than 1 hour of screen time, and less is better. These are general
guidelines, not medical advice. Motion is slow on purpose: nothing flashes, the waiting page makes no sound, motion
stops after a minute, and `prefers-reduced-motion` is respected.

## What it does not stop

This player locks the way a young child actually opens videos: the player's own icon and double-clicking a video
file. On a Windows account shared with adults it cannot stop someone from deliberately:

- opening another player that is already installed (Media Player, Films & TV, VLC);
- dragging a video into a web browser, or using Explorer's preview pane;
- changing the computer's clock, or using Task Manager;
- copying the videos to another device.

If the child gets a Windows child account of their own, Microsoft Family Safety can block the other players and set
a daily device limit on top of this; see the install guide.

## Install

Arabic step-by-step guide: [INSTALL-ar.md](INSTALL-ar.md). In short:

1. Download `Kids Video Lock Setup x.y.z.exe` from the Releases page and run it. It installs for the current user,
   with no administrator rights. The build is not code-signed, so Windows SmartScreen asks first: **More info** ›
   **Run anyway**.
2. Choose a password on the page that opens.
3. **للكبار** › **ضيف فولدر**: add the folders with the child's videos (the Videos folder is included by default).
4. Make it the default player for `.mp4`, `.mkv`, `.webm`, `.mov` and `.m4v` in **Settings › Apps › Default apps**.
   Windows does not let an app do this by itself.

## Development

Requires Node 22.

```bash
npm install
npm start                              # run the player
npm test                               # unit tests + check that shared files match the extension
node scripts/make-test-media.mjs       # synthetic MP4/MKV/AVI test videos (needs ffmpeg)
node tests/e2e.mjs                     # end-to-end run of the real player
node tests/states.mjs                  # screenshots of every child screen, motion and digit checks
npm run dist:win                       # Windows x64 installer in dist/
```

GitHub Actions builds and tests on Windows on every push and uploads the installer and the screenshots.

`src/shared/` is copied unchanged from the extension (`SOURCE.json` records the commit); `scripts/check-shared.mjs`
fails if it drifts. The lock page (`src/renderer/lock.js`) is the extension's, with three changes: the message
bridge, the play button, and what happens after the password.

### How it is built

- `src/main/main.js`: one full-screen window, the schedule timer, parent access (memory only), the close guard, and
  two private URL schemes: `kids-app://` for the pages and `kids-video://` for videos. Videos are served by an id the
  main process handed out, never by path, and only while a session or parent access is open.
- `src/main/password.js`, `store.js`, `library.js`: password, settings file (atomic writes with a backup), and
  folder scanning and video streaming.
- `src/renderer/`: the lock page, the picture grid, the player and the parent page.

## Licence

MIT. Fonts: Baloo Bhaijaan 2, SIL Open Font License (`src/shared/fonts/OFL.txt`).
