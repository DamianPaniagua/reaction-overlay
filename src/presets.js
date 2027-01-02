'use strict';
// What people watch with this app, and which parts of it each way of watching needs.

// reaction: a reactor is cut out of another window. plex: Plex plays the movie and is kept in sync.
// chat: 'picture' takes the chat out of the reaction's picture, 'live' reads it from the site itself.
const PRESETS = [
  {
    id: 'patreon-plex',
    title: 'Patreon and Plex',
    text: 'The reactor and the chat, lifted out of the reaction and put over your own movie in Plex.',
    platform: 'Patreon',
    reaction: true,
    plex: true,
    chat: 'picture',
  },
  {
    id: 'vimeo-plex',
    title: 'Vimeo and Plex, with live chat',
    text: 'The reactor from a Vimeo stream over Plex, and the live chat from their Twitch or Kick.',
    platform: 'Vimeo',
    reaction: true,
    plex: true,
    chat: 'live',
  },
  {
    id: 'vimeo-chat',
    title: 'Vimeo with live chat',
    text: 'Watch the stream full screen in your browser. The live chat goes on top, no second monitor needed.',
    platform: 'Vimeo',
    reaction: false,
    plex: false,
    chat: 'live',
  },
  {
    id: 'video',
    title: 'Reactor over any other video',
    text: 'For Netflix, a browser or another player. You start both yourself, without the sync.',
    platform: '',
    reaction: true,
    plex: false,
    chat: 'picture',
  },
  {
    id: 'chat',
    title: 'Live chat over anything',
    text: 'A Twitch, Kick, YouTube or Vimeo chat on top of a game, a movie or another stream.',
    platform: '',
    reaction: false,
    plex: false,
    chat: 'live',
  },
];
const preset = id => PRESETS.find(p => p.id === id) || PRESETS[0];

/* ---- links ---- */
function web(raw) {
  let text = String(raw || '').trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = 'https://' + text;
  try {
    const url = new URL(text);
    const real = ['http:', 'https:'].includes(url.protocol) && /\.|^localhost$/.test(url.hostname);
    return real ? url : null;
  } catch {
    return null;
  }
}
const on = (url, site) => url.hostname === site || url.hostname.endsWith('.' + site);

const PLATFORMS = ['Patreon', 'Vimeo', 'YouTube', 'Twitch', 'Kick'];
const SITES = {
  'patreon.com': 'Patreon',
  'vimeo.com': 'Vimeo',
  'youtube.com': 'YouTube',
  'youtu.be': 'YouTube',
  'twitch.tv': 'Twitch',
  'kick.com': 'Kick',
};
function platformOf(link) {
  const url = web(link);
  return (url && SITES[Object.keys(SITES).find(s => on(url, s))]) || '';
}

const CHANNEL = /^[a-z0-9_-]{2,30}$/i;
// Pages on Twitch and Kick that look like a channel in the address, but are not.
const NO_CHANNEL = ['videos', 'directory', 'settings', 'categories', 'browse', 'following', 'search'];
const first = (parts, skip) => parts.filter(p => !skip.includes(p.toLowerCase()))[0] || '';

// What someone typed for the chat: a channel on Twitch or Kick, or the page of any other chat.
// Gives { kind: 'twitch' or 'kick', name } or { kind: 'page', url, name }, or null when it is none of them.
function parseChat(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const bare = text.replace(/^@/, '');
  if (CHANNEL.test(bare)) return { kind: 'twitch', name: bare.toLowerCase() };
  const url = web(text);
  if (!url) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  for (const [site, kind, skip] of [
    ['twitch.tv', 'twitch', ['popout', 'embed', 'moderator', 'chat']],
    ['kick.com', 'kick', ['popout', 'chatroom', 'chat']],
  ])
    if (on(url, site)) {
      const name = first(parts, skip);
      return CHANNEL.test(name) && !NO_CHANNEL.includes(name.toLowerCase())
        ? { kind, name: name.toLowerCase() }
        : null;
    }
  if (on(url, 'youtube.com') || on(url, 'youtu.be')) {
    const id =
      url.searchParams.get('v') ||
      (on(url, 'youtu.be') ? parts[0] : /^(live|embed)$/.test(parts[0]) && parts[1]);
    if (id)
      return page(`https://www.youtube.com/live_chat?is_popout=1&v=${encodeURIComponent(id)}`, 'YouTube');
  }
  if (on(url, 'vimeo.com') && parts[0] === 'event' && /^\d+$/.test(parts[1]))
    return page(`https://vimeo.com/event/${parts[1]}/chat/`, 'Vimeo');
  return page(url.href, url.hostname.replace(/^www\./, ''));
}
const page = (url, name) => ({ kind: 'page', url, name });
// A link to a video or channel whose chat can be found from it.
const hasChat = raw => {
  const found = web(raw) && parseChat(raw);
  return Boolean(found && (found.kind !== 'page' || ['YouTube', 'Vimeo'].includes(found.name)));
};

module.exports = { PRESETS, PLATFORMS, preset, platformOf, parseChat, hasChat, web };
