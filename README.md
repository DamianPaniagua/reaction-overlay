<p align="center"><img src="assets/icon.png" width="112" alt=""></p>
<h1 align="center">Reaction Overlay</h1>
<p align="center">Watch reactions over your own Plex in full quality and in sync, or put a live chat over any video.<br>Free and open source, for Windows.</p>
<p align="center"><a href="https://github.com/DamianPaniagua/reaction-overlay/releases/latest"><b>Download for Windows</b></a></p>

![A film playing full screen with a reactor cut out in the corner and a see-through chat at the top right](docs/overlay.jpg)
<sub>The app's real overlay with a drawn reactor, placed over a frame of the open film Big Buck Bunny.</sub>

Full-length reactions show the movie in a small, blurry corner. Reaction Overlay turns that around. Your own copy plays full screen in Plex, and the reactor and their chat float on top of it.

- **Just the person.** The reactor is cut out of their room, live. Hats, headphones and hands included.
- **A chat you can see through.** The dark panel disappears and the messages stay readable.
- **Sync in one press.** The app looks at the scene in the reaction, finds the same scene in the video Plex is playing, and jumps Plex there. Then it checks again.
- **It keeps up.** Turn on **Keep in sync by itself** and Plex waits when the reactor pauses to talk, then carries on with them. If the reactor skips or rewinds, Plex follows.
- **It sets itself up.** The app looks for the reactor, the chat and the movie in the picture and places the boxes for you.
- **A live chat over anything.** Watch a Vimeo stream full screen and the Twitch or Kick chat floats on top, with its 7TV emotes. One monitor is enough, and no chat tab has to be open.
- **Record it.** Save the screen with the reactor and the chat, exactly as you see it, to watch again later.
- **A template for each reactor.** Save the boxes, the layout and the chat as "Juno on Vimeo" and get them back with one click.
- **Live streams and past videos** both work.

## What it is for

The app starts with a page of presets. Pick the one that fits:

| Preset | What you get |
| --- | --- |
| **Patreon and Plex** | The reactor and the chat from the reaction, over your own movie in Plex, in sync |
| **Vimeo and Plex, with live chat** | The reactor from a Vimeo stream over Plex, and the live chat from their Twitch or Kick |
| **Vimeo with live chat** | The stream full screen in your browser, with the live chat on top |
| **Reactor over any other video** | For Netflix, a browser or another player. You start both yourself, without the sync |
| **Live chat over anything** | A chat on top of a game, a movie or another stream |

Move things around, then press **Save as template**. It asks for the reactor and where you watch them, and from then on they are on the first page.

![The first page, with a saved reactor at the top and the presets below](docs/start.png)

## What you need

