'use strict';
// Reads the chat of a Twitch channel, without signing in. Twitch calls that a guest, and allows it.
const { EventEmitter } = require('events');
const { Socket } = require('./socket');

const SERVER = 'wss://irc-ws.chat.twitch.tv:443';
const PICTURE = id => `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/2.0`;
const STILL = id => `https://static-cdn.jtvnw.net/emoticons/v2/${id}/static/dark/2.0`;
const ACTION = '\u0001ACTION ';
const JOINED = 12; // seconds in which a channel that exists has answered

const SIGNS = { ':': ';', s: ' ', r: '', n: '', '\\': '\\' };
const unescape = v => v.replace(/\\(.?)/g, (_all, c) => SIGNS[c] ?? c);

// "@a=1;b=2 :nick!user@host COMMAND #channel :text" -> { tags, nick, command, channel, text }
function parseLine(line) {
  const [, rawTags = '', nick = '', command, params = ''] =
    /^(?:@(\S+) )?(?::([^\s!]+)\S* )?(\S+) ?(.*)$/.exec(line) || [];
  const tags = {};
  for (const pair of rawTags.split(';').filter(Boolean)) {
    const at = pair.indexOf('=');
    tags[at < 0 ? pair : pair.slice(0, at)] = at < 0 ? '' : unescape(pair.slice(at + 1));
  }
  const colon = params.startsWith(':') ? 0 : params.indexOf(' :') + 1 || -1;
  const text = colon < 0 ? '' : params.slice(colon + 1);
  const channel = /#(\S+)/.exec(colon < 0 ? params : params.slice(0, colon))?.[1] || '';
  return { tags, nick, command, channel, text };
}

// Twitch tells where its own emotes are: "25:0-4,12-16/1902:6-10", counted in whole characters.
function splitEmotes(text, emotes) {
  const chars = [...text];
  const spots = [];
  for (const part of (emotes || '').split('/')) {
    const [id, ranges = ''] = part.split(':');
    for (const range of ranges.split(',')) {
      const [from, to] = range.split('-').map(Number);
      if (id && to >= from && to < chars.length) spots.push({ id, from, to });
    }
  }
  spots.sort((a, b) => a.from - b.from);
  const parts = [];
  let at = 0;
  for (const { id, from, to } of spots) {
    if (from < at) continue;
    if (from > at) parts.push(chars.slice(at, from).join(''));
    parts.push({ name: chars.slice(from, to + 1).join(''), url: PICTURE(id), still: STILL(id) });
    at = to + 1;
  }
  if (at < chars.length) parts.push(chars.slice(at).join(''));
  return parts;
}

// Emits 'joined' ({ id }), 'message', 'remove' ({ id } or { user } or {} for all), 'lost' and 'missing'.
class TwitchChat extends EventEmitter {
  constructor(name, { server = SERVER, unit } = {}) {
    super();
    this.name = name;
    this.unit = unit || 1000;
    this.socket = new Socket(server, { hello: 'PING :reaction-overlay', unit });
    this.socket.on('open', () => {
      this.socket.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      this.socket.send('NICK justinfan' + (10000 + Math.floor(Math.random() * 80000)));
      this.socket.send('JOIN #' + name);
      clearTimeout(this.waiting);
      this.waiting = setTimeout(() => this.emit('missing'), JOINED * this.unit);
    });
    this.socket.on('text', text =>
      text
        .split('\r\n')
        .filter(Boolean)
        .forEach(l => this.line(l)),
    );
    this.socket.on('lost', () => this.emit('lost'));
  }
  start() {
    this.socket.start();
  }
  stop() {
    clearTimeout(this.waiting);
    this.removeAllListeners();
    this.socket.stop();
  }
  line(line) {
    const { tags, nick, command, text } = parseLine(line);
    if (command === 'PING') this.socket.send('PONG :' + text);
    else if (command === 'RECONNECT') this.socket.again();
    else if (command === 'ROOMSTATE' && tags['room-id']) {
      clearTimeout(this.waiting);
      this.emit('joined', { id: tags['room-id'] });
    } else if (command === 'PRIVMSG') this.say(tags, nick, text);
    else if (command === 'USERNOTICE') {
      // A subscription, a raid and so on. What the viewer wrote with it, if anything, comes after it.
      const note = tags['system-msg'];
      if (note) this.emit('message', { id: 'n' + tags.id, user: nick, note });
      if (text) this.say(tags, tags.login || nick, text);
    } else if (command === 'CLEARMSG') this.emit('remove', { id: tags['target-msg-id'] });
    else if (command === 'CLEARCHAT') this.emit('remove', text ? { user: text } : {});
  }
  say(tags, nick, raw) {
    const action = raw.startsWith(ACTION); // written with /me
    const text = action ? raw.slice(ACTION.length).replace(/.$/, '') : raw;
    this.emit('message', {
      id: tags.id,
      user: nick,
      name: tags['display-name'] || nick,
      color: tags.color || '',
      action,
      parts: splitEmotes(text, tags.emotes),
    });
  }
}
module.exports = { TwitchChat, parseLine, splitEmotes };
