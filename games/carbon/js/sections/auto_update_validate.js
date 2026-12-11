const { Info, Warn, Debug } = require('../helpers/messages');
const { SteamCMD_Validate, SteamCMD_No_Validation } = require('../helpers/steamcmd');
const { Clean_RustDedicated } = require('../helpers/clean_rustdedicated');
const fs = require('fs');

async function autoUpdateValidate(CARBONSWITCH) {
  Debug('-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=');
  Debug('Inside /sections/auto_update_validate.js');

  Info('Handling Auto Update and Validation...');

  const oxideBootstrap = '/home/container/bin/Oxide.Rust.Bootstrap.dll';
  if (process.env.RUST_BRANCH === 'new-engine' &&
      process.env.FRAMEWORK !== 'oxide-ferrite' && fs.existsSync(oxideBootstrap)) {
    Info('Restoring Ferrite game files before switching from Oxide...');
    await SteamCMD_Validate();
    fs.rmSync(oxideBootstrap, { force: true });
    return;
  }

  if (CARBONSWITCH === 'TRUE') {
    Info('Carbon Switch Detected!');
    Info('Forcing validation of game server...');
    await SteamCMD_Validate();
    Clean_RustDedicated();
  } else if (process.env.AUTO_UPDATE === '1') {
    // Respect VALIDATE setting regardless of framework, unless switching to Carbon
    if (process.env.VALIDATE === '1') {
      await SteamCMD_Validate();
    } else {
      await SteamCMD_No_Validation();
    }
  } else {
    Warn('Not updating server, auto update set to false.');
  }
}

module.exports = { autoUpdateValidate };
