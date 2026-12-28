'use strict';
// Prints the text for the GitHub release: this version's part of CHANGELOG.md and how to install it.
const fs = require('fs');
const path = require('path');
const { version, homepage } = require('../package.json');

const log = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
const part = log.split(/^## /m).find(p => p.split('\n')[0].trim() === version);
if (!part) throw new Error(`CHANGELOG.md says nothing about ${version}`);

console.log(`${part.slice(part.indexOf('\n')).trim()}

**Which file?** Get \`Reaction-Overlay-Setup\`. The \`.zip\` is the same app without an installer.

Windows may warn you because the app is new and not signed. Choose **More info**, then **Run anyway**.

New here? The [README](${homepage}#get-started) walks you through the first time.`);
