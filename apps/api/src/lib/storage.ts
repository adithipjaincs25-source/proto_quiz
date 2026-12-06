import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface StoredAsset {
  data: Buffer;
  contentType: string;
}

export interface AssetStorage {
  getFile(key: string): Promise<StoredAsset | null>;
  putFile(key: string, data: Buffer, contentType: string): Promise<void>;
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

export class LocalDiskAssetStorage implements AssetStorage {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  private resolveSafePath(key: string): string {
    const cleanKey = key.replace(/^\/+/, '');
    if (!/^[a-zA-Z0-9._/-]+$/.test(cleanKey) || cleanKey.includes('..')) {
      throw new Error('Invalid asset key');
    }
    const target = path.resolve(this.baseDir, cleanKey);
    if (!target.startsWith(`${this.baseDir}${path.sep}`) && target !== this.baseDir) {
      throw new Error('Path traversal rejected');
    }
    return target;
  }

  async getFile(key: string): Promise<StoredAsset | null> {
    try {
      const target = this.resolveSafePath(key);
      const data = await fs.readFile(target);
      const ext = path.extname(target).toLowerCase();
      return {
        data,
        contentType: MIME_BY_EXT[ext] ?? 'application/octet-stream',
      };
    } catch {
      return null;
    }
  }

  async putFile(key: string, data: Buffer): Promise<void> {
    const target = this.resolveSafePath(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
  }
}

export const ASSET_URL_TTL_SECONDS = 5 * 60; // 5 minutes

export function signAssetParams(params: {
  fileId: string;
  teamId: string;
  expMs: number;
  secret: string;
}): string {
  const payload = `${params.fileId}:${params.teamId}:${params.expMs}`;
  return crypto.createHmac('sha256', params.secret).update(payload, 'utf8').digest('hex');
}

export function verifyAssetSignature(params: {
  fileId: string;
  teamId: string;
  expMs: number;
  sig: string;
  secret: string;
  nowMs?: number;
}): boolean {
  const now = params.nowMs ?? Date.now();
  if (!Number.isFinite(params.expMs) || params.expMs <= now) {
    return false;
  }
  const expected = signAssetParams({
    fileId: params.fileId,
    teamId: params.teamId,
    expMs: params.expMs,
    secret: params.secret,
  });

  const bufA = Buffer.from(expected, 'utf8');
  const bufB = Buffer.from(params.sig, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
