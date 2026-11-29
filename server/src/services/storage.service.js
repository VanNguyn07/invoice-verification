import { mkdir, writeFile, unlink, readFile } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import { resolve, extname, basename } from 'node:path';
import { config } from '../config/env.js';
import { fail } from '../lib/errors.js';
export async function storeFile(file, purpose = 'invoice') {
  if (!file) fail('Vui lòng chọn tài liệu.', 'FILE_REQUIRED');
  const b = file.buffer,
    ext = extname(file.originalname).toLowerCase();
  let mime;
  if (ext === '.pdf' && b.subarray(0, 5).toString() === '%PDF-') mime = 'application/pdf';
  else if (
    ext === '.png' &&
    b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    mime = 'image/png';
  else if (['.jpg', '.jpeg'].includes(ext) && b[0] === 255 && b[1] === 216 && b[2] === 255)
    mime = 'image/jpeg';
  else if (
    ext === '.xml' &&
    ['invoice', 'xml_reference'].includes(purpose) &&
    /^\s*(?:<\?xml|<\w)/.test(b.toString('utf8', 0, 256))
  )
    mime = 'application/xml';
  else
    fail(
      'Định dạng không hỗ trợ hoặc nội dung tệp không đúng. Chọn PDF, PNG, JPG hoặc XML hóa đơn.',
      'FILE_TYPE',
    );
  const key = randomUUID() + ext;
  await mkdir(resolve(config.storage, 'files'), { recursive: true });
  await writeFile(resolve(config.storage, 'files', key), b, { flag: 'wx' });
  return {
    key,
    mime,
    name: basename(file.originalname)
      .replace(/[\x00-\x1f\x7f]/g, '')
      .slice(0, 200),
    size: b.length,
    hash: createHash('sha256').update(b).digest('hex'),
  };
}
export const filePath = (key) => resolve(config.storage, 'files', basename(key));
export async function discardFile(key) {
  if (key) await unlink(filePath(key)).catch(() => {});
}
