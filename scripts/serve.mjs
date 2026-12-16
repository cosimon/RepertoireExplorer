import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const page = new URL('../code.html', import.meta.url);
const port = Number(process.env.PORT ?? 8080);
const server = createServer(async (request, response) => {
  const path = request.url.split('?')[0];
  if (path !== '/' && path !== '/code.html') {
    response.writeHead(404).end();
    return;
  }
  try {
    const html = await readFile(page);
    response.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    }).end(html);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end('Unable to read code.html');
  }
});
server.listen(port, '127.0.0.1', () => {
  console.log('ArborChess at http://127.0.0.1:' + server.address().port);
});
