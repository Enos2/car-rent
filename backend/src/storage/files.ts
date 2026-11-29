// Project: Via Nostra
// File: backend/src/storage/files.ts
// Purpose: Saves and reads uploaded files under random names, either on the computer's
//          disk (development) or in an S3-compatible bucket (production, so files
//          survive redeploys). Also checks the real type of a file by its first bytes.

import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import type { Readable } from 'node:stream';
import type { S3Client } from '@aws-sdk/client-s3';
import { config } from '../config.js';

// ----- Local disk -----

const root = path.resolve(config.uploadDir);

function resolveKey(key: string): string {
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) {
    throw new Error('Invalid storage key');
  }
  return full;
}

// ----- S3-compatible bucket (loaded only when it is used) -----

type S3Parts = { client: S3Client; sdk: typeof import('@aws-sdk/client-s3') };
let s3Parts: Promise<S3Parts> | undefined;

function s3(): Promise<S3Parts> {
  if (!s3Parts) {
    s3Parts = import('@aws-sdk/client-s3').then((sdk) => ({
      sdk,
      client: new sdk.S3Client({
        region: config.s3Region,
        endpoint: config.s3Endpoint,
        forcePathStyle: true,
        credentials: {
          accessKeyId: config.s3AccessKeyId,
          secretAccessKey: config.s3SecretAccessKey,
        },
      }),
    }));
  }
  return s3Parts;
}

// ----- The functions the rest of the API uses -----

export async function saveFile(folder: string, data: Buffer): Promise<string> {
  const key = `${folder}/${randomUUID()}`;
  if (config.storageDriver === 's3') {
    const { client, sdk } = await s3();
    await client.send(new sdk.PutObjectCommand({ Bucket: config.s3Bucket, Key: key, Body: data }));
    return key;
  }
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, data, { flag: 'wx' });
  return key;
}

// Returns a stream of the file's contents. With a bucket, the download starts when
// the stream is first read, and a failure is reported as an error on the stream.
export function openFile(key: string): Readable {
  if (config.storageDriver !== 's3') {
    return createReadStream(resolveKey(key));
  }

  const output = new PassThrough();
  void (async () => {
    try {
      const { client, sdk } = await s3();
      const response = await client.send(
        new sdk.GetObjectCommand({ Bucket: config.s3Bucket, Key: key }),
      );
      const body = response.Body as unknown as Readable | undefined;
      if (!body) {
        throw new Error('The storage service sent an empty file');
      }
      body.on('error', (error) => output.destroy(error));
      body.pipe(output);
    } catch (error) {
      output.destroy(error instanceof Error ? error : new Error('Storage error'));
    }
  })();
  return output;
}

export async function fileExists(key: string): Promise<boolean> {
  if (config.storageDriver === 's3') {
    try {
      const { client, sdk } = await s3();
      await client.send(new sdk.HeadObjectCommand({ Bucket: config.s3Bucket, Key: key }));
      return true;
    } catch {
      return false;
    }
  }
  try {
    return (await stat(resolveKey(key))).isFile();
  } catch {
    return false;
  }
}

export async function deleteFile(key: string): Promise<void> {
  if (config.storageDriver === 's3') {
    const { client, sdk } = await s3();
    await client.send(new sdk.DeleteObjectCommand({ Bucket: config.s3Bucket, Key: key }));
    return;
  }
  await unlink(resolveKey(key));
}

export type AllowedMime = 'image/jpeg' | 'image/png' | 'application/pdf';

// Looks at the first bytes of the file, not the name or what the browser claims.
export function detectMime(buffer: Buffer): AllowedMime | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  const pngStart = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(pngStart)) {
    return 'image/png';
  }
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('latin1') === '%PDF-') {
    return 'application/pdf';
  }
  return null;
}

// File: backend/src/storage/files.ts
// END OF FILE