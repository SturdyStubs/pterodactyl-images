const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');

function fetchStream(url, { maxRedirects = 5, timeoutMs = 300000 } = {}) {
  return new Promise((resolve, reject) => {
    const signal = AbortSignal.timeout(timeoutMs);
    function requestUrl(currentUrl, redirects) {
      const address = new URL(currentUrl);
      if (address.protocol !== 'https:') {
        reject(new Error('Download requires HTTPS.'));
        return;
      }
      const req = https.get(address, { signal }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.destroy();
          if (redirects >= maxRedirects) {
            reject(new Error('Too many download redirects.'));
            return;
          }
          try {
            requestUrl(new URL(res.headers.location, address), redirects + 1);
          } catch (error) {
            reject(error);
          }
          return;
        }
        if (res.statusCode !== 200) {
          res.destroy();
          reject(new Error('HTTP ' + res.statusCode + ' downloading from ' + address.hostname));
          return;
        }
        resolve(res);
      });
      req.on('error', reject);
    }
    requestUrl(url, 0);
  });
}

async function fetchToFile(url, filePath, opts) {
  const scratch = await fs.promises.mkdtemp(path.join(path.dirname(filePath), '.download-'));
  const staging = path.join(scratch, 'payload');
  try {
    const stream = await fetchStream(url, opts);
    await pipeline(stream, fs.createWriteStream(staging, { flags: 'wx', mode: 0o600 }));
    await fs.promises.rename(staging, filePath);
  } finally {
    await fs.promises.rm(scratch, { recursive: true, force: true });
  }
}

async function fetchString(url, opts) {
  const stream = await fetchStream(url, opts);
  stream.setEncoding('utf8');
  let data = '';
  for await (const chunk of stream) {
    data += chunk;
    if (data.length > 1024) throw new Error('Unexpected public IP response size.');
  }
  return data;
}

module.exports = { fetchToFile, fetchString };
