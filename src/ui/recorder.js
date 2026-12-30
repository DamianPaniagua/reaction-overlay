// The hidden page that records. Sends the video to the main program piece by piece, so a crash loses little.
const KINDS = [
  ['mp4', 'video/mp4;codecs=avc1.640033,mp4a.40.2'],
  ['mp4', 'video/mp4;codecs=avc1.640033,opus'],
  ['webm', 'video/webm;codecs=vp9,opus'],
  ['webm', 'video/webm'],
];
let recorder = null;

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
    const ask = audio => ({
      audio,
      video: { height: { max: height }, frameRate: { ideal: fps, max: fps }, cursor: 'never' },
    });
    // The sound as it is, without the clean-up that is meant for calls.
    const plain = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    // A PC without speakers offers no sound at all. Then the picture alone is better than nothing.
    const stream = await navigator.mediaDevices
      .getDisplayMedia(ask(plain))
      .catch(() => navigator.mediaDevices.getDisplayMedia(ask(false)));
    await firstPicture(stream);
    const [ending, mimeType] = KINDS.find(([, type]) => MediaRecorder.isTypeSupported(type));
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: rate, audioBitsPerSecond: 192000 });
    let sending = Promise.resolve();
    recorder.ondataavailable = ({ data }) => {
      if (data.size)
        sending = sending.then(async () => ro.call('recorded', { data: await data.arrayBuffer(), ending }));
    };
    recorder.onstop = async () => {
      for (const track of stream.getTracks()) track.stop();
      await sending;
      ro.call('recordingEnded');
    };
    recorder.onerror = e => ro.call('note', 'The recording had a problem: ' + e.error?.message);
    stream.getVideoTracks()[0].onended = stop; // the screen was unplugged
    const started = new Promise(r => (recorder.onstart = r));
    recorder.start(1000);
    await started;
    return { since: Date.now(), sound: stream.getAudioTracks().length > 0 };
  } catch (e) {
    return { error: e.message || e.name };
  }
};
function stop() {
  if (recorder?.state === 'recording') recorder.stop();
}
ro.on('stopRecording', stop);
