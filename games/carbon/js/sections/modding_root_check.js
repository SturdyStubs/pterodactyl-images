const fs = require('node:fs');
const path = require('node:path');
const { Info } = require('../helpers/messages');
const { normalizePlatform } = require('../helpers/framework');

function moddingRootCheck() {
  const platform = normalizePlatform(process.env.FRAMEWORK);
  if (!['carbon', 'oxide'].includes(platform)) return;

  const requested = process.env.MODDING_ROOT || platform;
  const parts = requested.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || /[\\\x00-\x1f\x7f]/.test(part))) {
    throw new Error('Modding Root Directory must be a relative path inside the server folder.');
  }
  const opposite = platform === 'carbon' ? 'oxide' : 'carbon';
  if (requested.toLowerCase().includes(opposite)) {
    throw new Error('Modding Root Directory cannot contain the other framework name.');
  }

  // Check each segment before traveling through it, including existing symlinks.
  const home = fs.realpathSync('/home/container');
  let current = home;
  for (const part of parts) {
    const next = path.join(current, part);
    try {
      fs.mkdirSync(next);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    current = fs.realpathSync(next);
    if (!current.startsWith(home + path.sep) || !fs.statSync(current).isDirectory()) {
      throw new Error('Modding Root Directory must be a directory inside the server folder.');
    }
  }
  process.env.MODDING_ROOT = requested;
  Info('Using modding root directory ' + requested);
}

module.exports = { moddingRootCheck };
