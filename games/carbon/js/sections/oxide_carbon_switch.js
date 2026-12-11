const fs = require('node:fs');
const { Info } = require('../helpers/messages');
const { normalizePlatform } = require('../helpers/framework');

function oxideCarbonSwitch() {
  const platform = normalizePlatform(process.env.FRAMEWORK);
  if (platform !== 'carbon' && platform !== 'vanilla') return false;

  try {
    const managed = fs.readdirSync('/home/container/RustDedicated_Data/Managed');
    const hasOxide = managed.some((name) => /^Oxide\..+\.dll$/i.test(name));
    if (hasOxide) Info('Detected legacy Oxide game files while switching to ' + platform + '.');
    return hasOxide;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

module.exports = { oxideCarbonSwitch };
