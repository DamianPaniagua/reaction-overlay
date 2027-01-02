'use strict';
// The live chats, against stand-ins that answer the way Twitch, Kick and 7TV do.
const test = require('node:test');
const assert = require('node:assert/strict');
const { TwitchChat, parseLine, splitEmotes } = require('../src/chat-twitch');
const { KickChat, findServer } = require('../src/chat-kick');
const { loadEmotes, withEmotes, mayLoad } = require('../src/emotes');
const { socketServer } = require('./servers');

const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(ready, ms = 3000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(5)) if (ready()) return true;
  return false;
}
function listen(chat) {
  const got = [];
  for (const name of ['joined', 'message', 'remove', 'lost', 'missing', 'broken'])
    chat.on(name, value => got.push([name, value]));
  return { got, of: name => got.filter(([n]) => n === name).map(([, v]) => v) };
}

test('reads a Twitch line', () => {
  const line =
    '@badge-info=;color=#1E90FF;display-name=Max\\sP;emotes=25:0-4,12-16;id=abc;room-id=1 :max!max@max.tmi.twitch.tv PRIVMSG #juno :Kappa hello Kappa : yes';
  const { tags, nick, command, channel, text } = parseLine(line);
  assert.deepEqual(
    [tags['display-name'], nick, command, channel, text],
    ['Max P', 'max', 'PRIVMSG', 'juno', 'Kappa hello Kappa : yes'],
  );
  assert.deepEqual(
    splitEmotes(text, tags.emotes).map(p => p.name || p),
    ['Kappa', ' hello ', 'Kappa', ' : yes'],
  );
  assert.equal(parseLine('PING :tmi.twitch.tv').text, 'tmi.twitch.tv');
  assert.deepEqual(parseLine(':tmi.twitch.tv CLEARCHAT #juno').channel, 'juno');
  // Twitch counts whole characters, so an emoji in front must not shift the emote.
  assert.deepEqual(
    splitEmotes('😀 Kappa', '25:2-6').map(p => p.name || p),
    ['😀 ', 'Kappa'],
  );
  assert.deepEqual(splitEmotes('short', '25:0-40'), ['short']);
});

test('joins a Twitch channel, and joins again after the connection dropped', async () => {
  const said = [];
  const server = await socketServer({
    heard: (text, say) => {
      said.push(text);
      if (text.startsWith('JOIN')) {
        say('@room-id=42;slow=0 :tmi.twitch.tv ROOMSTATE #juno\r\n');
        say('PING :tmi.twitch.tv\r\n@id=1;color= :ana!ana@x PRIVMSG #juno :hi\r\n');
      }
    },
  });
  const chat = new TwitchChat('juno', { server: server.url, unit: 20 });
  const { of } = listen(chat);
  chat.start();
  assert.ok(await until(() => of('message').length === 1));
  assert.deepEqual(of('joined'), [{ id: '42' }]);
  assert.ok(
    said.some(s => /^NICK justinfan\d+$/.test(s)),
    'joins as a guest',
  );
  assert.ok(await until(() => said.includes('PONG :tmi.twitch.tv')));
  server.say('@id=2 :ana!ana@x PRIVMSG #juno :\u0001ACTION waves\u0001\r\n');
  server.say(
    '@id=3;msg-id=sub;login=bo;system-msg=Bo\\ssubscribed. :tmi.twitch.tv USERNOTICE #juno :love it\r\n',
  );
  server.say('@target-msg-id=1 :tmi.twitch.tv CLEARMSG #juno :hi\r\n:tmi.twitch.tv CLEARCHAT #juno :ana\r\n');
  server.say(':tmi.twitch.tv CLEARCHAT #juno\r\n');
  assert.ok(await until(() => of('remove').length === 3));
  const [, wave, note, love] = of('message');
  assert.deepEqual([wave.action, wave.parts], [true, ['waves']]);
  assert.equal(note.note, 'Bo subscribed.');
  assert.deepEqual([love.user, love.parts], ['bo', ['love it']]);
  assert.deepEqual(of('remove'), [{ id: '1' }, { user: 'ana' }, {}]);
  server.drop();
  assert.ok(await until(() => of('joined').length === 2), 'came back');
  assert.equal(of('lost').length, 1);
  assert.equal(of('missing').length, 0);
  chat.stop();
  server.close();
});
test('notices a connection that went silent', async () => {
  let opened = 0;
  const server = await socketServer({ opened: () => opened++ });
  const chat = new TwitchChat('juno', { server: server.url, unit: 2 });
  listen(chat);
  chat.start();
  assert.ok(await until(() => opened >= 2));
  chat.stop();
  const now = opened;
  await wait(300);
  assert.equal(opened, now, 'stays away after stop');
  server.close();
});
test('says when a Twitch channel does not exist', async () => {
  const server = await socketServer();
  const chat = new TwitchChat('nobody', { server: server.url, unit: 10 });
  const { of } = listen(chat);
  chat.start();
  assert.ok(await until(() => of('missing').length === 1));
  chat.stop();
  server.close();
});

