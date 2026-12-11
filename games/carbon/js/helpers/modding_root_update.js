const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Info } = require('./messages');
const { normalizePlatform } = require('./framework');

function moveContents(source, target, includeHidden = false) {
  let entries;
  try {
    entries = fs.readdirSync(source, { withFileTypes: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return;
  }

  fs.mkdirSync(target, { recursive: true });
  const sourceDir = fs.realpathSync(source);
  const targetDir = fs.realpathSync(target);
  if (sourceDir === targetDir) return;
  if (targetDir.startsWith(sourceDir + path.sep) || sourceDir.startsWith(targetDir + path.sep)) {
    throw new Error('The framework source and custom modding directories cannot be nested.');
  }

  for (const entry of entries) {
    if (!includeHidden && entry.name.startsWith('.')) continue;
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory() && fs.lstatSync(to, { throwIfNoEntry: false })?.isDirectory()) {
      moveContents(from, to, true);
      fs.rmdirSync(from);
    } else {
      const result = spawnSync('mv', ['-fT', '--', from, to], { stdio: 'inherit' });
      if (result.error || result.status !== 0) {
        throw new Error('Could not move framework files to ' + target);
      }
    }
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