- Windows 10 or 11
- Your own access to the reaction
- For the two Plex presets: [Plex for Windows](https://www.plex.tv/media-server-downloads/?cat=plex+desktop), the desktop app, with your own copy of what you are watching

A graphics card is optional. It makes the cutout smoother.

## Get started

1. [Download the installer](https://github.com/DamianPaniagua/reaction-overlay/releases/latest) (`Reaction-Overlay-Setup`) and run it. The app is new and not signed, so Windows may warn you. Choose **More info**, then **Run anyway**.
2. Choose **Patreon and Plex**. Press **Connect Plex**, then close Plex completely and open it again. You only do this once.
3. Play the reaction in your browser and pick that window in the app.
4. Let the movie in the reaction play. The app finds the reactor, the chat and the movie, usually within half a minute. Drag a box if it is off, or press **Find the boxes** to try again.
5. Start the same episode in Plex and press **Sync now**.

![The app with the reaction on the left, your screen on the right, and panels for sources, settings, audio, sync and controls below](docs/app.png)

Only one monitor? See [below](#watching-with-one-monitor).

Arrange everything on the small copy of your screen, or press <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>E</kbd> and move things on the real one.

![Controls at the top of the real screen, with frames around the reactor and the chat](docs/arrange.jpg)

Right-click the reactor or the chat for sizes, corners and mirroring. The icon by the clock has the same quick controls while the app is out of the way.

## Live chat

Choose **Vimeo with live chat** and type the channel. A plain name is a Twitch channel. For Kick, or any other chat, paste the link. Then play your video full screen.

![A live chat with emotes on top of a full-screen video](docs/live-chat.jpg)

| Chat | How it is shown |
| --- | --- |
| Twitch | Drawn by the app, with the emotes of Twitch, 7TV, BetterTTV and FrankerFaceZ |
| Kick | Drawn by the app, with the emotes of Kick and 7TV |
| Vimeo, YouTube and others | The chat page itself, see-through. Those pages do not have 7TV. Use **Sign in to this chat** if it asks for that |

- You do not sign in for Twitch or Kick. The app only reads the chat, so to write something you still need their page.
- Is the stream behind the chat? **Wait for the stream** holds every message back for up to 90 seconds.
- It is the chat of this moment. For an older video, use the chat in the picture of the reaction.
- In the Plex presets you can switch too: select **Chat** and press **Use a live chat instead**.

## Watching with one monitor

A live chat over a video needs nothing special. For a reactor over Plex, one screen is enough if you open the reaction inside the app. Its window keeps playing while Plex covers it.

1. Paste the link under **Or open a link in this app** and press **Open link**.
2. Sign in to the site in the window that opens. If a Google sign-in is refused, use your email and password for that site.
3. Start the video and press **Fill the window**, under the small picture of the reaction.
4. Put Plex full screen, on top of everything. Do not close or minimize the reaction's window.
5. Press <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>S</kbd> to sync and <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>E</kbd> to move the reactor and the chat.

<details>
<summary><b>The link does not play in the app?</b></summary>

Then use Chrome. It normally stops drawing a window that is fully covered, and this switches that off:

1. Close Chrome completely.
2. Right-click a Chrome shortcut on your desktop and choose **Properties**.
3. Click at the very end of **Target**, after the last quote mark. Type a space and paste this:

   ```
   --disable-features=CalculateNativeWinOcclusion
   ```

4. Press OK, open Chrome with that shortcut and play the reaction in a window of its own.
5. Pick that window in the app. Plex may cover it now, but do not minimize it.
</details>

The same steps are in the app, in **Settings**, **One monitor**.

## Recording

Put your video full screen and press **Record**, or <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>R</kbd>. Press it again to stop, or pause with <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>R</kbd>. The app saves everything on that screen, with all sound of the PC, as a video in your Videos folder. It works in every preset. Closing the app also stops and saves, and after a crash or a power cut you keep what was recorded until then.

The small bar under the button shows the sound that comes in. If it stays empty, the app tells you.

Good quality takes about 4 GB an hour. Choose the quality and the folder in **Settings**, **Recording**. Your recordings are listed there too.

Anything else on that screen, such as a message that pops up, is recorded too. Keep your recordings for yourself: the reaction and the movie belong to the people who made them.

## Shortcuts

These work while your video or a game is full screen. Change any of them in **Settings**, **Shortcuts**.

| Keys | What it does |
| --- | --- |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>S</kbd> | Sync now |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>E</kbd> | Move and resize on the real screen |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>H</kbd> | Hide or show the overlay |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>R</kbd> | Start or stop recording |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>R</kbd> | Pause the recording, or go on |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>←</kbd> <kbd>→</kbd> | Fine-tune the sync by a quarter second |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>P</kbd> | Play or pause the reaction* |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>↑</kbd> <kbd>↓</kbd> | Reaction volume* |

\* When you open the reaction as a link inside the app.

## Good to know

- Get Plex within a few minutes of the reaction. The app searches up to 8 minutes either side.
- Browsers stop drawing a window that is fully covered. Keep it visible on a second monitor, or use the steps for [one monitor](#watching-with-one-monitor).
- You will hear the movie from both sides, so turn the reaction down a little. Plex has its own volume slider in the app.
- In **Patreon and Plex** the chat is lifted from the video. If the reactor covers it on their stream, it is covered for you too.
- For the closest sync, set Plex to play at Original quality.

<details>
<summary><b>Something not working?</b></summary>

- **Plex does not connect.** Close Plex completely, including from the tray, and open it again. It has to be the Plex for Windows app, not Plex in a browser.
- **It cannot find the scene.** Check that Plex has the same episode and that the Movie box fits the movie in the reaction.
- **The overlay is not on top of Plex.** Open Settings and choose the screen Plex plays on.
- **The live chat stays empty.** Twitch and Kick only send new messages, so it fills when people write. Check the name next to **Change**.
- **Emotes are missing.** One of the emote services may be down. The app says so under the name of the chat and tries again.
- **A link will not play or sign in.** Play it in your browser and pick that window instead.
- **You closed the reaction window.** Open the same page again and the app picks it up by itself.

Still stuck? Open Settings, press **Copy details**, and [open an issue](https://github.com/DamianPaniagua/reaction-overlay/issues/new/choose).
</details>

<details>
<summary><b>How the sync works</b></summary>

The app makes tiny grey copies of the movie inside the reaction, 64 by 36 pixels each. It then reads the same tiny copies from the file Plex is playing, a few minutes either side of where you are, and slides one along the other until they agree. That gives the gap between the two, usually to within a few hundredths of a second.

Plex for Windows plays video with [mpv](https://mpv.io), which has a control channel. **Connect Plex** turns it on by adding one line to Plex's `mpv.conf`. The app uses it to jump to the exact frame, and closes the last bit by playing very slightly faster or slower. Your picture and sound in Plex always stay together.

With **Keep in sync by itself** on, it compares the two pictures on your screen every 5 seconds, which costs next to nothing. It only reads the file again when they differ, and now and then to be sure. **Disconnect Plex** in Settings removes the line.
</details>

## Privacy

Everything happens on your PC. The app does not upload the reaction, the movie or your account details, and there is no tracking. It saves video only when you press **Record**, on your own PC. It goes online for the pages you open, the live chat you pick and its emotes (from Twitch, Kick, 7TV, BetterTTV and FrankerFaceZ), your own Plex server, one download of FFmpeg the first time you sync, and GitHub, at the start and once a day, to see if there is a new version. You can turn that off in **Settings**, **Help**.

Uninstalling takes the app's line out of Plex's settings and asks if your templates should go too.

It does not unlock anything either. You need your own access to the reaction and your own copy of the movie, so please keep supporting the creators you watch.

## What is next

- Keeping a reactor in sync with movies on streaming sites, as far as those sites allow it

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
| `npm test` | Checks the sync, the chats, recording, the settings and the Plex connection |
| `npm run smoke` | Starts the real app and checks each part |
| `npm run lint` | Checks the code style. `npm run format` fixes it |
| `npm run dist` | Makes the installer, on Windows |

GitHub builds every download from the code you see here. From 1.1.0 on you can check that with the [GitHub CLI](https://cli.github.com): `gh attestation verify <file> --repo DamianPaniagua/reaction-overlay`.

The main program is in `src`, one file for each job, and starts in `src/main.js`. The two pages are in `src/ui`: `control.js` is the app window, `overlay.js` is what floats over your video, and `sync.js` decides what to move.

## Credits

The cutout uses [Robust Video Matting](https://github.com/PeterL1n/RobustVideoMatting) and [ONNX Runtime](https://github.com/microsoft/onnxruntime). The boxes are found with [YuNet](https://github.com/opencv/opencv_zoo) and [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR). The video reader is [FFmpeg](https://ffmpeg.org). See [THIRD_PARTY.md](THIRD_PARTY.md) for all licenses.

In the pictures, the film is [Big Buck Bunny](https://peach.blender.org), © Blender Foundation, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The reactor, the chat and its emotes are made up. Juno is a drawing, so the cutout was made by hand.

Released under the [GPL-3.0](LICENSE). Not connected with or endorsed by Plex, Patreon, Vimeo, Twitch, Kick, YouTube or 7TV.
