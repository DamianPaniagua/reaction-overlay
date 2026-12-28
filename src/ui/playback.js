// Play, pause, seek and the two volume sliders.
import { $, $$, app, clock, icon, setSlider, showSlider, text } from './page.js';

const drive = (cmd, arg) => ro.call('drive', { cmd, arg });

$('#pp').onclick = () => drive('toggle');
$('#fill').onclick = () => drive('fill');
$('#show').onclick = () => ro.call('usePlayer');
for (const b of $$('[data-s]')) b.onclick = () => drive('seek', +b.dataset.s);

let settingVolume;
$('#vol').oninput = e => {
  showSlider(e.target);
  clearTimeout(settingVolume);
  settingVolume = setTimeout(() => drive('vol', +e.target.value), 60);
};
$('#pvol').oninput = e => {
  showSlider(e.target);
  ro.call('plexVol', +e.target.value);
};

function status(play) {
  if (!play) return 'Sign in if you need to, then start the video';
  if (play.err) return 'This site will not play here. Play it in your browser and pick that window.';
  return clock(play.t) + (play.d ? ' / ' + clock(play.d) : ', live');
}

export function drawPlayback(play) {
  const own = app.state.source?.kind === 'player'; // opened as a link, so the app can control it
  $('#transport').hidden = !own;
  $('#winhint').hidden = $('#volnote').hidden = own;
  setSlider($('#vol'), play ? play.vol : 1, Boolean(own && play));
  if (!own) return;
  const playing = Boolean(play && !play.paused);
  text($('#time'), status(play));
  for (const b of $$('#transport .icon-btn')) b.disabled = !play;
  icon($('#pp'), playing ? 'pause' : 'play');
  $('#pp').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('#fill').hidden = !play;
  text($('#fill'), play?.filled ? 'Back to the page' : 'Fill the window');
  $('#fill').classList.toggle('primary', Boolean(play && !play.filled));
}
