import archiver from 'archiver';

const maxFiles = 2048;
const maxBytes = 30 * 1024 * 1024;
const invalidSegment = /[\p{Cc}\p{Cf}<>:"\\|?*]/u;
const deviceName = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])$/i;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validateExport(body) {
  if (!isObject(body)) throw new Error('Export must be a JSON object.');
  const { name = 'converted-site', files } = body;
  if (typeof name !== 'string' || !name.trim() || /[\p{Cc}\p{Cf}]/u.test(name)) {
    throw new Error('Invalid export name.');
  }
  if (!isObject(files)) throw new Error('Export files must be an object.');
  const entries = Object.entries(files);
  if (!entries.length || entries.length > maxFiles) throw new Error('Invalid number of export files.');

  const paths = new Set();
  let bytes = 0;
  for (const [filepath, content] of entries) {
    const segments = filepath.split('/');
    if (
      Buffer.byteLength(filepath) > 1024 ||
      segments.some(segment => (
        !segment || /[. ]$/.test(segment) || Buffer.byteLength(segment) > 255 ||
        invalidSegment.test(segment) || deviceName.test(segment.split('.')[0].trimEnd())
      ))
    ) throw new Error('Invalid export file path.');
    if (typeof content !== 'string') throw new Error('Export file contents must be strings.');
    bytes += Buffer.byteLength(content);
    if (bytes > maxBytes) throw new Error('Export files exceed the size limit.');

    const key = filepath.normalize('NFC').toLowerCase();
    if (paths.has(key)) throw new Error('Conflicting export file paths.');
    paths.add(key);
  }
  for (const key of paths) {
    const segments = key.split('/');
    segments.pop();
    while (segments.length) {
      if (paths.has(segments.join('/'))) throw new Error('Conflicting export file paths.');
      segments.pop();
    }
  }

  return { filename: name.replace(/[^a-z0-9-_]/gi, '-').slice(0, 50) + '.zip', entries };
}

export function streamZip(response, { filename, entries }) {
  response.attachment(filename);
  const zip = archiver('zip', { zlib: { level: 8 } });
  zip.on('error', error => response.destroy(error));
  zip.pipe(response);

  for (const [file, content] of entries) zip.append(content, { name: file });
  zip.finalize();
}
