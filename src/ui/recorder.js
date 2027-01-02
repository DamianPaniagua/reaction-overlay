// The hidden page that records. Sends the video to the main program piece by piece, so a crash loses little.
import { Sound } from './recorder-sound.js';

// avc3, not avc1: with avc1 the picture stops for good when the encoder changes something on the way, for
// example because the size of the screen changed.
const KINDS = [
  ['mp4', 'video/mp4;codecs=avc3.640033,mp4a.40.2'],
  ['mp4', 'video/mp4;codecs=avc3.640033,opus'],
  ['webm', 'video/webm;codecs=vp9,opus'],
  ['webm', 'video/webm'],
];
let recorder = null;
let sound = null;

// The sound as it is, without the clean-up that is meant for calls.
const PLAIN = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
const capture = (video, audio) => navigator.mediaDevices.getDisplayMedia({ video, audio });

// Windows takes a moment to send the first picture.
async function firstPicture(stream) {
  const track = stream.getVideoTracks()[0].clone();
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
  const { value } = await Promise.race([reader.read(), new Promise(r => setTimeout(r, 3000, {}))]);
  value?.close();
  reader.cancel().catch(() => {});
  track.stop();
}

// Called by the main program, which answers with the screen Plex is on.
window.record = async ({ height, fps, rate }) => {
  try {
    const video = { height: { max: height }, frameRate: { ideal: fps, max: fps }, cursor: 'never' };
    // A PC without speakers offers no sound at all. Then the picture alone is better than nothing.
    const stream = await capture(video, PLAIN).catch(() => capture(video, false));
    const [picture] = stream.getVideoTracks();
    sound = await Sound.start(() => ro.call('recordSound'));
    sound.use(stream.getAudioTracks()[0]);
    await firstPicture(stream);

    const [ending, mimeType] = KINDS.find(([, type]) => MediaRecorder.isTypeSupported(type));
    recorder = new MediaRecorder(new MediaStream([picture, sound.track]), {
      mimeType,
      videoBitsPerSecond: rate,
      audioBitsPerSecond: 192000,
    });
    let sending = Promise.resolve();
    recorder.ondataavailable = ({ data }) => {
      if (data.size)
        sending = sending.then(async () => ro.call('recorded', { data: await data.arrayBuffer(), ending }));
    };
    let problem = '';
    recorder.onerror = e => (problem = e.error?.message || 'unknown');
    recorder.onstop = async () => {
      picture.stop();
      sound.stop();
      await sending;
      ro.call('recordingEnded', { problem });
    };
    picture.onended = stop; // the screen was unplugged
    const started = new Promise(r => (recorder.onstart = r));
    recorder.start(1000);
    await started;
    return { since: Date.now(), sound: sound.has };
  } catch (e) {
    return { error: e.message || e.name };
  }
};
// Called when the sound goes to other speakers now. Only the sound is taken, the picture goes on as it was.
window.newSound = async () => {
  try {
    const stream = await capture(true, PLAIN);
    for (const track of stream.getVideoTracks()) track.stop();
    sound.use(stream.getAudioTracks()[0]);
    return sound.has;
  } catch {
    return false;
  }
};

function stop() {
  if (recorder && recorder.state !== 'inactive') recorder.stop();
}
ro.on('stopRecording', stop);
ro.on('pauseRecording', paused => {
  if (paused && recorder?.state === 'recording') recorder.pause();
  else if (!paused && recorder?.state === 'paused') recorder.resume();
});
