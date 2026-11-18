import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { crc32, deflate, inflate } from 'node:zlib';
import { promisify } from 'node:util';
import jpegtran from 'jpegtran-bin';

const compress = promisify(deflate);
const decompress = promisify(inflate);
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');

async function optimizePng(input) {
  const chunks = [];
  const imageData = [];
  let firstDataIndex;
  let ended = false;
  for (let offset = 8; offset + 12 <= input.length;) {
    const size = input.readUInt32BE(offset);
    const end = offset + size + 12;
    if (end > input.length) return input;
    const chunk = input.subarray(offset, end);
    const type = chunk.toString('ascii', 4, 8);
    if (type === 'IDAT') {
      firstDataIndex ??= chunks.length;
      imageData.push(chunk.subarray(8, -4));
    } else {
      chunks.push(chunk);
    }
    offset = end;
    if (type === 'IEND') {
      ended = offset === input.length;
      break;
    }
  }
  if (!ended || !imageData.length) return input;
  const pixels = await decompress(Buffer.concat(imageData), { maxOutputLength: 256 * 1024 * 1024 });
  const data = await compress(pixels, { level: 9 });
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length);
  chunk.write('IDAT', 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  chunks.splice(firstDataIndex, 0, chunk);
  return Buffer.concat([pngSignature, ...chunks]);
}

function optimizeJpeg(input) {
  return new Promise((resolve, reject) => {
    const process = spawn(jpegtran, ['-copy', 'all', '-optimize'], { windowsHide: true });
    const output = [];
    const timer = setTimeout(() => process.kill(), 60_000);
    process.stdout.on('data', chunk => output.push(chunk));
    process.stderr.resume();
    process.stdin.on('error', reject);
    process.on('error', reject);
    process.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(output));
      else reject(new Error('JPEG inválido ou tempo de processamento excedido'));
    });
    process.stdin.end(input);
  });
}

const assets = new Map(await Promise.all([
  ['/', 'index.html', 'text/html'],
  ['/app.js', 'app.js', 'text/javascript'],
  ['/style.css', 'style.css', 'text/css'],
].map(async ([url, name, type]) => [url, {
  body: await readFile(new URL('./public/' + name, import.meta.url)),
  type: type + '; charset=utf-8',
}])));

const server = createServer(async (request, response) => {
  const asset = assets.get(request.url);
  if (request.method === 'GET' && asset) {
    response.writeHead(200, { 'Content-Type': asset.type }).end(asset.body);
    return;
  }
  if (request.method !== 'POST' || request.url !== '/compress' ||
      request.headers.origin !== 'http://' + request.headers.host ||
      !request.headers.host?.startsWith('127.0.0.1:')) {
    response.writeHead(404).end();
    return;
  }
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 100 * 1024 * 1024) {
        response.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    const original = Buffer.concat(chunks);
    let candidate;
    if (original.subarray(0, 8).equals(pngSignature)) candidate = await optimizePng(original);
    if (original[0] === 0xff && original[1] === 0xd8) candidate = await optimizeJpeg(original);
    response.writeHead(200, { 'Content-Type': 'application/octet-stream' })
      .end(candidate?.length && candidate.length < original.length ? candidate : original);
  } catch {
    if (!response.headersSent) response.writeHead(422).end();
  }
});

server.listen(Number(process.env.IMAGE_APP_PORT || 48722), '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + server.address().port;
  console.log('Compressor de imagens aberto em ' + url);
  console.log('Mantenha esta janela aberta enquanto usa o app.');
  if (process.argv.includes('--open') && process.platform === 'win32') {
    const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { stdio: 'ignore', windowsHide: true });
    browser.on('error', () => console.log('Abra o endereço acima no navegador.'));
  }
});
