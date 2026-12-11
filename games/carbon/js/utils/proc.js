const { spawn } = require('node:child_process');

function spawnStreaming(cmd, args = [], { onOutput, ...opts } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', shell: false, ...opts });
    if (onOutput) {
      child.stdout.on('data', (chunk) => {
        process.stdout.write(chunk);
        onOutput(chunk);
      });
      child.stderr.on('data', (chunk) => {
        process.stderr.write(chunk);
        onOutput(chunk);
      });
    }
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolve({ code });
      else reject(new Error(cmd + ' exited with ' + (signal || 'code ' + code)));
    });
  });
}

module.exports = { spawnStreaming };
