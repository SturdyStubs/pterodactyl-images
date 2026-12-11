#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const { prepareGameLog } = require('./js/utils/game_log');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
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
// Follow the resolved Rust logfile alongside stdout on every branch.
const nativeLog = env.AIO_GAME_LOG;
const gameLog = nativeLog ? prepareGameLog(nativeLog) : null;
const nativePath = nativeLog ? path.resolve(nativeLog) : null;
console.log('Starting Rust...');
if (!env.RCON_PASS || /^changeme$/i.test(env.RCON_PASS)) {
  console.warn('RCON password is missing or still set to the egg default. Rust may disable RCON. Set a unique RCON Password in Startup.');
}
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
const latestLog = nativePath === path.resolve('latest.log') ? null : logFile('latest.log');
const monoLog = monoLogging && nativePath !== path.resolve('mono-debug.log') ? logFile('mono-debug.log', true) : null;
const isConnected = () => socket?.readyState === WebSocket.OPEN;

function redact(text) {
  return env.RCON_PASS ? text.replaceAll(env.RCON_PASS, '[redacted]') : text;
}

function writeLog(line, output, record = true) {
  const safe = redact(line) + '\n';
  // Bound each console line so a plugin dump cannot overrun Wings' log scanner.
  for (const part of safe.split('\n').slice(0, -1)) {
    const chunks = part.length <= 8192 ? [part] : part.match(/.{1,8192}/gsu);
    for (const chunk of chunks) output.write(chunk + '\n');
  }
  if (record) {
    latestLog?.write(safe);
    monoLog?.write(safe);
  }
}

// Count matching messages per source. Preserve repeated events while
// suppressing copies from Rust's streams, logfile and WebRCON.
const recentLines = new Map();
function serverLine(line, output, source) {
  const text = line.replace(/^\d{2}:\d{2}:\d{2}\.\d+\s+/, '').trim();
  if (text) {
    const key = text.length <= 1024 ? text : '\0' + createHash('sha256').update(text).digest('base64');
    const now = Date.now();
    let recent = recentLines.get(key);
    if (!recent || now - recent.time >= 3000) {
      recent = { time: now, counts: {}, shown: 0 };
      recentLines.delete(key);
      recentLines.set(key, recent);
      if (recentLines.size > 2048) recentLines.delete(recentLines.keys().next().value);
    }
    const count = (recent.counts[source] ?? 0) + 1;
    recent.counts[source] = count;
    if (count <= recent.shown) return;
    recent.shown = count;
  }
  writeLog(line, output, source !== 'file');
}
const finishGameLog = gameLog?.follow((line) => serverLine(line, process.stdout, 'file'));

// Keep Rust's own streams attached even after RCON connects. Filter individual
// lines so a warning cannot disappear alongside unrelated startup output.
for (const [input, output] of [[game.stdout, process.stdout], [game.stderr, process.stderr]]) {
  const lines = createInterface({ input, crlfDelay: Infinity });
  lines.on('line', (line) => {
    if (line.startsWith('Loading Prefab Bundle ')) {
      if (line === lastProgress) return;
      lastProgress = line;
    }
    serverLine(line, output, 'stream');
  });
}

const commandIdentifier = 1;
const probeIdentifier = 2;
function send(command, identifier = commandIdentifier) {
  if (!isConnected()) return false;
  socket.send(JSON.stringify({ Identifier: identifier, Message: command, Name: 'WebRcon' }), (error) => {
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
  finishGameLog?.();
  latestLog?.end();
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
    // Older Rust builds need an initial request to start delivering console output.
    send('status', probeIdentifier);
  });
  socket.on('message', (payload) => {
    try {
      const reply = JSON.parse(payload.toString());
      if (typeof reply?.Message !== 'string' || !reply.Message || reply.Identifier === probeIdentifier) return;
      if (reply.Identifier === commandIdentifier) {
        writeLog(reply.Message, process.stdout);
        return;
      }
      for (const line of reply.Message.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n')) {
        serverLine(line, process.stdout, 'rcon');
      }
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
