'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const CALL = ['state', 'open', 'windows', 'useWindow', 'usePlayer', 'nav', 'drive', 'set', 'resetCrop', 'resetPlace', 'edit', 'hide', 'hover', 'thumb', 'engine', 'captureLost', 'note', 'syncNow', 'plexCmd', 'reactCmd', 'syncSay', 'plexSeen', 'plexLost', 'precise', 'film', 'pair', 'syncStats', 'details', 'want', 'piece', 'repo', 'setup', 'key', 'update', 'getNew', 'openApp', 'plexVol', 'plexThumb', 'fine'];
const HEAR = ['state', 'play', 'thumb', 'toast', 'stop', 'preview', 'note', 'sync', 'plexState', 'filmState', 'pair', 'syncStats', 'want', 'piece', 'plexThumb'];
contextBridge.exposeInMainWorld('ro', {
  call: (ch, a) => CALL.includes(ch) ? ipcRenderer.invoke(ch, a) : Promise.reject(new Error(ch)),
  on: (ch, fn) => { if (HEAR.includes(ch)) ipcRenderer.on(ch, (_e, v) => fn(v)); }
});
