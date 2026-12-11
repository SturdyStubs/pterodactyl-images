const { Info } = require('./messages');
const { getServerBranch } = require('./framework');
const { spawnStreaming } = require('../utils/proc');
const { fetchToFile } = require('../utils/http');
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');

const home = '/home/container';
const app = '258550';
const downloaderPath = path.join(home, 'DepotDownloader/DepotDownloader');

function getDownloadMethod() {
  const method = (process.env.DOWNLOAD_METHOD || process.env.download_method || 'SteamCMD').trim().toLowerCase();
  return ['depotdownloader', 'depot', 'dd'].includes(method) ? 'DepotDownloader' : 'SteamCMD';
}

async function ensureDepotDownloader() {
  try {
    await fs.access(downloaderPath, constants.X_OK);
    return;
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'EACCES') throw error;
  }

  Info('Installing DepotDownloader...');
  const staging = await fs.mkdtemp(path.join(home, '.aio-depotdownloader-'));
  try {
    const zip = path.join(staging, 'download.zip');
    const extracted = path.join(staging, 'extracted');
    const url = 'https://github.com/SteamRE/DepotDownloader/releases/download/DepotDownloader_3.4.0/DepotDownloader-linux-x64.zip';
    await fetchToFile(url, zip);
    await spawnStreaming('unzip', ['-q', zip, '-d', extracted], { cwd: home });
    const binary = path.join(extracted, 'DepotDownloader');
    await fs.chmod(binary, 0o755);
    // Keep any partial directory or logs from an older install and only overlay after extraction succeeds.
    await fs.cp(extracted, path.dirname(downloaderPath), { recursive: true, force: true });
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

async function updateServer(validate) {
  const branch = getServerBranch();
  Info('Downloading ' + branch.toUpperCase() + ' files with validation ' + (validate ? 'enabled' : 'disabled'));
  if (getDownloadMethod() === 'DepotDownloader') {
    await ensureDepotDownloader();
    const args = ['-app', app, '-dir', home, '-branch', branch];
    if (validate) args.push('-validate');
    await spawnStreaming(downloaderPath, args, { cwd: home });
    return;
  }

  const args = ['+force_install_dir', home, '+@ShutdownOnFailedCommand', '1', '+login', 'anonymous', '+app_update', app, '-beta', branch];
  if (validate) args.push('validate');
  args.push('+quit');

  let trailing = '';
  let succeeded = false;
  let failed = false;
  await spawnStreaming('./steamcmd/steamcmd.sh', args, {
    cwd: home,
    stdio: ['ignore', 'pipe', 'pipe'],
    onOutput(chunk) {
      const output = trailing + chunk.toString();
      succeeded ||= /Success!\s+App '258550' (?:fully installed|already up to date)/i.test(output);
      failed ||= /ERROR!\s+Failed to (?:install app|set beta|update app)/i.test(output);
      trailing = output.slice(-512);
    },
  });
  if (!succeeded || failed) {
    throw new Error('SteamCMD could not confirm installation of Rust branch ' + branch + '. Check the update log.');
  }
}

const SteamCMD_Validate = () => updateServer(true);
const SteamCMD_No_Validation = () => updateServer(false);

module.exports = { SteamCMD_Validate, SteamCMD_No_Validation };
