'use strict';
// Reads the chat of a Kick channel, the same way the Kick website does. Kick has no official way for this, so
// it may stop working one day. Then the app shows Kick's own chat page instead.
const { EventEmitter } = require('events');
const { Socket } = require('./socket');

const SERVER =
  'wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0&flash=false';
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
const read = data => {
  try {
    return typeof data === 'string' ? JSON.parse(data) : data || {};
  } catch {
    return {};
  }
};

// find(name) gives { room, user }, the numbers Kick knows the channel by, or null when there is none.
// Emits the same as the Twitch chat, and 'broken' when Kick does not answer the way it used to.
class KickChat extends EventEmitter {
  constructor(name, { find, server = SERVER, unit } = {}) {
    super();
    Object.assign(this, { name, find, unit: unit || 1000, stopped: false });
    this.socket = new Socket(server, { hello: '{"event":"pusher:ping","data":{}}', unit });
    this.socket.on('text', text => this.heard(read(text)));
    this.socket.on('lost', () => this.emit('lost'));
  }
  async start() {
    const channel = await this.find(this.name).catch(() => undefined);
    if (this.stopped) return;
    if (channel === null) return this.emit('missing');
    if (!channel) return this.emit('broken');
    this.channel = channel;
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
module.exports = { KickChat, splitEmotes };
