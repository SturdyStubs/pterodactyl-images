const { Info, Debug, Success } = require('../helpers/messages');
const { spawnSync } = require('child_process');
const fs = require('node:fs');
const path = require('node:path');

const stockLogSetup = "$( d=\"${LOG_FILE:-logs/$(date +%Y-%m-%d-%H%M).log}\"; mkdir -p \"$(dirname \"$d\")\" ) -logfile \"${LOG_FILE:-logs/$(date +%Y-%m-%d-%H%M).log}\"";
const stockMapOutput = "+server.levelurl \\\"${MAP_URL}\\\"";

function replaceStartupVariables() {
  Debug('-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=');
  Debug('Inside /sections/replace_startup_variables.js');

  Info('Replacing Startup Variables...');
  // Preserve exact bash semantics used previously:
  // MODIFIED_STARTUP=$(eval echo "${STARTUP}" | sed -e 's/{{/${/g' -e 's/}}/}/g')
  const bashCmd = "set -o pipefail; eval echo \"$STARTUP\" | sed -e 's/{{/${/g' -e 's/}}/}/g'";
  const env = { ...process.env };
  if (!env.VERSION && env.STARTUP) {
    // The AIO 2.0 egg put its server.port argument on a second line.
    env.STARTUP = env.STARTUP.replace(/^(\.\/RustDedicated[^\r\n]*)\r?\n[ \t]+(?=\+server\.port\s)/, '$1 ');
  }
  if (!env.STARTUP?.trim()) throw new Error('STARTUP is empty.');
  // Keep the map URL as data for the final shell pass rather than interpolating it
  // into the shell command returned by the legacy template's command substitution.
  env.STARTUP = env.STARTUP.replace(stockMapOutput, stockMapOutput.replace('${MAP_URL}', '{{MAP_URL}}'));
  if (env.STARTUP.includes(stockLogSetup)) {
    const now = new Date();
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes()]
      .map((value) => String(value).padStart(2, '0'));
    const stamp = date.slice(0, 3).join('-') + '-' + date.slice(3).join('');
    process.env.AIO_GAME_LOG = (env.LOG_FILE || 'logs/$(date +%Y-%m-%d-%H%M).log')
      .replaceAll('$(date +%Y-%m-%d-%H%M)', stamp);
    fs.mkdirSync(path.dirname(process.env.AIO_GAME_LOG), { recursive: true });
    env.STARTUP = env.STARTUP.replace(stockLogSetup, '-logfile \\"{{AIO_GAME_LOG}}\\"');
  }
  const result = spawnSync('bash', ['-lc', bashCmd], { encoding: 'utf8', env });
  if (result.status !== 0) {
    throw new Error('Could not expand STARTUP. Check the startup command syntax.');
  }
  const singleValue = /(\+(?:server\.(?:identity|gamemode|url|headerimage|logoimage)|rcon\.password)\s+)(\$\{[A-Z_]+\})(?=\s|$)/g;
  const modified = (result.stdout || '').trim().replace(singleValue, '$1"$2"');
  Success('Variables replaced!');
  return modified;
}

module.exports = { replaceStartupVariables };

