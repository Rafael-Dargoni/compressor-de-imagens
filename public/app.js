const byId = id => document.getElementById(id);
const ui = Object.fromEntries([
  'drop', 'select', 'files', 'notice', 'batch', 'count', 'clear', 'queue',
  'progress-area', 'status', 'progress', 'compress', 'download', 'target', 'scale',
].map(id => [id, byId(id)]));

const files = [];
let running = false;
let downloadUrl;
const maxFileSize = 100 * 1024 * 1024;
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 ** 2) return number.format(bytes / 1024) + ' KB';
  if (bytes < 1024 ** 3) return number.format(bytes / 1024 ** 2) + ' MB';
  return number.format(bytes / 1024 ** 3) + ' GB';
}

function resetResult() {
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = undefined;
  ui.download.removeAttribute('href');
  ui.download.hidden = true;
  ui['progress-area'].hidden = true;
  for (const { file, detail } of files) detail.textContent = formatSize(file.size);
}

function showNotice(message) {
  ui.notice.textContent = message;
  ui.notice.hidden = !message;
}

function addFiles(incoming) {
  if (running) return;
  let skipped = 0;
  let added = 0;
  for (const file of incoming) {
    if (!/\.(jpe?g|png)$/i.test(file.name) || !file.size || file.size > maxFileSize) {
      skipped++;
      continue;
    }
    const row = document.createElement('li');
    const name = document.createElement('span');
    const detail = document.createElement('span');
    name.textContent = file.name;
    row.append(name, detail);
    ui.queue.append(row);
    files.push({ file, detail });
    added++;
  }
  if (added) resetResult();
  ui.count.textContent = files.length === 1 ? '1 imagem' : files.length + ' imagens';
  ui.batch.hidden = !files.length;
  showNotice(skipped ? skipped + ' arquivo(s) ignorado(s). Selecione JPEGs ou PNGs de até 100 MB.' : '');
}

ui.select.onclick = () => ui.files.click();
ui.files.onchange = () => {
  addFiles(ui.files.files);
  ui.files.value = '';
};
ui.clear.onclick = () => {
  files.length = 0;
  ui.queue.replaceChildren();
  ui.batch.hidden = true;
  resetResult();
  showNotice('');
};
ui.drop.ondragover = event => {
  event.preventDefault();
  if (!running) ui.drop.classList.add('dragging');
};
ui.drop.ondragleave = event => {
  if (!ui.drop.contains(event.relatedTarget)) ui.drop.classList.remove('dragging');
};
ui.drop.ondrop = event => {
  event.preventDefault();
  ui.drop.classList.remove('dragging');
  addFiles(event.dataTransfer.files);
};

ui.target.oninput = ui.scale.onchange = resetResult;

function encode(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob?.type === type) resolve(blob);
      else reject(new Error('Formato indisponível'));
    }, type, quality);
  });
}

async function measureDifference(canvas, result) {
  const decoded = await createImageBitmap(result);
  try {
    const sample = document.createElement('canvas');
    const ratio = Math.min(1, 256 / Math.max(canvas.width, canvas.height));
    sample.width = Math.max(1, Math.round(canvas.width * ratio));
    sample.height = Math.max(1, Math.round(canvas.height * ratio));
    const context = sample.getContext('2d', { willReadFrequently: true });
    context.drawImage(canvas, 0, 0, sample.width, sample.height);
    const original = context.getImageData(0, 0, sample.width, sample.height).data;
    context.clearRect(0, 0, sample.width, sample.height);
    context.drawImage(decoded, 0, 0, sample.width, sample.height);
    const compressed = context.getImageData(0, 0, sample.width, sample.height).data;
    let error = 0;
    for (let i = 0; i < original.length; i += 4) {
      const alpha = original[i + 3] / 255;
      const decodedAlpha = compressed[i + 3] / 255;
      for (let channel = 0; channel < 3; channel++) {
        const delta = original[i + channel] * alpha - compressed[i + channel] * decodedAlpha;
        error += delta ** 2;
      }
      error += (original[i + 3] - compressed[i + 3]) ** 2;
    }
    return Math.sqrt(error / original.length) * 100 / 255;
  } finally {
    decoded.close();
  }
}

async function compressToTarget(file, target, minScale) {
  const image = await createImageBitmap(file);
  const type = /\.png$/i.test(file.name) ? 'image/webp' : 'image/jpeg';
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  let closest;
  try {
    const scales = [1, 0.9, 0.8, 0.7, 0.6].filter(scale => scale > minScale);
    scales.push(minScale);
    for (const scale of scales) {
      canvas.width = Math.ceil(image.width * scale);
      canvas.height = Math.ceil(image.height * scale);
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      let best = await encode(canvas, type, 0.95);
      if (best.size > target) {
        const minimum = await encode(canvas, type, 0.55);
        if (!closest || minimum.size < closest.blob.size) {
          closest = { blob: minimum, width: canvas.width, height: canvas.height };
        }
        if (minimum.size > target) continue;
        best = minimum;
        let low = 0.55;
        let high = 0.95;
        for (let attempt = 0; attempt < 6; attempt++) {
          const quality = (low + high) / 2;
          const candidate = await encode(canvas, type, quality);
          if (candidate.size <= target) {
            best = candidate;
            low = quality;
          } else {
            high = quality;
          }
        }
      }
      return { blob: best, width: canvas.width, height: canvas.height,
        scale: canvas.width / image.width, difference: await measureDifference(canvas, best) };
    }
    if (closest.blob.size >= file.size) return { blob: file };
    canvas.width = closest.width;
    canvas.height = closest.height;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { ...closest, scale: canvas.width / image.width, difference: await measureDifference(canvas, closest.blob) };
  } finally {
    image.close();
    canvas.width = canvas.height = 0;
  }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc;
});

