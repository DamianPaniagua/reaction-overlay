'use strict';
// Reads the chat of a Kick channel, the same way the Kick website does. Kick has no official way for this, so
// it may stop working one day. Then the app shows Kick's own chat page instead.
const { randomUUID } = require('crypto');
const { EventEmitter } = require('events');
const { Socket } = require('./socket');

const ASK = 'https://web.kick.com/api/v1/realtime/connection';
const LAST_KNOWN = { app_key: '34bf7a0ff419a2a775b9', cluster: 'us2' }; // in January 2027
const PICTURE = id => `https://files.kick.com/emotes/${id}/fullsize`;
const JOINED = 12; // seconds

// Kick writes its own emotes as [emote:37226:KEKW].
function splitEmotes(text) {
  const parts = [];
  let at = 0;
  for (const { index, 0: all, 1: id, 2: name } of text.matchAll(/\[emote:(\d+):([^\]]*)\]/g)) {
    if (index > at) parts.push(text.slice(at, index));
    parts.push({ name: name || 'emote', url: PICTURE(id) });
    at = index + all.length;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}
// Kick's chat runs at Pusher, under a key that Kick changes now and then. Its website asks for the one of today,
// and so does this. What comes back ends up in an address, so it has to look like a key.
function findKey(answer) {
  if (!answer || typeof answer !== 'object') return null;
  const { app_key: key, cluster } = answer;
  if (/^[a-z0-9]{10,64}$/i.test(key) && /^[a-z0-9-]{2,20}$/i.test(cluster)) return answer;
  return Object.values(answer).reduce((found, inner) => found || findKey(inner), null);
}
const address = ({ app_key: key, cluster }) =>
  `wss://ws-${cluster}.pusher.com/app/${key}?protocol=7&client=js&version=8.4.0&flash=false`;
async function findServer(fetch) {
  try {
    const answer = await fetch(ASK, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        client: { id: randomUUID(), type: 'web' },
        capabilities: { accepted_providers: [{ provider: 'pusher' }] },
      }),
      signal: AbortSignal.timeout(8000),
    });
    return address(findKey(await answer.json()) || LAST_KNOWN);
  } catch {
    return address(LAST_KNOWN);
  }
}
const read = data => {
  try {
    return typeof data === 'string' ? JSON.parse(data) : data || {};
  } catch {
    return {};
  }
};

// find(name) gives { room, user }, the numbers Kick knows the channel by, or null when there is none.
// server() gives the address of the chat.
// Emits the same as the Twitch chat, and 'broken' when Kick does not answer the way it used to.
class KickChat extends EventEmitter {
  constructor(name, { find, server, unit } = {}) {
    super();
    Object.assign(this, { name, find, server, unit: unit || 1000, stopped: false });
    this.socket = new Socket('', { hello: '{"event":"pusher:ping","data":{}}', unit });
    this.socket.on('text', text => this.heard(read(text)));
    this.socket.on('lost', () => this.emit('lost'));
  }
  async start() {
    const channel = await this.find(this.name).catch(() => undefined);
    if (this.stopped) return;
    if (channel === null) return this.emit('missing');
    if (!channel) return this.emit('broken');
    this.channel = channel;
    this.socket.url = await this.server();
    if (this.stopped) return;
    this.socket.start();
    this.waiting = setTimeout(() => this.emit('broken'), JOINED * this.unit);
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.waiting);
    this.removeAllListeners();
    this.socket.stop();
  }
  heard({ event = '', data }) {
    const d = read(data);
    if (event === 'pusher:connection_established')
      this.socket.send(
        JSON.stringify({
          event: 'pusher:subscribe',
          data: { auth: '', channel: `chatrooms.${this.channel.room}.v2` },
        }),
      );
    else if (event === 'pusher:ping') this.socket.send('{"event":"pusher:pong","data":{}}');
    else if (event === 'pusher:error' && d.code >= 4000 && d.code < 4100) this.emit('broken');
    else if (event === 'pusher_internal:subscription_succeeded') {
      clearTimeout(this.waiting);
      this.emit('joined', { id: this.channel.user });
    } else if (event.endsWith('ChatMessageEvent')) this.say(d);
    else if (event.endsWith('MessageDeletedEvent')) this.emit('remove', { id: d.message?.id });
    else if (event.endsWith('UserBannedEvent')) this.emit('remove', { user: d.user?.username });
    else if (event.endsWith('ChatroomClearEvent')) this.emit('remove', {});
  }
  say({ id, content, sender }) {
    if (!sender?.username || typeof content !== 'string') return;
    this.emit('message', {
      id,
      user: sender.username,
      name: sender.username,
      color: sender.identity?.color || '',
      parts: splitEmotes(content),
    });
  }
}
module.exports = { KickChat, findServer };
