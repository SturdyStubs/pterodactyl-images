const fs = require('node:fs/promises');
const path = require('node:path');
const { Info, Success } = require('../helpers/messages');
const { fetchToFile } = require('../utils/http');

const extensions = [
  ['RUSTEDIT_EXT', 'Oxide.Ext.RustEdit.dll', 'https://github.com/k1lly0u/Oxide.Ext.RustEdit/raw/master/Oxide.Ext.RustEdit.dll'],
  ['DISCORD_EXT', 'Oxide.Ext.Discord.dll', 'https://umod.org/extensions/discord/download'],
  ['CHAOS_EXT', 'Oxide.Ext.Chaos.dll', 'https://oxide.chaoscode.io/Oxide.Ext.Chaos.dll'],
];

async function extensionDownload() {
  const enabled = extensions.filter(([flag]) => process.env[flag] === '1');
  if (!enabled.length) return;

  const home = '/home/container';
  const framework = process.env.FRAMEWORK || '';
  const destination = framework.startsWith('carbon')
    ? path.join(home, process.env.MODDING_ROOT, 'extensions')
    : path.join(home, 'RustDedicated_Data/Managed');
  const temporary = await fs.mkdtemp(path.join(home, '.aio-extensions-'));
  try {
    const results = await Promise.allSettled(enabled.map(async ([_flag, name, url]) => {
      Info('Downloading ' + name);
      const file = path.join(temporary, name);
      await fetchToFile(url, file);
      const handle = await fs.open(file, 'r');
      try {
        const header = Buffer.alloc(2);
        await handle.read(header, 0, 2, 0);
        if (header.toString() !== 'MZ') throw new Error(name + ' did not download as a DLL.');
      } finally {
        await handle.close();
      }
    }));
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;

    await fs.mkdir(destination, { recursive: true });
    for (const [_flag, name] of enabled) {
      await fs.rename(path.join(temporary, name), path.join(destination, name));
    }
    Success('Framework extensions installed.');
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
}

module.exports = { extensionDownload };