const wrapped = (event, data) =>
  JSON.stringify({ event, data: JSON.stringify(data), channel: 'chatrooms.7.v2' });
test('reads a Kick chat with its emotes and removals', async () => {
  const server = await socketServer({
    opened: say => say(wrapped('pusher:connection_established', { socket_id: '1.1' })),
    heard: (text, say) => {
      const { event, data } = JSON.parse(text);
      if (event === 'pusher:subscribe' && data.channel === 'chatrooms.7.v2')
        say(wrapped('pusher_internal:subscription_succeeded', {}));
    },
  });
  const chat = new KickChat('juno', {
    server: async () => server.url,
    find: async () => ({ room: 7, user: 9 }),
    unit: 20,
  });
  const { of } = listen(chat);
  chat.start();
  assert.ok(await until(() => of('joined').length));
  assert.deepEqual(of('joined'), [{ id: 9 }], '7TV knows a Kick channel by its user');
  const sender = { username: 'Ana', identity: { color: '#75FD46' } };
  server.say(
    wrapped('App\\Events\\ChatMessageEvent', { id: 'a', content: 'so [emote:37226:KEKW] good', sender }),
  );
  server.say(wrapped('App\\Events\\ChatMessageEvent', { id: 'b' })); // not a message
  server.say('not json');
  server.say(wrapped('App\\Events\\MessageDeletedEvent', { id: 'x', message: { id: 'a' } }));
  server.say(wrapped('App\\Events\\UserBannedEvent', { user: { username: 'Ana' } }));
  server.say(wrapped('App\\Events\\ChatroomClearEvent', {}));
  assert.ok(await until(() => of('remove').length === 3));
  assert.equal(of('message').length, 1);
  const [{ name, color, parts }] = of('message');
  assert.deepEqual([name, color], ['Ana', '#75FD46']);
  assert.deepEqual(
    parts.map(p => p.url || p),
    ['so ', 'https://files.kick.com/emotes/37226/fullsize', ' good'],
  );
  assert.deepEqual(of('remove'), [{ id: 'a' }, { user: 'Ana' }, {}]);
  chat.stop();
  server.close();
});
test('asks Kick for the key of today, and only uses one that looks like a key', async () => {
  const answers =
    body =>
    async (_url, { method, body: sent }) => {
      const { client, capabilities } = JSON.parse(sent);
      assert.deepEqual([method, client.type], ['POST', 'web']);
      assert.deepEqual(capabilities.accepted_providers, [{ provider: 'pusher' }]);
      return { json: async () => body };
    };
  const host = async body => new URL(await findServer(answers(body))).host;
  const key = 'abcdef0123456789abcd';
  const found = await findServer(
    answers({
      data: { connections: [{ provider: 'pusher', credentials: { app_key: key, cluster: 'eu' } }] },
    }),
  );
  assert.match(found, /^wss:\/\/ws-eu\.pusher\.com\/app\/abcdef/);
  assert.equal(await host({ app_key: key, cluster: 'eu.example.com/' }), 'ws-us2.pusher.com');
  assert.equal(await host(null), 'ws-us2.pusher.com');
  const offline = await findServer(async () => {
    throw new Error('offline');
  });
  assert.match(offline, /^wss:\/\/ws-us2\.pusher\.com\/app\/\w+\?/);
});
test('tells a missing Kick channel from a Kick that changed', async () => {
  for (const [find, outcome] of [
    [async () => null, 'missing'],
    [async () => undefined, 'broken'],
    [
      async () => {
        throw new Error('blocked');
      },
      'broken',
    ],
  ]) {
    const chat = new KickChat('juno', { find });
    const { of } = listen(chat);
    await chat.start();
    assert.equal(of(outcome).length, 1, outcome);
    chat.stop();
  }
});

