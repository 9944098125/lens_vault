import {
  ALLOWED_UPLOAD_EXTENSIONS,
  type ALLOWED_UPLOAD_MIME_TYPES,
  ErrorCode,
} from '@lensvault/shared';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { AppError, ValidationError } from '../../common/errors/app-error.js';

const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');
const PDF_HEADER_REGEX = /^%PDF-(1\.[0-7]|2\.0)\b/;
const ZIP_LOCAL_HEADER_SIGNATURE = 0x04034b50;
const ZIP_CENTRAL_DIR_SIGNATURE = 0x02014b50;
const ZIP_EOCD_SIGNATURE = 0x06054b50;
const MAX_ZIP_EOCD_SEARCH_BYTES = 65_557;
const MAX_CENTRAL_DIR_BYTES = 4 * 1024 * 1024;
const MAX_CONTENT_TYPES_XML_BYTES = 256 * 1024;
const MAX_DOCX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MiB ceiling against ZIP bombs
const MAX_DOCX_COMPRESSION_RATIO = 200;

export type UploadExtension = (typeof ALLOWED_UPLOAD_EXTENSIONS)[number];
export type UploadMimeType = (typeof ALLOWED_UPLOAD_MIME_TYPES)[number];

const EXTENSION_CANONICAL_MIME: Record<UploadExtension, UploadMimeType> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const DOCX_FALLBACK_MIMES = new Set(['', 'application/octet-stream']);

export interface ValidatedUploadFile {
  originalFileName: string;
  fileExtension: UploadExtension;
  mimeType: UploadMimeType;
  fileSize: number;
  checksum: string;
}

function unsupportedMediaType(message: string): AppError {
  return new AppError({
    message,
    statusCode: 415,
    code: ErrorCode.UNSUPPORTED_MEDIA_TYPE,
  });
}

function payloadTooLarge(message: string): AppError {
  return new AppError({
    message,
    statusCode: 413,
    code: ErrorCode.PAYLOAD_TOO_LARGE,
  });
}

export function sanitizeOriginalFileName(rawName: string): string {
  // Normalize Windows path separators too so POSIX basename strips any client path prefixes.
  const unixNormalized = rawName.replace(/\\/g, '/');
  const baseName = path.posix
    .basename(unixNormalized)
    .split('')
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim();
  if (!baseName) {
    throw new ValidationError('Uploaded file must include a valid filename');
  }
  return baseName.slice(0, 255);
}

export function assertPreliminaryUploadMetadata(
  rawFileName: string,
  declaredMimeType: string,
): { originalFileName: string; fileExtension: UploadExtension } {
  const originalFileName = sanitizeOriginalFileName(rawFileName);
  const rawExtension = path.posix.extname(originalFileName).toLowerCase();
  if (!ALLOWED_UPLOAD_EXTENSIONS.includes(rawExtension as UploadExtension)) {
    throw unsupportedMediaType(
      `Unsupported file extension "${rawExtension || 'none'}". Only PDF (.pdf) and Word (.docx) files are allowed.`,
    );
  }

  const fileExtension = rawExtension as UploadExtension;
  const normalizedMime = declaredMimeType.trim().toLowerCase();
  const expectedMime = EXTENSION_CANONICAL_MIME[fileExtension];

  if (
    normalizedMime !== expectedMime &&
    !(fileExtension === '.docx' && DOCX_FALLBACK_MIMES.has(normalizedMime)) &&
    !(fileExtension === '.pdf' && normalizedMime === 'application/x-pdf')
  ) {
    throw unsupportedMediaType(
      `Declared MIME type "${declaredMimeType}" does not match ${fileExtension.toUpperCase()} document`,
    );
  }

  return { originalFileName, fileExtension };
}

async function readRange(handle: fs.FileHandle, offset: number, length: number): Promise<Buffer> {
  if (length <= 0) {
    return Buffer.alloc(0);
  }
  const buffer = Buffer.alloc(length);
  let totalRead = 0;
  while (totalRead < length) {
    const { bytesRead } = await handle.read(
      buffer,
      totalRead,
      length - totalRead,
      offset + totalRead,
    );
    if (bytesRead === 0) {
      break;
    }
    totalRead += bytesRead;
  }
  return buffer.subarray(0, totalRead);
}

