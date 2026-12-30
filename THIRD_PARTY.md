# Third-party software

| What | Used for | License |
| --- | --- | --- |
| [Robust Video Matting](https://github.com/PeterL1n/RobustVideoMatting) (`src/ui/models/matte.onnx`) | Cutting out the reactor. The input size is fixed and some channels are padded with zeros so it runs correctly on graphics cards. The results are the same. | GPL-3.0 |
| [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) (`src/ui/models/faces.onnx`) | Finding the reactor | MIT, see `licenses/yunet.txt` |
| [PP-OCRv3 text detection](https://github.com/PaddlePaddle/PaddleOCR) (`src/ui/models/text.onnx`), converted by [RapidOCR](https://github.com/RapidAI/RapidOCR) | Finding the chat. It sees where text is, it does not read it. | Apache-2.0, see `licenses/paddleocr.txt` |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | Running the cutout and the box finder | MIT, see `licenses/onnxruntime.txt` and `licenses/onnxruntime-third-party.txt` |
| [Electron](https://github.com/electron/electron) | The app itself | MIT, see `LICENSE.electron.txt` and `LICENSES.chromium.html` in the app's folder |
| [FFmpeg](https://ffmpeg.org), [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) build, downloaded on the first sync | Reading the video Plex is playing | GPL |
| [Inter](https://github.com/rsms/inter) | The typeface | OFL-1.1, see `src/ui/fonts/OFL.txt` |
| [Big Buck Bunny](https://peach.blender.org), © Blender Foundation | Pictures in the README only | CC BY 3.0 |
