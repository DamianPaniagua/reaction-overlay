<p align="center"><img src="assets/icon.png" width="112" alt=""></p>
<h1 align="center">Reaction Overlay</h1>
<p align="center">Watch Patreon reactions over your own Plex, in full quality and in sync.<br>Free and open source, for Windows.</p>
<p align="center"><a href="https://github.com/DamianPaniagua/reaction-overlay/releases/latest"><b>Download for Windows</b></a></p>

![A film playing full screen with a reactor cut out in the corner and a see-through chat at the top right](docs/overlay.jpg)
<sub>The app's real overlay with a drawn reactor, placed over a frame of the open film Big Buck Bunny.</sub>

Full-length reactions show the movie in a small, blurry corner. Reaction Overlay turns that around. Your own copy plays full screen in Plex, and the reactor and their chat float on top of it.

- **Just the person.** The reactor is cut out of their room, live. Hats, headphones and hands included.
- **A chat you can see through.** The dark panel disappears and the messages stay readable.
- **Sync in one press.** The app looks at the scene in the reaction, finds the same scene in the video Plex is playing, and jumps Plex there. Then it checks again.
- **It keeps up.** Turn on **Keep in sync by itself** and Plex waits when the reactor pauses to talk, then carries on with them.
- **A setup for each streamer.** Every stream looks different, so the boxes and layout are saved under a name you pick.
- **Live streams and past videos** both work.

## What you need

- Windows 10 or 11
- [Plex for Windows](https://www.plex.tv/media-server-downloads/?cat=plex+desktop), the desktop app
- Your own copy of what you are watching, in Plex
- Your own access to the reaction

A graphics card is optional. It makes the cutout smoother.

## Get started

1. [Download the installer](https://github.com/DamianPaniagua/reaction-overlay/releases/latest) (`Reaction-Overlay-Setup`) and run it. The app is new and not signed, so Windows may warn you. Choose **More info**, then **Run anyway**.
2. Press **Connect Plex**, then close Plex completely and open it again. You only do this once.
3. Play the reaction in your browser and pick that window in the app.
4. Drag the three boxes onto the reactor, the chat and the movie.
5. Start the same episode in Plex and press **Sync now**.

![The app with the reaction on the left, your screen on the right, and panels for sources, settings, audio, sync and controls below](docs/app.png)

Arrange everything on the small copy of your screen, or press <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>E</kbd> and move things on the real one.

![Controls at the top of the real screen, with frames around the reactor and the chat](docs/arrange.jpg)

Right-click the reactor or the chat for sizes, corners and mirroring. The icon by the clock has the same quick controls while the app is out of the way.

## Shortcuts

These work while Plex or a game is full screen. Change any of them in **Settings**, **Shortcuts**.

| Keys | What it does |
| --- | --- |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>S</kbd> | Sync now |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>E</kbd> | Move and resize on the real screen |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>H</kbd> | Hide or show the overlay |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>←</kbd> <kbd>→</kbd> | Fine-tune the sync by a quarter second |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>P</kbd> | Play or pause the reaction* |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>↑</kbd> <kbd>↓</kbd> | Reaction volume* |

\* When you open the reaction as a link inside the app.

## Good to know

- Get Plex within a few minutes of the reaction. The app searches up to 8 minutes either side.
- Keep the browser window visible, on a second monitor for example. Browsers stop drawing windows that are fully covered.
- You will hear the movie from both sides, so turn the reaction down a little. Plex has its own volume slider in the app.
- The chat is lifted from the video. If the reactor covers it on their stream, it is covered for you too.
- For the closest sync, set Plex to play at Original quality.

<details>
<summary><b>Something not working?</b></summary>

- **Plex does not connect.** Close Plex completely, including from the tray, and open it again. It has to be the Plex for Windows app, not Plex in a browser.
- **It cannot find the scene.** Check that Plex has the same episode and that the Movie box fits the movie in the reaction.
- **The overlay is not on top of Plex.** Open Settings and choose the screen Plex plays on.
- **A link will not play or sign in.** Play it in your browser and pick that window instead.
- **You closed the reaction window.** Open the same page again and the app picks it up by itself.

Still stuck? Open Settings, press **Copy details**, and [open an issue](https://github.com/DamianPaniagua/reaction-overlay/issues/new/choose).
</details>

<details>
<summary><b>How the sync works</b></summary>

The app makes tiny grey copies of the movie inside the reaction, 64 by 36 pixels each. It then reads the same tiny copies from the file Plex is playing, a few minutes either side of where you are, and slides one along the other until they agree. That gives the gap between the two, usually to within a few hundredths of a second.

Plex for Windows plays video with [mpv](https://mpv.io), which has a control channel. **Connect Plex** turns it on by adding one line to Plex's `mpv.conf`. The app uses it to jump to the exact frame, and closes the last bit by playing very slightly faster or slower. Your picture and sound in Plex always stay together. **Disconnect Plex** in Settings removes the line.
</details>

## Privacy

Everything happens on your PC. The app does not record, save or upload the reaction, the movie or your account details, and there is no tracking. It goes online for the pages you open, your own Plex server, one download of FFmpeg the first time you sync, and GitHub, at the start and once a day, to see if there is a new version. You can turn that off in **Settings**, **Help**.

Uninstalling takes the app's line out of Plex's settings and asks if your setups should go too.

It does not unlock anything either. You need your own access to the reaction and your own copy of the movie, so please keep supporting the creators you watch.

## What is next

- Movies on streaming sites, as far as those sites allow it
- Sound level bars in the app

Ideas and bug reports are welcome in [issues](https://github.com/DamianPaniagua/reaction-overlay/issues). [CONTRIBUTING.md](CONTRIBUTING.md) says how to help, [SECURITY.md](SECURITY.md) how to report a security problem, and [CHANGELOG.md](CHANGELOG.md) what changed.

## Build it yourself

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22.12 or newer. Node 22.12 and 24 are tested.

```
git clone https://github.com/DamianPaniagua/reaction-overlay
cd reaction-overlay
npm install
npm start
```

| Command | What it does |
| --- | --- |
| `npm test` | Checks the sync, the settings and the Plex connection |
| `npm run smoke` | Starts the real app and checks each part |
| `npm run lint` | Checks the code style. `npm run format` fixes it |
| `npm run dist` | Makes the installer, on Windows |

GitHub builds every download from the code you see here. From 1.1.0 on you can check that with the [GitHub CLI](https://cli.github.com): `gh attestation verify <file> --repo DamianPaniagua/reaction-overlay`.

The main program is in `src`, one file for each job, and starts in `src/main.js`. The two pages are in `src/ui`: `control.js` is the app window, `overlay.js` is what floats over Plex, and `sync.js` decides what to move.

## Credits

The cutout uses [Robust Video Matting](https://github.com/PeterL1n/RobustVideoMatting) and [ONNX Runtime](https://github.com/microsoft/onnxruntime). The video reader is [FFmpeg](https://ffmpeg.org). See [THIRD_PARTY.md](THIRD_PARTY.md) for all licenses.

In the pictures, the film is [Big Buck Bunny](https://peach.blender.org), © Blender Foundation, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The reactor and the chat are made up. Juno is a drawing, so the cutout was made by hand.

Released under the [GPL-3.0](LICENSE). Not connected with or endorsed by Plex or Patreon.
