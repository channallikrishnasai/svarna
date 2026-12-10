// A port nothing is listening on, chosen by the operating system. The test servers bind every address, so a
// random port that another program holds on 127.0.0.1 would let a test talk to that program instead (a 404, or an
// AI stand-in that "refuses"). Asking the OS for a free 127.0.0.1 port avoids that.
import net from 'node:net';

export function freePort() {
  return new Promise((ok, fail) => {
    const s = net.createServer();
    s.unref();
    s.on('error', fail);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
  });
}
