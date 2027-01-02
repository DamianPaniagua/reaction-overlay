'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PRESETS, parseChat, platformOf } = require('../src/presets');
const { Settings } = require('../src/settings');

test('a chat can be given in many ways', () => {
  for (const [typed, kind, name] of [
    ['Juno', 'twitch', 'juno'],
    ['@juno_reacts', 'twitch', 'juno_reacts'],
    ['twitch.tv/Juno', 'twitch', 'juno'],
    ['https://www.twitch.tv/popout/juno/chat?popout=', 'twitch', 'juno'],
    ['https://www.twitch.tv/embed/juno/chat', 'twitch', 'juno'],
    ['https://kick.com/Juno', 'kick', 'juno'],
    ['https://kick.com/popout/juno/chat', 'kick', 'juno'],
    ['kick.com/juno/chatroom', 'kick', 'juno'],
  ])
    assert.deepEqual(parseChat(typed), { kind, name }, typed);
  for (const [typed, url] of [
    ['https://www.youtube.com/watch?v=abc123', 'https://www.youtube.com/live_chat?is_popout=1&v=abc123'],
    ['https://youtu.be/abc123', 'https://www.youtube.com/live_chat?is_popout=1&v=abc123'],
    ['https://youtube.com/live/abc123?x=1', 'https://www.youtube.com/live_chat?is_popout=1&v=abc123'],
    ['https://vimeo.com/event/1279263', 'https://vimeo.com/event/1279263/chat/'],
    ['https://vimeo.com/event/1279263/chat/', 'https://vimeo.com/event/1279263/chat/'],
    ['https://example.com/chat', 'https://example.com/chat'],
  ])
    assert.equal(parseChat(typed).url, url, typed);
  for (const typed of [
    '',
    '  ',
    'two words',
    'javascript:alert(1)',
    'file:///c:/x',
    'twitch.tv',
    'twitch.tv/directory',
  ])
    assert.equal(parseChat(typed), null, typed);
});
test('knows the platform of a link', () => {
  assert.equal(platformOf('https://www.patreon.com/posts/1'), 'Patreon');
  assert.equal(platformOf('player.vimeo.com/video/1'), 'Vimeo');
  assert.equal(platformOf('https://notvimeo.com/1'), '');
});

const open = () => Object.assign(new Settings(''), { save() {} });
test('the same reactor can have a template for each platform', () => {
  const s = open();
  s.keep();
  s.usePreset('vimeo-chat');
  assert.equal(s.cfg.chatFrom, 'live');
  s.patch({ chat: 'juno', place: { live: { x: 0.1, h: 0.4 } } });
  assert.deepEqual(s.newSetup({ reactor: 'Juno', platform: 'Vimeo' }), {});
  assert.ok(s.newSetup({ reactor: 'Juno', platform: 'Vimeo' }).error);
  s.usePreset('patreon-plex');
  s.newSetup({ reactor: 'Juno', platform: 'Patreon' });
  s.patch({ place: { face: { x: 0.5 } } });
  assert.deepEqual(
    s
      .list()
      .filter(t => t.reactor)
      .map(t => [t.name, t.platform, t.preset]),
    [
      ['Juno on Vimeo', 'Vimeo', 'vimeo-chat'],
      ['Juno on Patreon', 'Patreon', 'patreon-plex'],
    ],
  );
  s.useSetup('Juno on Vimeo');
  assert.deepEqual(
    [s.cfg.chat, s.cfg.place.live.x, s.cfg.place.live.h, s.cfg.preset],
    ['juno', 0.1, 0.4, 'vimeo-chat'],
  );
});
test('starting from a preset never changes a template', () => {
  const s = open();
  s.newSetup({ reactor: 'Juno', platform: 'Vimeo' });
  s.patch({ place: { face: { x: 0.5 } } });
  for (const { id } of PRESETS) {
    s.usePreset(id);
    s.patch({ place: { face: { x: 0.2 } } });
  }
  assert.equal(s.setups.get('Juno on Vimeo').place.face.x, 0.5);
  // A template that happens to be called like a preset is left alone too.
  s.newSetup({ reactor: PRESETS[3].title + '!' });
  assert.equal(s.cfg.reactor, PRESETS[3].title + '!');
  assert.equal(s.usePreset('nonsense'), false);
});
test('setups from before 1.3.0 become templates', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const file = path.join(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ro-presets-')), 's.json');
  fs.writeFileSync(
    file,
    '{"setup":"Juno","url":"https://patreon.com/x","crop":{"face":{"x":0.3}},"setups":{"Juno":{},"Max":{}}}',
  );
  const s = new Settings(file);
  s.load();
  assert.deepEqual(
    s.list().map(t => [t.reactor, t.platform]),
    [
      ['Juno', 'Patreon'],
      ['Max', ''],
    ],
  );
  assert.equal(s.cfg.crop.face.x, 0.3);
  assert.equal(s.cfg.preset, 'patreon-plex');
});
