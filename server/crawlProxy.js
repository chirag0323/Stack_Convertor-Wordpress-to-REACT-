import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { parsePublicUrl, resolvePublicAddress } from './publicUrl.js';

function endTunnel(socket, status) {
  if (!socket.destroyed) socket.end('HTTP/1.1 ' + status + '\r\nConnection: close\r\n\r\n');
}

function forwardHeaders(headers) {
  const result = { ...headers };
  const connection = String(headers.connection ?? '').toLowerCase().split(',').map(name => name.trim());
  for (const name of [
    ...connection, 'connection', 'proxy-connection', 'proxy-authenticate', 'proxy-authorization',
    'keep-alive', 'te', 'trailer', 'transfer-encoding', 'upgrade',
  ]) delete result[name];
  return result;
}

export async function startCrawlProxy({ lookup, dial = connect } = {}) {
  const sockets = new Set();
  function track(socket) {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    return socket;
  }

  async function destination(url) {
    const { address, family } = await resolvePublicAddress(url, lookup);
    return { host: address, family, port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)) };
  }

  const server = createServer(async (incoming, outgoing) => {
    let url;
    let target;
    try {
      // A forward proxy expects absolute-form HTTP targets, never origin-form paths.
      if (!/^http:\/\//i.test(incoming.url)) throw new Error('Invalid proxy request');
      url = parsePublicUrl(incoming.url);
      target = await destination(url);
    } catch {
      outgoing.writeHead(403, { 'x-stack-crawl-blocked': '1' }).end();
      return;
    }
    if (outgoing.destroyed) return;

    const upstream = request({
      ...target,
      path: url.pathname + url.search,
      method: incoming.method,
      headers: { ...forwardHeaders(incoming.headers), host: url.host },
      createConnection: () => track(dial(target)),
    }, upstreamResponse => {
      const headers = forwardHeaders(upstreamResponse.headers);
      delete headers['x-stack-crawl-blocked'];
      outgoing.writeHead(upstreamResponse.statusCode, headers);
      upstreamResponse.on('error', () => outgoing.destroy());
      upstreamResponse.pipe(outgoing);
    });
    upstream.on('error', () => {
      if (outgoing.headersSent) outgoing.destroy();
      else outgoing.writeHead(502).end();
    });
    outgoing.once('close', () => upstream.destroy());
    incoming.pipe(upstream);
  });

  server.on('connect', async (incoming, client, head) => {
    client.on('error', () => client.destroy());
    let target;
    try {
      if (!/^(?:\[[0-9a-f:.]+\]|[a-z0-9.-]+):[0-9]+$/i.test(incoming.url)) {
        throw new Error('Invalid CONNECT authority');
      }
      target = await destination(parsePublicUrl('https://' + incoming.url));
    } catch {
      endTunnel(client, '403 Forbidden');
      return;
    }
    if (client.destroyed) return;

    const upstream = track(dial(target));
    client.once('close', () => upstream.destroy());
    upstream.once('close', () => client.destroy());
    upstream.on('error', () => {
      if (!upstream.connecting) client.destroy();
    });
    upstream.once('connect', () => {
      if (client.destroyed) return;
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      client.pipe(upstream).pipe(client);
    });
  });

  server.on('connection', track);
  server.on('upgrade', (_request, socket) => socket.destroy());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  return {
    settings: { server: 'http://127.0.0.1:' + server.address().port, bypass: '<-loopback>' },
    close() {
      for (const socket of sockets) socket.destroy();
      return new Promise(resolve => server.close(resolve));
    },
  };
}
