#!/usr/bin/env node

const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const WebSocket = require('ws');

const startup = process.argv.slice(2).join(' ');
if (!startup.trim()) {
  console.error('Specify a startup command.');
  process.exit(1);
}

const env = { ...process.env };
const enabled = (value) => /^(1|true|yes|on)$/i.test(value || '');
const monoLogging = enabled(env.MONO_LOGGING);
const preventFd = enabled(env.PREVENT_FD);
env.MONO_DISABLE_IPV6 ||= '1';
env.DOTNET_SYSTEM_NET_DISABLEIPV6 ||= '1';
if (monoLogging) {
  env.MONO_LOG_LEVEL ||= 'debug';
  env.MONO_LOG_MASK ||= 'all';
  env.MONO_LOG_DEST ||= 'file:/home/container/mono-debug.log';
}
const preload = [
  preventFd ? '/usr/local/lib/libkeepstdio.so' : null,
  env.AIO_GAME_PRELOAD,
  env.LD_PRELOAD,
].filter(Boolean).join(':');
delete env.LD_PRELOAD;
delete env.AIO_GAME_PRELOAD;
if (preload) env.AIO_RUST_LD_PRELOAD = preload;
// Apply the preload at launch so Bash can still expand arguments and use file descriptors.
const gameStartup = preload ? 'LD_PRELOAD="$AIO_RUST_LD_PRELOAD" ' + startup : startup;

const usePty = monoLogging && !preventFd;
console.log('Starting Rust...');
const game = spawn(usePty ? 'script' : 'bash',
  usePty ? ['-qfec', gameStartup, '/dev/null'] : ['-lc', gameStartup],
  { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
const consoleInput = createInterface({ input: process.stdin, terminal: false });
let socket;
let retry;
let stopTimer;
let stopping = false;
let finished = false;
let connectedBefore = false;
let lastProgress;

function logFile(name, append = false) {
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | (append ? fs.constants.O_APPEND : fs.constants.O_TRUNC)
    | (fs.constants.O_NOFOLLOW || 0);
  const stream = fs.createWriteStream(name, { flags, mode: 0o600 });
  stream.on('error', () => console.error('Could not write ' + name));
  return stream;
}
const latestLog = logFile('latest.log');
const monoLog = monoLogging ? logFile('mono-debug.log', true) : null;
const isConnected = () => socket?.readyState === WebSocket.OPEN;

function relay(data, stderr) {
  monoLog?.write(data);
  const line = data.toString();
  if (isConnected() && !stderr && !line.includes('Server startup complete')) return;
  if (/^Fallback handler could not load library/.test(line) || /Filename:|(?:ERROR|WARNING): Shader /.test(line)) return;
  if (line.startsWith('Loading Prefab Bundle ')) {
    if (line === lastProgress) return;
    lastProgress = line;
  }
  process.stdout.write(line);
}
game.stdout.on('data', (data) => relay(data, false));
game.stderr.on('data', (data) => relay(data, true));

function send(command) {
  if (!isConnected()) return false;
  socket.send(JSON.stringify({ Identifier: -1, Message: command, Name: 'WebRcon' }), (error) => {
    if (error && !stopping) console.error('Could not send command over RCON.');
  });
  return true;
}

function signalGame(signal) {
  if (!game.pid || finished) return;
  try {
    // Bash can leave Rust in a child process when the startup command is compound.
    process.kill(-game.pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') console.error('Could not signal the Rust process group.');
  }
}

function stop() {
  if (stopping || finished) return;
  stopping = true;
  clearTimeout(retry);
  const sentQuit = send('quit');
  if (!sentQuit) signalGame('SIGTERM');
  stopTimer = setTimeout(() => {
    if (sentQuit) {
      signalGame('SIGTERM');
      stopTimer = setTimeout(() => signalGame('SIGKILL'), 3000);
    } else {
      signalGame('SIGKILL');
    }
  }, sentQuit ? 5000 : 8000);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
consoleInput.on('line', (line) => {
  const command = line.trim();
  if (!command || stopping) return;
  if (command.toLowerCase() === 'quit') stop();
  else if (!send(command)) console.log('RCON is disconnected. Try the command again after it reconnects.');
});

function cleanup(code) {
  if (finished) return;
  finished = true;
  clearTimeout(retry);
  clearTimeout(stopTimer);
  socket?.terminate();
  consoleInput.close();
  process.stdin.pause();
  latestLog.end();
  monoLog?.end();
  process.exitCode = code;
}
game.on('error', (error) => {
  console.error('Could not launch Rust: ' + error.message);
  cleanup(1);
});
game.on('close', (code, signal) => {
  if (!stopping && (signal || code)) {
    console.error(signal ? 'Rust exited on ' + signal : 'Rust exited with code ' + code + '.');
  }
  // Rust uses exit code 255 on some builds after processing an RCON quit.
  cleanup(stopping && (code === 255 || signal === 'SIGTERM') ? 0 : (code ?? 1));
});

function connect() {
  if (stopping || finished) return;
  const host = env.RCON_IP || '127.0.0.1';
  const address = host.includes(':') && !host.startsWith('[') ? '[' + host + ']' : host;
  const port = Number(env.RCON_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('RCON is unavailable because RCON_PORT is missing or invalid.');
    return;
  }

  try {
    socket = new WebSocket('ws://' + address + ':' + port + '/' + encodeURIComponent(env.RCON_PASS || ''), {
      handshakeTimeout: 5000,
      maxPayload: 8 * 1024 * 1024,
    });
  } catch {
    console.error('RCON is unavailable because its address is invalid.');
    return;
  }

  socket.on('open', () => {
    console.log(connectedBefore ? 'Reconnected to RCON.' : 'Connected to RCON. Waiting for Rust to finish starting...');
    connectedBefore = true;
    send('status');
  });
  socket.on('message', (payload) => {
    try {
      const message = JSON.parse(payload.toString())?.Message;
      if (typeof message !== 'string' || !message) return;
      console.log(message);
      latestLog.write(message + '\n');
    } catch {
      console.error('Ignoring an invalid RCON message.');
    }
  });
  // WebSocket errors are followed by close. Retry there to keep one connection timer.
  socket.on('error', () => {});
  socket.on('close', () => {
    if (stopping || finished) return;
    console.log(connectedBefore ? 'RCON disconnected. Reconnecting...' : 'Waiting for RCON...');
    retry = setTimeout(connect, 5000);
  });
}
connect();
