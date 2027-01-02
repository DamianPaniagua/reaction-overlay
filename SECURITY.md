# Security

Only the [newest version](https://github.com/DamianPaniagua/reaction-overlay/releases/latest) gets fixes.

## Report a problem

Please do not describe a security problem in a public issue. Open the repository's **Security** tab and press **Report a vulnerability**. If you do not see that button, open an issue that only asks for a private way to get in touch.

Say which version you use, what happens and how to repeat it. This is a free project by one person, so an answer can take a few days.

## What the app can reach

- **The window you pick and the Plex window.** Pictures are used in memory and never sent. They are saved only while you record.
- **The screen your video is on and the PC's sound**, only while you record. The video goes to a folder you choose.
- **One line in Plex's `mpv.conf`.** It opens a control channel on your PC. Other programs you run could use that channel to control Plex too. **Disconnect Plex** in Settings and uninstalling both remove it.
- **The video Plex is playing**, read through your own Plex server.
- **The live chat you pick.** Twitch and Kick chats are only read, without signing in. Another chat is opened as a page that cannot reach the rest of the app.
- **The internet:** pages you open in the built-in player, the chat and its emotes (Twitch, Kick, 7TV, BetterTTV, FrankerFaceZ), one download of FFmpeg (checked against a fixed fingerprint) and GitHub to look for new versions.