async function validatePdfFile(handle: fs.FileHandle, fileSize: number): Promise<void> {
  const head = await readRange(handle, 0, Math.min(fileSize, 1024));
  const pdfOffset = head.indexOf(PDF_MAGIC);
  if (pdfOffset < 0 || pdfOffset > 16) {
    throw unsupportedMediaType('Invalid PDF signature: file does not begin with a %PDF header');
  }

  const headerSlice = head
    .subarray(pdfOffset, Math.min(head.length, pdfOffset + 16))
    .toString('ascii');
  if (!PDF_HEADER_REGEX.test(headerSlice)) {
    throw unsupportedMediaType('Invalid or unsupported PDF version header');
  }

  const tailOffset = Math.max(0, fileSize - 4096);
  const tail = await readRange(handle, tailOffset, fileSize - tailOffset);
  if (!tail.toString('latin1').includes('%%EOF')) {
    throw unsupportedMediaType('Invalid or truncated PDF file: missing %%EOF marker');
  }
}

interface ZipEntryMeta {
  fileName: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function validateCentralDirectoryBounds(entries: readonly ZipEntryMeta[]): void {
  let cumulativeUncompressedBytes = 0;

  for (const entry of entries) {
    cumulativeUncompressedBytes += entry.uncompressedSize;
    if (
      entry.uncompressedSize > MAX_DOCX_UNCOMPRESSED_BYTES ||
      cumulativeUncompressedBytes > MAX_DOCX_UNCOMPRESSED_BYTES
    ) {
      throw unsupportedMediaType(
        'Invalid DOCX archive: uncompressed payload exceeds safety threshold',
      );
    }

    if (
      entry.compressedSize > 0 &&
      entry.uncompressedSize > 1_048_576 &&
      entry.uncompressedSize / entry.compressedSize > MAX_DOCX_COMPRESSION_RATIO
    ) {
      throw unsupportedMediaType(
        'Invalid DOCX archive: compression ratio exceeds safety threshold',
      );
    }

    if (entry.uncompressedSize > 0 && entry.compressedSize === 0 && entry.compressionMethod !== 0) {
      throw unsupportedMediaType('Invalid DOCX archive: malformed compressed entry size');
    }
  }
}

export function validateDocxBufferArchiveLimits(buffer: Buffer): void {
  if (buffer.byteLength < 22 || buffer.readUInt32LE(0) !== ZIP_LOCAL_HEADER_SIGNATURE) {
    throw unsupportedMediaType('Invalid DOCX signature: file is not a valid ZIP-based container');
  }

  const searchSize = Math.min(buffer.byteLength, MAX_ZIP_EOCD_SEARCH_BYTES);
  const tailBuffer = buffer.subarray(buffer.byteLength - searchSize);

  let eocdOffset = -1;
  for (let i = tailBuffer.length - 22; i >= 0; i -= 1) {
    if (tailBuffer.readUInt32LE(i) === ZIP_EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset < 0) {
    throw unsupportedMediaType('Invalid DOCX archive: missing ZIP end-of-central-directory record');
  }

  const totalEntries = tailBuffer.readUInt16LE(eocdOffset + 10);
  const cdSize = tailBuffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = tailBuffer.readUInt32LE(eocdOffset + 16);

  if (cdSize === 0 || cdSize > MAX_CENTRAL_DIR_BYTES || cdOffset + cdSize > buffer.byteLength) {
    throw unsupportedMediaType('Invalid DOCX archive: invalid ZIP central directory bounds');
  }

  const entries = parseCentralDirectoryEntries(
    buffer.subarray(cdOffset, cdOffset + cdSize),
    totalEntries,
  );
  validateCentralDirectoryBounds(entries);
}

function parseCentralDirectoryEntries(cdBuffer: Buffer, expectedCount: number): ZipEntryMeta[] {
  const entries: ZipEntryMeta[] = [];
  let offset = 0;

  while (offset + 46 <= cdBuffer.length) {
    const signature = cdBuffer.readUInt32LE(offset);
    if (signature !== ZIP_CENTRAL_DIR_SIGNATURE) {
      throw unsupportedMediaType('Invalid DOCX archive: corrupted ZIP central directory');
    }

    const compressionMethod = cdBuffer.readUInt16LE(offset + 10);
    const compressedSize = cdBuffer.readUInt32LE(offset + 20);
    const uncompressedSize = cdBuffer.readUInt32LE(offset + 24);
    const fileNameLen = cdBuffer.readUInt16LE(offset + 28);
    const extraLen = cdBuffer.readUInt16LE(offset + 30);
    const commentLen = cdBuffer.readUInt16LE(offset + 32);
    const localHeaderOffset = cdBuffer.readUInt32LE(offset + 42);

    const nextOffset = offset + 46 + fileNameLen + extraLen + commentLen;
    if (nextOffset > cdBuffer.length) {
      throw unsupportedMediaType('Invalid DOCX archive: truncated ZIP entry metadata');
    }

    const fileName = cdBuffer.subarray(offset + 46, offset + 46 + fileNameLen).toString('utf8');
    if (fileName.startsWith('/') || fileName.includes('..') || fileName.includes('\\')) {
      throw unsupportedMediaType('Invalid DOCX archive: unsafe entry path');
    }

    entries.push({
      fileName,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    offset = nextOffset;
  }

  if (expectedCount > 0 && entries.length !== expectedCount && expectedCount !== 0xffff) {
    throw unsupportedMediaType('Invalid DOCX archive: ZIP entry count mismatch');
  }

  return entries;
}

async function readZipEntryContent(
  handle: fs.FileHandle,
  fileSize: number,
  entry: ZipEntryMeta,
  maxBytes: number,
): Promise<Buffer> {
  if (entry.uncompressedSize > maxBytes || entry.compressedSize > maxBytes) {
    throw unsupportedMediaType('Invalid DOCX archive: metadata entry exceeds size limit');
  }

  if (entry.localHeaderOffset + 30 > fileSize) {
    throw unsupportedMediaType('Invalid DOCX archive: local file header out of bounds');
  }

  const localHeader = await readRange(handle, entry.localHeaderOffset, 30);
  if (localHeader.length < 30 || localHeader.readUInt32LE(0) !== ZIP_LOCAL_HEADER_SIGNATURE) {
    throw unsupportedMediaType('Invalid DOCX archive: missing local file header signature');
  }

  const nameLen = localHeader.readUInt16LE(26);
  const extraLen = localHeader.readUInt16LE(28);
  const dataOffset = entry.localHeaderOffset + 30 + nameLen + extraLen;

  if (dataOffset + entry.compressedSize > fileSize) {
    throw unsupportedMediaType('Invalid DOCX archive: entry payload out of bounds');
  }

  const compressedData = await readRange(handle, dataOffset, entry.compressedSize);

  if (entry.compressionMethod === 0) {
    return compressedData;
  }

  if (entry.compressionMethod === 8) {
    try {
      const inflated = zlib.inflateRawSync(compressedData, { maxOutputLength: maxBytes });
      return inflated;
    } catch {
      throw unsupportedMediaType('Invalid DOCX archive: failed to decompress OOXML metadata');
    }
  }

  throw unsupportedMediaType('Invalid DOCX archive: unsupported ZIP compression method');
}

async function validateDocxFile(handle: fs.FileHandle, fileSize: number): Promise<void> {
  const localSig = await readRange(handle, 0, Math.min(fileSize, 4));
  if (localSig.length < 4 || localSig.readUInt32LE(0) !== ZIP_LOCAL_HEADER_SIGNATURE) {
    throw unsupportedMediaType('Invalid DOCX signature: file is not a valid ZIP-based container');
  }

  const searchSize = Math.min(fileSize, MAX_ZIP_EOCD_SEARCH_BYTES);
  const tailOffset = fileSize - searchSize;
  const tailBuffer = await readRange(handle, tailOffset, searchSize);

  let eocdOffset = -1;
  for (let i = tailBuffer.length - 22; i >= 0; i -= 1) {
    if (tailBuffer.readUInt32LE(i) === ZIP_EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset < 0) {
    throw unsupportedMediaType('Invalid DOCX archive: missing ZIP end-of-central-directory record');
  }

  const totalEntries = tailBuffer.readUInt16LE(eocdOffset + 10);
  const cdSize = tailBuffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = tailBuffer.readUInt32LE(eocdOffset + 16);

  if (cdSize === 0 || cdSize > MAX_CENTRAL_DIR_BYTES || cdOffset + cdSize > fileSize) {
    throw unsupportedMediaType('Invalid DOCX archive: invalid ZIP central directory bounds');
  }

  const cdBuffer = await readRange(handle, cdOffset, cdSize);
  const entries = parseCentralDirectoryEntries(cdBuffer, totalEntries);
  validateCentralDirectoryBounds(entries);

  const entryMap = new Map<string, ZipEntryMeta>(entries.map((entry) => [entry.fileName, entry]));
  const contentTypesEntry = entryMap.get('[Content_Types].xml');
  const wordDocumentEntry = entryMap.get('word/document.xml');

  if (!contentTypesEntry || !wordDocumentEntry) {
    throw unsupportedMediaType(
      'Invalid DOCX file: archive does not contain required WordprocessingML parts',
    );
  }

  const contentTypesXml = (
    await readZipEntryContent(handle, fileSize, contentTypesEntry, MAX_CONTENT_TYPES_XML_BYTES)
  ).toString('utf8');

  if (!contentTypesXml.includes('application/vnd.openxmlformats-officedocument.wordprocessingml')) {
    throw unsupportedMediaType(
      'Invalid DOCX file: OOXML content types do not match a Word document',
    );
  }
}

async function computeSha256FromFile(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = fsSync.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve());
  });
  return hash.digest('hex');
}

export async function validateUploadedDocumentFile(params: {
  filePath: string;
  originalName: string;
  declaredMimeType: string;
  maxFileSizeBytes: number;
}): Promise<ValidatedUploadFile> {
  const originalFileName = sanitizeOriginalFileName(params.originalName);
  const rawExtension = path.extname(originalFileName).toLowerCase();
  const matchedExtension = ALLOWED_UPLOAD_EXTENSIONS.find((ext) => ext === rawExtension);

  if (!matchedExtension) {
    throw unsupportedMediaType(
      'Unsupported file type. Only PDF (.pdf) and DOCX (.docx) files are allowed.',
    );
  }

  const normalizedMime = params.declaredMimeType.trim().toLowerCase();
  const canonicalMime = EXTENSION_CANONICAL_MIME[matchedExtension];
  const isValidDeclaredMime =
    normalizedMime === canonicalMime ||
    (matchedExtension === '.docx' && DOCX_FALLBACK_MIMES.has(normalizedMime));

  if (!isValidDeclaredMime) {
    throw unsupportedMediaType(
      `Declared MIME type (${params.declaredMimeType || 'unknown'}) does not match ${matchedExtension} documents`,
    );
  }

  const stat = await fs.stat(params.filePath);
  if (stat.size <= 0) {
    throw new ValidationError('Uploaded file is empty');
  }
  if (stat.size > params.maxFileSizeBytes) {
    throw payloadTooLarge(
      `Uploaded file exceeds the maximum allowed size of ${params.maxFileSizeBytes} bytes`,
    );
  }

  const handle = await fs.open(params.filePath, 'r');
  try {
    if (matchedExtension === '.pdf') {
      await validatePdfFile(handle, stat.size);
    } else {
      await validateDocxFile(handle, stat.size);
    }
  } finally {
    await handle.close().catch(() => undefined);
  }

  const checksum = await computeSha256FromFile(params.filePath);

  return {
    originalFileName,
    fileExtension: matchedExtension,
    mimeType: canonicalMime,
    fileSize: stat.size,
    checksum,
  };
}
