const { Info, Debug, Success } = require('../helpers/messages');
const { spawnSync } = require('child_process');

function replaceStartupVariables() {
  Debug('-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=');
  Debug('Inside /sections/replace_startup_variables.js');

  Info('Replacing Startup Variables...');
  // Preserve exact bash semantics used previously:
  // MODIFIED_STARTUP=$(eval echo "${STARTUP}" | sed -e 's/{{/${/g' -e 's/}}/}/g')
  const bashCmd = "eval echo \"$STARTUP\" | sed -e 's/{{/${/g' -e 's/}}/}/g'";
  const env = { ...process.env };
  if (!env.VERSION && env.STARTUP) {
    // The AIO 2.0 egg put its server.port argument on a second line.
    env.STARTUP = env.STARTUP.replace(/^(\.\/RustDedicated[^\r\n]*)\r?\n[ \t]+(?=\+server\.port\s)/, '$1 ');
  }
  const result = spawnSync('bash', ['-lc', bashCmd], { encoding: 'utf8', env });
  if (result.status !== 0) {
    const err = result.stderr || (result.error && result.error.message) || 'Failed to expand STARTUP';
    throw new Error(err);
  }
  const modified = (result.stdout || '').trim();
  Debug(`:/home/container$ ${modified}`);
  Success('Variables replaced!');
  return modified;
}

module.exports = { replaceStartupVariables };

