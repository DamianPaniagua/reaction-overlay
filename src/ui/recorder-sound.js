// The sound of a recording. It goes through a mixer of our own, so the recording always has a sound track that
// keeps running: also while nothing plays, and when the sound moves to other speakers.
const TELL = 250; // milliseconds between two levels for the app window
const LOOK = 3000; // for other speakers

export class Sound {
  static async start(lost) {
    const sound = new Sound(lost);
    await sound.run();
    return sound;
  }
  constructor(lost) {
    this.lost = lost;
    this.mixer = new AudioContext();
    this.out = this.mixer.createMediaStreamDestination();
    this.meter = this.mixer.createAnalyser();
    this.meter.fftSize = 2048;
    this.meter.connect(this.out);
    this.track = this.out.stream.getAudioTracks()[0];
    this.source = null;
  }
  // A PC without speakers has no clock for the sound, and then the mixer stands still. It can use its own.
  async run() {
    await Promise.race([this.mixer.resume(), new Promise(r => setTimeout(r, 1000))]);
    let before = this.mixer.currentTime;
    await new Promise(r => setTimeout(r, 300));
    if (this.mixer.currentTime === before) await this.ownClock();
    this.speakers = await speakers();
    const samples = new Float32Array(this.meter.fftSize);
    this.telling = setInterval(() => {
      this.meter.getFloatTimeDomainData(samples);
      ro.call(
        'recordLevel',
        samples.reduce((most, s) => Math.max(most, Math.abs(s)), 0),
      );
    }, TELL);
    this.looking = setInterval(async () => {
      const now = await speakers();
      const still = this.mixer.currentTime === before;
      before = this.mixer.currentTime;
      if (still) await this.ownClock();
      if (now === this.speakers) return;
      this.speakers = now;
      this.lost();
    }, LOOK);
  }
  ownClock() {
    return this.mixer
      .setSinkId({ type: 'none' })
      .then(() => this.mixer.resume())
      .catch(() => {});
  }
  get has() {
    return Boolean(this.source);
  }
  use(track) {
    if (!track) return;
    const old = this.source;
    const source = this.mixer.createMediaStreamSource(new MediaStream([track]));
    source.connect(this.meter);
    this.source = source;
    if (old) {
      old.disconnect();
      for (const t of old.mediaStream.getTracks()) {
        t.onended = null;
        t.stop();
      }
    }
    track.onended = () => {
      if (this.source === source) this.lost();
    };
  }
  stop() {
    clearInterval(this.telling);
    clearInterval(this.looking);
    for (const t of this.source?.mediaStream.getTracks() || []) {
      t.onended = null;
      t.stop();
    }
    this.mixer.close();
  }
}
// What Windows plays on now. Another text means other speakers.
async function speakers() {
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const now = all.find(d => d.kind === 'audiooutput' && d.deviceId === 'default');
  return now ? now.groupId + now.label : '';
}
