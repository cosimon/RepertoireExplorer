import { createServer } from 'node:http';
import { extname } from 'node:path';
import { siteFiles } from './site.mjs';

const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.txt': 'text/plain' };
const port = Number(process.env.PORT ?? 8080);
const files = await siteFiles({ preview: true });
const server = createServer((request, response) => {
  const path = request.url.split('?')[0];
  const name = path === '/' || path === '/code.html' ? 'index.html' : path.slice(1);
  if (!files.has(name) || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {
    'Content-Type': extname(name) === '.wasm' ? 'application/wasm' : types[extname(name)] + '; charset=utf-8',
    'Cache-Control': 'no-store',
  }).end(files.get(name));
});
server.listen(port, '127.0.0.1', () => {
  console.log('Repertoire Explorer at http://127.0.0.1:' + server.address().port);
});