const seven = (name, { flags = 0, over = 0, animated = false } = {}) => ({
  name,
  flags,
  data: {
    animated,
    flags: over,
    host: { url: '//cdn.7tv.app/emote/' + name, files: [{ name: '2x.webp', width: 96, height: 64 }] },
  },
});
test('finds the emotes of a channel, and lives with a service that is down', async () => {
  const answers = {
    'https://7tv.io/v3/emote-sets/global': { emotes: [seven('RainTime', { over: 256 }), seven('EZ')] },
    'https://7tv.io/v3/users/twitch/42': {
      emote_set: { emotes: [seven('GAMBA', { animated: true }), seven('hat', { flags: 1 })] },
    },
    'https://api.betterttv.net/3/cached/emotes/global': [
      { id: 'b1', code: 'EZ' },
      { id: 'b2', code: ':tf:' },
    ],
    'https://api.betterttv.net/3/cached/users/twitch/42': {
      channelEmotes: [{ id: 'b3', code: 'junoHi' }],
      sharedEmotes: [],
    },
  };
  const fetch = async url => {
    if (/frankerfacez/.test(url)) throw new Error('down');
    return url in answers
      ? { ok: true, status: 200, json: async () => answers[url] }
      : { ok: false, status: 404 };
  };
  const { words, count7tv, failed } = await loadEmotes({ kind: 'twitch', id: 42 }, fetch);
  assert.deepEqual(failed, ['FrankerFaceZ']);
  assert.equal(count7tv, 4);
  assert.equal(words.get('EZ').url, 'https://cdn.7tv.app/emote/EZ/2x.webp');
  assert.equal(words.get('GAMBA').ratio, 1.5);
  assert.equal(words.get('GAMBA').still, 'https://cdn.7tv.app/emote/GAMBA/2x_static.webp');
  assert.ok(words.get('RainTime').over && words.get('hat').over && !words.get('EZ').over);
  const own = { name: 'Kappa', url: 'x' };
  assert.deepEqual(
    withEmotes(['so GAMBA  hat ok ', own, ' constructor EZ'], words).map(p => p.name || p),
    ['so ', 'GAMBA', '  ', 'hat', ' ok ', 'Kappa', ' constructor ', 'EZ'],
  );
  assert.ok([...words.values()].every(e => mayLoad(e.url)));
  // A channel without any is not a failure.
  const none = await loadEmotes({ kind: 'kick', id: 1 }, async () => ({ ok: false, status: 404 }));
  assert.deepEqual([none.words.size, none.failed], [0, []]);
});
test('only gets pictures from the emote services', () => {
  for (const url of [
    'https://example.com/a.png',
    'http://cdn.7tv.app/a',
    'https://cdn.7tv.app.evil.com/a',
    'file:///c:/x',
    'nonsense',
  ])
    assert.ok(!mayLoad(url), url);
});
