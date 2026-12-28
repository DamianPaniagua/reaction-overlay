# Helping out

Bug reports and ideas are as welcome as code. [Open an issue](https://github.com/DamianPaniagua/reaction-overlay/issues/new/choose) for either. For a sync problem, press **Copy details** in the app's settings and paste them in.

## Changing the code

Please open an issue first for anything big, so nobody works on something that will not fit.

1. Follow [Build it yourself](README.md#build-it-yourself). You need Windows to try the app with Plex. The tests also run on Linux.
2. Keep each file to one job, and use plain names and short comments that say why.
3. Run `npm run format`, `npm run lint` and `npm test`. On Windows, run `npm run smoke` too.
4. Add a test when you fix a bug, and a line to [CHANGELOG.md](CHANGELOG.md) when people will notice the change.
5. Open a pull request that says what changes for the person using the app. GitHub tests it on Windows.

Please use only pictures, videos and code you are allowed to share. For test films, [Big Buck Bunny](https://peach.blender.org) works well.

Your changes are released under the same license as the app, [GPL-3.0](LICENSE).

## Making a release

Set the version in `package.json` with `npm version <version> --no-git-tag-version`, describe it in `CHANGELOG.md`, then run the **Release** workflow on GitHub.
