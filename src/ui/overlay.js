// The page on top of the movie: captures the reaction and draws the reactor and the chat.
import { live, video, stats, pace, encode } from './live.js';
import { Panel, PLAIN, PERSON, CHAT } from './panel.js';
import { Cutout } from './cutout.js';
import { LivePanel } from './live-panel.js';
import { showToFinder } from './box-link.js';
import { configure, onReaction } from './sync-link.js';
import { drawBar, dragging, setupArranging, showEditing } from './arrange.js';

const face = new Panel('face', redraw);
const chat = new Panel('chat', redraw);
const liveChat = new LivePanel();
const panels = [face, chat, liveChat];
const layout = () => panels.forEach(p => p.layout());

const cutout = new Cutout((frame, mask, crop) => {
  const { on, cut } = live.state.cfg.look.face;
  if (on && cut && live.stream && live.state.parts.face) face.draw(frame, PERSON, mask, crop);
});

/* ---- drawing ---- */
const visible = () => live.state && live.stream && !live.state.hidden;
function drawFace() {
  const { look, crop } = live.state.cfg;
  if (!look.face.on || !live.state.parts.face) return;
  if (look.face.cut && cutout.ready) cutout.cut(video, crop.face);
  else face.draw(video, PLAIN);
}
function drawChat() {
  const { on, cut } = live.state.cfg.look.chat;
  if (on && live.state.parts.chat) chat.draw(video, cut ? CHAT : PLAIN);
}

// Each new picture from the reaction.
let chatAt = 0;
let size = '';
function onFrame(now) {
  video.requestVideoFrameCallback(onFrame);
  if (!live.state || !live.stream || !video.videoWidth) return;
  stats.frames++;
  onReaction();
  showToFinder();
  const s = `${video.videoWidth} ${video.videoHeight}`;
  if (s !== size) {
    size = s;
    layout();
  }
  if (!visible()) return;
  drawFace();
  if (now - chatAt > 45) {
    chatAt = now;
    drawChat();
  }
}
video.requestVideoFrameCallback(onFrame);

// A paused stream sends no new pictures, so draw again when a setting changes.
function redraw() {
  if (!visible() || video.readyState < 2) return;
  drawChat();
  drawFace();
}

/* ---- the whole picture, for the app window ---- */
const small = new OffscreenCanvas(960, 540);
const smallContext = small.getContext('2d');
async function sendPicture() {
  if (live.preview && live.stream && video.readyState >= 2) {
    const height = Math.round((960 * video.videoHeight) / video.videoWidth);
    if (small.height !== height) small.height = height;
    smallContext.drawImage(video, 0, 0, 960, height);
    await ro.call('thumb', await encode(small, 'image/jpeg', 0.72));
  }
  setTimeout(sendPicture, live.view === 'screen' ? 1000 : pace(200));
}
sendPicture();

/* ---- capture ---- */
let wanted = false;
function stop() {
  wanted = false;
  for (const track of live.stream?.getTracks() || []) {
    track.onended = null;
    track.stop();
  }
  live.stream = null;
  video.srcObject = null;
  if (live.state) layout();
}
// Called by the main program, which answers with the window that was picked.
window.startCapture = async player => {
  stop();
  wanted = true;
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      audio: false,
      video: {
        width: { max: player ? 1920 : 2560 },
        height: { max: player ? 1080 : 1440 },
        frameRate: { ideal: 60, max: 60 },
        cursor: 'never',
      },
    });
    if (!wanted) return stream.getTracks().forEach(t => t.stop());
    live.stream = stream;
    stream.getVideoTracks()[0].onended = () => {
      live.stream = null;
      layout();
      if (wanted) ro.call('captureLost');
    };
    video.srcObject = stream;
    await video.play();
    cutout.reset();
    layout();
    configure();
    ro.call('captured');
  } catch (e) {
    ro.call('note', `Could not grab that picture (${e.message || e.name}). Pick the source again.`);
  }
};

/* ---- news from the main program ---- */
function onState(state) {
  if (dragging()) state.cfg.place = live.state.cfg.place;
  live.state = state;
  showEditing();
  drawBar();
  layout();
  redraw();
  configure();
}
ro.on('state', onState);
ro.on('play', play => {
  if (!live.state) return;
  live.state.play = play;
  drawBar();
});
ro.on('want', ({ view }) => {
  live.view = view;
  redraw();
});
ro.on('preview', level => (live.preview = level));
ro.on('chat', change => liveChat.chat.change(change));
ro.on('chatPicture', data => liveChat.chat.show(data));
ro.on('stop', stop);

const toast = document.querySelector('#toast');
let hiding;
ro.on('toast', text => {
  toast.textContent = text;
  toast.classList.add('on');
  clearTimeout(hiding);
  hiding = setTimeout(() => toast.classList.remove('on'), Math.max(1400, text.length * 55));
});

addEventListener('resize', () => live.state && layout());
setupArranging({ panels, redraw });
ro.call('state').then(onState);
