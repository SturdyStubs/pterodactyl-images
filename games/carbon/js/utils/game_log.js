const fs = require('node:fs');
const path = require('node:path');
const { StringDecoder } = require('node:string_decoder');

const buffer = Buffer.alloc(64 * 1024);

function prepareGameLog(filename) {
  const home = fs.realpathSync(process.cwd());
  const requested = path.resolve(home, filename);
  function open() {
    const directory = fs.realpathSync(path.dirname(requested));
    const relative = path.relative(home, directory);
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return null;
    const fd = fs.openSync(path.join(directory, path.basename(requested)),
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
      const stat = fs.fstatSync(fd);
      if (stat.isFile()) return { fd, stat };
    } catch (error) {
      fs.closeSync(fd);
      throw error;
    }
    fs.closeSync(fd);
    return null;
  }

  let snapshot;
  try {
    const file = open();
    if (file) {
      try {
        const offset = Math.max(0, file.stat.size - 128);
        const suffix = Buffer.alloc(file.stat.size - offset);
        fs.readSync(file.fd, suffix, 0, suffix.length, offset);
        snapshot = { dev: file.stat.dev, ino: file.stat.ino, size: file.stat.size, offset, suffix };
      } finally {
        fs.closeSync(file.fd);
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not inspect the Rust logfile for console forwarding.');
  }

  return {
    follow(onLine) {
      let offset = snapshot?.size ?? 0;
      let previous = snapshot;
      let decoder = new StringDecoder('utf8');
      let pending = '';
      let warned = false;

      function emit(text) {
        pending += text;
        const lines = pending.split('\n');
        pending = lines.pop();
        for (const line of lines) onLine(line.replace(/\r$/, ''));
        if (pending.length > 256 * 1024) {
          onLine(pending);
          pending = '';
        }
      }

      function read(limit = 4) {
        try {
          const file = open();
          if (!file) return;
          warned = false;
          try {
            const { fd, stat } = file;
            const size = Math.min(offset, 128);
            const suffix = Buffer.alloc(size);
            const sameFile = previous?.dev === stat.dev && previous.ino === stat.ino;
            // Check content as well as size, since Rust can reopen the same file
            // and write a new header between polls without its length decreasing.
            const sameContent = sameFile && stat.size >= offset &&
              fs.readSync(fd, suffix, 0, size, offset - size) === size && suffix.equals(previous.suffix);
            if (!sameContent) {
              offset = 0;
              pending = '';
              decoder = new StringDecoder('utf8');
            }
            for (let index = 0; index < limit; index++) {
              const length = fs.readSync(fd, buffer, 0, buffer.length, offset);
              if (!length) break;
              offset += length;
              emit(decoder.write(buffer.subarray(0, length)));
            }
            const nextSize = Math.min(offset, 128);
            const nextSuffix = Buffer.alloc(nextSize);
            fs.readSync(fd, nextSuffix, 0, nextSize, offset - nextSize);
            previous = { dev: stat.dev, ino: stat.ino, suffix: nextSuffix };
          } finally {
            fs.closeSync(file.fd);
          }
        } catch (error) {
          if (error.code !== 'ENOENT' && !warned) {
            warned = true;
            console.warn('Could not read the Rust logfile for console forwarding.');
          }
        }
      }

      const timer = setInterval(read, 250);
      return () => {
        clearInterval(timer);
        read(16);
        emit(decoder.end());
        if (pending) onLine(pending.replace(/\r$/, ''));
      };
    },
  };
}

module.exports = { prepareGameLog };
