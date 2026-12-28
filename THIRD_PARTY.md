# Third-party software

| What | Used for | License |
| --- | --- | --- |
| [Robust Video Matting](https://github.com/PeterL1n/RobustVideoMatting) (`src/ui/models/matte.onnx`) | Cutting out the reactor. The input size is fixed and some channels are padded with zeros so it runs correctly on graphics cards. The results are the same. | GPL-3.0 |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | Running the cutout | MIT, see `licenses/onnxruntime.txt` and `licenses/onnxruntime-third-party.txt` |
| [Electron](https://github.com/electron/electron) | The app itself | MIT, see `LICENSE.electron.txt` and `LICENSES.chromium.html` in the app's folder |
| [FFmpeg](https://ffmpeg.org), [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) build, downloaded on the first sync | Reading the video Plex is playing | GPL |
| [Inter](https://github.com/rsms/inter) | The typeface | OFL-1.1, see `src/ui/fonts/OFL.txt` |
| [Big Buck Bunny](https://peach.blender.org), © Blender Foundation | Pictures in the README only | CC BY 3.0 |
