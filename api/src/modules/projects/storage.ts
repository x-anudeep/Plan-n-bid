import { createWriteStream } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/**
 * The one place project files are stored. Development: local disk under `root`.
 * Swap this function for S3/Azure later without touching the routes.
 */
export async function storeFile(root: string, key: string, stream: Readable): Promise<{ sizeBytes: number }> {
  const base = resolve(root);
  const path = resolve(base, key);
  if (!path.startsWith(base + sep)) throw new Error('Bad storage key');
  await mkdir(dirname(path), { recursive: true });
  await pipeline(stream, createWriteStream(path));
  return { sizeBytes: (await stat(path)).size };
}

export async function deleteStoredFile(root: string, key: string): Promise<void> {
  const base = resolve(root);
  const path = resolve(base, key);
  if (path.startsWith(base + sep)) await rm(path, { force: true });
}

/** Storage key: tenant/project/random, never the user's file name. */
export function storageKey(tenantId: string, projectId: string, fileId: string) {
  return join(tenantId, projectId, fileId);
}
