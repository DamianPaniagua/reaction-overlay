# Changelog

## 1.3.0

More ways to watch: a live chat over any video, a page of presets to start from, and a template for each reactor. What you had set up is kept, and now shows as a template.

**New**

- **Live chat from Twitch and Kick, with 7TV emotes**, on top of any full-screen video. One monitor is enough and no chat tab has to be open. BetterTTV and FrankerFaceZ emotes come along on Twitch
- **Any other chat as its own page**, such as the one of a Vimeo event or a YouTube stream
- **Presets** for Patreon and Plex, Vimeo and Plex, Vimeo with live chat, a reactor over any other video, and a live chat over anything. The app only shows what a preset needs
- **Templates.** Save the boxes, layout, look and chat for a reactor on a platform, and pick them on the first page
- The chat can wait for a stream that is behind it, up to 90 seconds
- Recording can be paused, with the button or <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>R</kbd>
- A sound meter while recording, and a message when no sound comes in
- Your recordings in **Settings**, **Recording**, to play, find or delete

**Fixed**

- The picture of a recording could stop for good while the sound went on, when the size of the screen changed for example
- A recording could lose its sound when Windows switched to other speakers or headphones
- The PC could go to sleep during a recording

## 1.2.1

Fixes for 1.2.0, and much less work for your PC in a few situations.

**Fixed**

- **The sync check every 5 seconds** did not work when Plex was seen before its video could be read, which is the usual order. It fell back to once a minute
- The next episode in Plex is now synced by itself within seconds, instead of up to a minute later
- A recording could be lost, with the button stuck on Saving, when the PC was too busy to finish the one before it
- A recording that was cut off by a crash or a power cut is now saved at the next start
- A recording can always be stopped with the button, also after the reaction was closed
- **Undo** after finding the boxes no longer changes another setup
- The boxes are looked for again when the video starts to fill the window

**Better**

- When the movie cannot be found, because the reactor shows something else for example, the app reads far less of your video while it looks
- Finding the boxes no longer makes the reactor and the chat stutter
- Newer Electron, the browser engine inside the app (45.8.3)

## 1.2.0

The app finds the boxes itself, can record what you watch, and keeps in sync much more closely. Your setups and settings stay.

**New**

- **It finds the reactor, the chat and the movie by itself.** Open a reaction, let the movie play, and the boxes are placed for you, usually within half a minute. Everything happens on your PC
- **Record** saves the movie with the reactor and the chat, exactly as you see it, as a video to watch again. <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>R</kbd> starts and stops it
- Clear steps for watching with one monitor, in **Settings**, **One monitor**

**Better**

- Keep in sync by itself now looks every 5 seconds instead of every minute, and reads much less of your video while doing it. The setting for how often to check is gone, because it is not needed anymore

**Fixed**

- When the reactor rewound, the app could think it was still in sync
- At the end of a video, the app kept reading the same part of the file over and over
- In a very calm scene, a check no longer turns into a search of the whole neighbourhood

## 1.1.0

Quicker syncing, less work for your PC, and fixes. Your setups and settings stay.

**New**

- The app tells you when a new version is out. You can turn that off in **Settings**, **Help**
- The window opens where you left it
- Uninstalling takes the app's line out of Plex's settings, and asks if your setups should go too

**Better**

- Looking for a scene again no longer reads the same part of your video again
- Nothing is cut out while the overlay is hidden, and the app slows its own previews down while Plex is in front
- Plex is captured far less once the app can read the file itself
- Website sign-ins in the built-in player are stored encrypted

**Fixed**

- Sync now tries again when the scene finder could not be downloaded or the video could not be read
- Closing Plex and opening it on the same episode no longer makes the sync worse
- A reaction window you closed and opened again is picked up by itself
- The overlay comes back after a graphics driver restart, a crash or your PC sleeping
- Switching to another reaction during a search no longer uses the old result
- A damaged settings file is kept as a copy, and settings are saved more safely

## 1.0.0

The first release.
