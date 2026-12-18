import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import process from 'node:process';
import { URL } from 'node:url';

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/second.html', ['second.html', 'text/html; charset=utf-8']],
  ['/demo.js', ['demo.js', 'text/javascript; charset=utf-8']],
  ['/widget.html', ['widget.html', 'text/html; charset=utf-8']],
  ['/widget-demo.js', ['widget-demo.js', 'text/javascript; charset=utf-8']],
]);
const port = Number(process.env.MARKZEN_DEMO_PORT ?? 4173);
const server = createServer(async (request, response) => {
  const file = files.get(request.url?.split('?')[0]);
  if (!file) {
    response.writeHead(404).end('Page not found');
    return;
  }
  try {
    const source = await readFile(
      new URL(`fixtures/demo/${file[0]}`, import.meta.url),
    );
    response
      .writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-store' })
      .end(source);
  } catch {
    response.writeHead(500).end('Could not read the demo file');
  }
});
server.listen(port, '127.0.0.1', () => {
  process.stdout.write(
    `Markzen demo at http://127.0.0.1:${server.address().port}/\n`,
  );
});
