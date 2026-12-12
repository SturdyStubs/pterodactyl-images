const fs = require('node:fs/promises');
const path = require('node:path');
const { constants } = require('node:fs');
const { Info, Success } = require('../helpers/messages');
const { Check_Modding_Root_Folder } = require('../helpers/modding_root_update');
const { fetchToFile } = require('../utils/http');
const { spawnStreaming } = require('../utils/proc');

const releases = 'https://github.com/CarbonCommunity/Carbon/releases/download/';
const builds = {
  carbon: ['production_build', 'Release'],
  'carbon-minimal': ['production_build', 'Minimal'],
  'carbon-edge': ['edge_build', 'Debug'],
  'carbon-edge-minimal': ['edge_build', 'Minimal'],
  'carbon-staging': ['rustbeta_staging_build', 'Debug'],
  'carbon-staging-minimal': ['rustbeta_staging_build', 'Minimal'],
  'carbon-aux1': ['rustbeta_aux01_build', 'Debug'],
  'carbon-aux1-minimal': ['rustbeta_aux01_build', 'Minimal'],
  'carbon-aux2': ['rustbeta_aux02_build', 'Debug'],
  'carbon-aux2-minimal': ['rustbeta_aux02_build', 'Minimal'],
  'carbon-aux3': ['rustbeta_aux03_build', 'Debug'],
  'carbon-aux3-minimal': ['rustbeta_aux03_build', 'Minimal'],
  'carbon-ferrite': ['ferrite_new_engine_build', 'Debug.Ferrite'],
};

async function updateCarbon(startup) {
  const framework = process.env.FRAMEWORK;
  if (!Object.hasOwn(builds, framework)) return startup;
  const build = builds[framework];

  const ferrite = framework === 'carbon-ferrite';
  if (ferrite && !/^\.\/Rust(?:Carbon)?Dedicated(?=\s|$)/.test(startup)) {
    throw new Error('Carbon on new-engine requires a startup command beginning with ./RustDedicated or ./RustCarbonDedicated.');
  }

  if (process.env.FRAMEWORK_UPDATE === '1') {
    const [tag, variant] = build;
    const staging = await fs.mkdtemp('/home/container/.aio-carbon-');
    try {
      const archive = path.join(staging, 'carbon.tar.gz');
      Info('Updating ' + framework);
      await fetchToFile(releases + tag + '/Carbon.Linux.' + variant + '.tar.gz', archive);
      await spawnStreaming('tar', ['-tzf', archive], { cwd: '/home/container', stdio: ['ignore', 'ignore', 'inherit'] });
      await spawnStreaming('tar', ['--no-same-owner', '-xzf', archive], { cwd: '/home/container' });
      if (!ferrite) Check_Modding_Root_Folder();
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
    Success('Carbon update complete.');
  }

  // Disabling framework updates keeps the installed framework in use.
  if (ferrite) {
    await fs.access('/home/container/RustCarbonDedicated', constants.X_OK);
    return startup.replace(/^\.\/RustDedicated(?=\s|$)/, './RustCarbonDedicated');
  }
  const root = process.env.MODDING_ROOT || 'carbon';
  const doorstop = '/home/container/libdoorstop.so';
  const preloader = path.join('/home/container', root, 'managed/Carbon.Preloader.dll');
  try {
    await fs.access(doorstop, constants.R_OK);
    await fs.access(preloader, constants.R_OK);
  } catch {
    throw new Error('Carbon is selected but missing. Enable Framework Update to install it.');
  }

  process.env.DOORSTOP_ENABLED = '1';
  process.env.DOORSTOP_TARGET_ASSEMBLY = preloader;
  process.env.AIO_GAME_PRELOAD = doorstop;
  return startup;
}

module.exports = { updateCarbon };