async function checksum(blob) {
  let crc = 0xffffffff;
  for await (const chunk of blob.stream()) {
    for (const byte of chunk) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// Store the optimized files directly in the ZIP so they are not recompressed.
class Zip {
  parts = [];
  directory = [];
  names = new Set();
  offset = 0;
  encoder = new TextEncoder();

  async add(filename, blob) {
    const stem = filename.slice(0, filename.lastIndexOf('.'));
    const extension = filename.slice(stem.length);
    const safeName = stem.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
    let name = safeName + extension;
    for (let suffix = 2; this.names.has(name.toLowerCase()); suffix++) {
      name = safeName + ' (' + suffix + ')' + extension;
    }
    this.names.add(name.toLowerCase());
    const encoded = this.encoder.encode(name);
    const crc = await checksum(blob);
    const local = new DataView(new ArrayBuffer(30));
    const central = new DataView(new ArrayBuffer(46));
    local.setUint32(0, 0x04034b50, true);
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint32(42, this.offset, true);
    for (const [header, start] of [[local, 4], [central, 6]]) {
      header.setUint16(start, 20, true);
      header.setUint16(start + 2, 0x800, true);
      header.setUint16(start + 8, 0x21, true);
      header.setUint32(start + 10, crc, true);
      header.setUint32(start + 14, blob.size, true);
      header.setUint32(start + 18, blob.size, true);
      header.setUint16(start + 22, encoded.length, true);
    }
    this.parts.push(local.buffer, encoded, blob);
    this.directory.push(central.buffer, encoded);
    this.offset += local.byteLength + encoded.length + blob.size;
  }

  finish() {
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, this.names.size, true);
    end.setUint16(10, this.names.size, true);
    end.setUint32(12, this.directory.reduce((sum, part) => sum + part.byteLength, 0), true);
    end.setUint32(16, this.offset, true);
    return new Blob([...this.parts, ...this.directory, end.buffer], { type: 'application/zip' });
  }
}

ui.compress.onclick = async () => {
  if (!ui.target.reportValidity()) return;
  const target = ui.target.valueAsNumber * 1024;
  const minScale = Number(ui.scale.value);
  const total = files.reduce((sum, { file }) => sum + file.size, 0);
  if (total >= 4_000_000_000 || files.length >= 65_535) {
    showNotice('Lote grande demais para um ZIP. Selecione menos de 4 GB por lote.');
    return;
  }
  resetResult();
  showNotice('');
  running = true;
  const controls = [ui.select, ui.clear, ui.compress, ui.target, ui.scale];
  for (const control of controls) control.disabled = true;
  ui.progress.max = files.length;
  ui.progress.value = 0;
  ui['progress-area'].hidden = false;
  const zip = new Zip();
  let saved = 0;
  let failures = 0;
  let aboveTarget = 0;
  try {
    for (const [index, { file, detail }] of files.entries()) {
      ui.status.textContent = 'Processando ' + (index + 1) + ' de ' + files.length + '…';
      let result = file;
      let filename = file.name;
      try {
        const compressed = file.size > target ? await compressToTarget(file, target, minScale) : { blob: file };
        result = compressed.blob;
        const targetLabel = result.size > target ? ' · Acima da meta' : '';
        if (result === file) {
          detail.textContent = formatSize(file.size) + ' · Original mantido' + targetLabel;
        } else {
          if (result.type === 'image/webp') filename = file.name.replace(/\.png$/i, '.webp');
          const difference = 'Diferença visual estimada: ' + number.format(compressed.difference) + '%';
          detail.textContent = formatSize(file.size) + ' → ' + formatSize(result.size) +
            ' · ' + compressed.width + ' × ' + compressed.height + ' px (' +
            number.format(compressed.scale * 100) + '% da largura)' + targetLabel + ' · ' + difference;
          const meter = document.createElement('meter');
          meter.max = 100;
          meter.value = compressed.difference;
          meter.setAttribute('aria-label', difference);
          detail.append(meter);
        }
      } catch {
        failures++;
        detail.textContent = 'Falha · original mantido';
      }
      if (result.size > target) aboveTarget++;
      await zip.add(filename, result);
      saved += file.size - result.size;
      ui.progress.value = index + 1;
    }
    downloadUrl = URL.createObjectURL(zip.finish());
    ui.download.href = downloadUrl;
    ui.download.hidden = false;
    ui.status.textContent = saved
      ? 'Economia de ' + formatSize(saved) + ' (' + number.format(saved * 100 / total) + '%) nos arquivos.'
      : 'Lote concluído. Os arquivos mantiveram o tamanho original.';
    const notices = [];
    if (aboveTarget) notices.push(aboveTarget + ' arquivo(s) acima da meta.');
    if (failures) notices.push(failures + ' arquivo(s) com falha de compressão. Os originais foram incluídos no ZIP.');
    showNotice(notices.join(' '));
  } catch {
    ui.status.textContent = 'Não foi possível criar o ZIP. Tente processar um lote menor.';
  } finally {
    running = false;
    for (const control of controls) control.disabled = false;
  }
};

byId('startup').hidden = true;
byId('workspace').hidden = false;
