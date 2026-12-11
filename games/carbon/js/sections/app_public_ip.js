const { Info, Debug, Warn, Success } = require('../helpers/messages');
const { fetchString } = require('../utils/http');
const net = require('net');

async function appPublicIp() {
  Debug('-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=');
  Debug('Inside /sections/app_public_ip.js');

  if (process.env.APP_PUBLIC_IP) return;
  Info('Detecting the public IP for Rust+');
  Debug('Making interal Docker IP address available to processes...');
  // INTERNAL_IP from default route is non-trivial without shell; skip as it wasn't used elsewhere.

  Debug('Grabbing the public IP address of the node');
  // Try a set of endpoints that return plain text IPs
  const endpoints = [
    'https://ifconfig.me/ip',
    'https://api.ipify.org',
    'https://checkip.amazonaws.com',
  ];

  let PUBLIC_IP = '';
  for (const url of endpoints) {
    try {
      const raw = (await fetchString(url, { timeoutMs: 4000 })).trim();
      const ip = raw.split(/\s+/)[0];
      if (net.isIP(ip)) { PUBLIC_IP = ip; break; }
    } catch {
      // try next
    }
  }
  if (!PUBLIC_IP) {
    Warn('Could not detect a public IP. Rust+ will use its default address settings.');
    return;
  }
  process.env.APP_PUBLIC_IP = PUBLIC_IP;
  Success('Detected the public IP for Rust+.');
}

module.exports = { appPublicIp };
