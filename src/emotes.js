'use strict';
// The emotes of a channel that are not from the site itself: 7TV, BetterTTV and FrankerFaceZ.
const WAIT = 15000; // the list of a large channel is a few MB

async function get(fetch, url) {
  const answer = await fetch(url, { signal: AbortSignal.timeout(WAIT) });
  if (answer.status === 404) return null; // this channel has none
  if (!answer.ok) throw new Error(`${new URL(url).host} said ${answer.status}`);
  return answer.json();
}
// 7TV marks emotes that lie on top of the one before them, such as rain or a hat.
function from7tv(set) {
  return (set?.emotes || []).flatMap(({ name, flags, data }) => {
    const { url, files = [] } = data?.host || {};
    if (!name || !url) return [];
    const size = files.find(f => f.name === '2x.webp') || {};
    const base = url.startsWith('//') ? 'https:' + url : url;
    return [
      {
        name,
        url: `${base}/2x.webp`,
        ...(data.animated ? { still: `${base}/2x_static.webp` } : {}),
        ...(size.width && size.height ? { ratio: size.width / size.height } : {}),
        ...((flags & 1) | (data.flags & 256) ? { over: true } : {}),
      },
    ];
  });
}
const fromBttv = list =>
  (list || []).map(({ id, code }) => ({ name: code, url: `https://cdn.betterttv.net/emote/${id}/2x` }));
const fromFfz = list =>
  (list || []).map(({ id, code, images }) => ({
    name: code,
    url: images?.['2x'] || images?.['1x'] || `https://cdn.betterttv.net/frankerfacez_emote/${id}/2`,
  }));

// All of them as a map from the word to its picture. A service that does not answer is left out.
// Gives { words, count7tv, failed }. When two share a word, the channel wins over the general ones, and 7TV over the rest.
async function loadEmotes({ kind, id }, fetch) {
  const bttv = 'https://api.betterttv.net/3/cached';
  const twitch = kind === 'twitch';
  const sources = [
    ...(twitch
      ? [
          ['FrankerFaceZ', `${bttv}/frankerfacez/emotes/global`, fromFfz],
          ['BetterTTV', `${bttv}/emotes/global`, fromBttv],
        ]
      : []),
    ['7TV', 'https://7tv.io/v3/emote-sets/global', from7tv],
    ...(twitch
      ? [
          ['FrankerFaceZ', `${bttv}/frankerfacez/users/twitch/${id}`, fromFfz],
          [
            'BetterTTV',
            `${bttv}/users/twitch/${id}`,
            d => fromBttv([...(d?.channelEmotes || []), ...(d?.sharedEmotes || [])]),
          ],
        ]
      : []),
    ['7TV', `https://7tv.io/v3/users/${kind}/${id}`, d => from7tv(d?.emote_set)],
  ];
  const results = await Promise.allSettled(sources.map(async ([, url, read]) => read(await get(fetch, url))));
  const words = new Map();
  const failed = new Set();
  let count7tv = 0;
  results.forEach(({ status, value }, i) => {
    const [service] = sources[i];
    if (status === 'rejected') return failed.add(service);
    if (service === '7TV') count7tv += value.length;
    for (const { name, ...emote } of value) words.set(name, emote);
  });
  return { words, count7tv, failed: [...failed] };
}

// Turns the words that are emotes into pictures.
function withEmotes(parts, words) {
  const out = [];
  const add = text => {
    if (typeof out.at(-1) === 'string') out[out.length - 1] += text;
    else if (text) out.push(text);
  };
  for (const part of parts) {
    if (typeof part !== 'string') {
      out.push(part);
      continue;
    }
    for (const word of part.split(/(\s+)/)) {
      const emote = words.get(word);
      if (emote) out.push({ name: word, ...emote });
      else add(word);
    }
  }
  return out;
}

/* ---- the pictures ---- */
// Our pages may not load anything from the web, so the main program gets the pictures for them, and only
// from the services above.
const HOSTS = [
  'cdn.7tv.app',
  'static-cdn.jtvnw.net',
  'cdn.betterttv.net',
  'cdn.frankerfacez.com',
  'files.kick.com',
];
const mayLoad = raw => {
  try {
    const { protocol, hostname } = new URL(raw);
    return protocol === 'https:' && HOSTS.includes(hostname);
  } catch {
    return false;
  }
};

module.exports = { loadEmotes, withEmotes, from7tv, mayLoad };
