const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Info } = require('./messages');
const { normalizePlatform } = require('./framework');

function moveContents(source, target) {
  let entries;
  try {
    entries = fs.readdirSync(source).filter((name) => !name.startsWith('.'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return;
  }
  if (!entries.length) return;
  fs.mkdirSync(target, { recursive: true });
  const result = spawnSync('mv', ['-f', '--', ...entries.map((name) => path.join(source, name)), target + path.sep], { stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    throw new Error('Could not move framework files to ' + target);
  }
}

function Check_Modding_Root_Folder() {
  const platform = normalizePlatform(process.env.FRAMEWORK);
  const root = process.env.MODDING_ROOT || platform;
  if (root === platform) return;

  Info('Placing ' + platform + ' framework files in ' + root);
  if (platform === 'carbon') {
    for (const directory of ['managed', 'native', 'tools']) {
      moveContents(path.join('/home/container/carbon', directory), path.join('/home/container', root, directory));
    }
  } else if (platform === 'oxide') {
    moveContents('/home/container/oxide', path.join('/home/container', root));
  }
}

module.exports = { Check_Modding_Root_Folder };
