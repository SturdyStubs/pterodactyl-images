const { Debug, Info, Error } = require('../helpers/messages');
const { getServerBranch } = require('../helpers/framework');
const { Check_Modding_Root_Folder } = require('../helpers/modding_root_update');
const { fetchToFile } = require('../utils/http');
const { spawnStreaming } = require('../utils/proc');
const fs = require('node:fs/promises');
const path = require('node:path');

async function updateOxide() {
  Debug('-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=');
  Debug('Inside /sections/update_oxide.js');
  Debug('Trying to update Oxide...');

  if (process.env.FRAMEWORK_UPDATE === '1') {
    const fw = (process.env.FRAMEWORK || '').toLowerCase();
    if (fw.startsWith('oxide')) {
      const branch = getServerBranch();
      let url = 'https://github.com/OxideMod/Oxide.Rust/releases/latest/download/Oxide.Rust-linux.zip';
      let label = 'uMod';
      if (branch === 'new-engine') {
        url = 'https://downloads.oxidemod.com/artifacts/Oxide.Rust/ferrite/Oxide.Rust-linux.zip';
        label = 'Oxide for Ferrite';
      } else if (branch === 'staging') {
        url = 'https://downloads.oxidemod.com/artifacts/Oxide.Rust/staging/Oxide.Rust-linux.zip';
        label = 'uMod Staging';
      } else if (branch === 'aux01-staging') {
        url = 'https://downloads.oxidemod.com/artifacts/Oxide.Rust/aux01/Oxide.Rust-linux.zip';
        label = 'uMod Aux01';
      }
      Info(`Updating ${label}...`);
      const staging = await fs.mkdtemp('/home/container/.aio-oxide-');
      try {
        const archive = path.join(staging, 'oxide.zip');
        await fetchToFile(url, archive);
        await spawnStreaming('unzip', ['-tq', archive], { cwd: '/home/container' });
        await spawnStreaming('unzip', ['-o', '-q', archive], { cwd: '/home/container' });
      } finally {
        await fs.rm(staging, { recursive: true, force: true });
      }
      if (branch !== 'new-engine') {
        Check_Modding_Root_Folder();
        Info("If you intend to use a different folder name, you'll need to wait until the server boots and the oxide folder is created to rename it.");
      }
      Info(`Done updating ${label}!`);
    } else {
      Debug(`Framework is set to ${process.env.FRAMEWORK}, skipping Oxide Update!`);
    }
  } else {
    Error('Skipping framework auto update! Did you mean to do this? If not set the Framework Update variable to true!');
  }
}

module.exports = { updateOxide };
