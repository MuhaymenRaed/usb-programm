const crypto = require('crypto');
const net = require('net');

/**
 * The line to the helper with administrator rights.
 * ─────────────────────────────────────────────────────────────────────────────
 * Windows starts an elevated program apart from the one that asked for it: no
 * inherited handles, no output to read. A named pipe is what the two can both
 * reach. The app opens it, under a name nobody can guess, and the helper joins:
 *
 *   askForPipe({ start }) → port    start(address) has the helper started; the
 *                                   address goes to it on its command line
 *   joinPipe(address)     → port    the helper's end
 *
 * Names of pipes can be listed by any program, so the first thing to come over
 * the line has to be the key, which is only on that command line. Whoever does
 * not know it is sent away.
 *
 *   port  { send(message), onMessage(fn), onClose(fn), close() }
 */
const PREFIX = '\\\\.\\pipe\\';

/** A cold start on an old PC, with an antivirus that reads all of it first. */
const PATIENCE = 60000;
const INTRODUCTION = 5000;

/** JSON messages, one per line, over a stream. */
function lineOver(socket) {
  let receive = null;
  let closed = null;
  let over = false;
  let rest = '';
  const early = []; // arrived before anybody listened

  socket.setEncoding('utf8'); // keeps characters whole that arrive in two pieces
  socket.on('data', (data) => {
    const lines = (rest + data).split('\n');
    rest = lines.pop();
    for (const line of lines) {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (receive) receive(message);
      else early.push(message);
    }
  });
  socket.on('error', () => {}); // `close` follows
  socket.on('close', () => {
    over = true;
    closed?.();
  });

  return {
    send: (message) => {
      if (!over && !socket.writableEnded) socket.write(`${JSON.stringify(message)}\n`);
    },
    onMessage: (fn) => {
      receive = fn;
      while (receive && early.length > 0) receive(early.shift());
    },
    onClose: (fn) => {
      closed = fn;
      if (over) fn();
    },
    close: () => socket.end(),
  };
}

function askForPipe({ start, patience = PATIENCE }) {
  const name = `sajad-tech-${crypto.randomBytes(12).toString('hex')}`;
  const key = crypto.randomBytes(24).toString('hex');

  return new Promise((resolve, reject) => {
    const server = net.createServer();
    let timer = null;
    const settle = (act, value) => {
      clearTimeout(timer);
      server.close();
      act(value);
    };
    const fail = (error) => settle(reject, error);

    server.on('error', fail);
    server.on('connection', (socket) => {
      const port = lineOver(socket);
      const silent = setTimeout(() => socket.destroy(), INTRODUCTION);
      port.onClose(() => clearTimeout(silent));
      port.onMessage((message) => {
        clearTimeout(silent);
        port.onMessage(null);
        if (message?.key !== key) socket.destroy();
        else settle(resolve, port);
      });
    });

    server.listen(PREFIX + name, () => {
      start(`${name}.${key}`).then(() => {
        timer = setTimeout(() => fail(Object.assign(new Error('The helper did not come.'), { code: 'NO_HELPER' })), patience);
      }, fail);
    });
  });
}

function joinPipe(address) {
  const [name, key] = String(address).split('.');
  return new Promise((resolve, reject) => {
    const socket = net.connect(PREFIX + name);
    socket.once('error', reject);
    socket.once('connect', () => {
      const port = lineOver(socket);
      port.send({ key });
      resolve(port);
    });
  });
}

module.exports = { askForPipe, joinPipe };
