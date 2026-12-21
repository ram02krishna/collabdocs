import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '@collabdocs/shared';
import type { ApiConfig } from '../config.js';
import type { ObjectStorage } from './s3.js';

export class CloudinaryObjectStorage implements ObjectStorage {
  private readonly cloudName: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly folder: string;
  private readonly apiPublicUrl: string;
  private readonly signingSecret: string;

  constructor(
    config: Pick<
      ApiConfig,
      | 'CLOUDINARY_CLOUD_NAME'
      | 'CLOUDINARY_API_KEY'
      | 'CLOUDINARY_API_SECRET'
      | 'CLOUDINARY_FOLDER'
      | 'API_PUBLIC_URL'
      | 'API_PORT'
      | 'JWT_ACCESS_SECRET'
    >,
  ) {
    const cloudName = config.CLOUDINARY_CLOUD_NAME?.trim();
    const apiKey = config.CLOUDINARY_API_KEY?.trim();
    const apiSecret = config.CLOUDINARY_API_SECRET?.trim();
    if (!cloudName || !apiKey || !apiSecret) {
      throw new AppError(
        'Cloudinary is selected (STORAGE_PROVIDER=cloudinary) but CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, or CLOUDINARY_API_SECRET is missing.',
        { statusCode: 500, code: 'INVALID_CONFIG' },
      );
    }
    this.cloudName = cloudName;
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
    this.folder = config.CLOUDINARY_FOLDER.replace(/^\/+|\/+$/g, '') || 'collabdocs';
    this.apiPublicUrl = (config.API_PUBLIC_URL ?? `http://localhost:${config.API_PORT}`).replace(
      /\/+$/,
      '',
    );
    this.signingSecret = config.JWT_ACCESS_SECRET;
  }

  private signProxyParams(objectKey: string, mime: string, exp: number): string {
    return createHmac('sha256', this.signingSecret)
      .update(`${objectKey}:${mime}:${exp}`)
      .digest('hex');
  }

  verifyProxySignature(objectKey: string, mime: string, exp: number, sig: string): boolean {
    if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
      return false;
    }
    const expected = this.signProxyParams(objectKey, mime, exp);
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(sig, 'hex');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  private toPublicId(objectKey: string): string {
    return objectKey.replace(/\.[^/.]+$/, '');
  }

  async presignPut(objectKey: string, mime: string, _sizeBytes: number): Promise<string> {
    const exp = Math.floor(Date.now() / 1000) + 300;
    const sig = this.signProxyParams(objectKey, mime, exp);
    const qs = new URLSearchParams({
      key: objectKey,
      mime,
      exp: String(exp),
      sig,
    });
    return `${this.apiPublicUrl}/api/uploads/proxy?${qs.toString()}`;
  }

  async presignGet(objectKey: string): Promise<string> {
    return `https://res.cloudinary.com/${encodeURIComponent(this.cloudName)}/image/upload/${this.folder}/${objectKey}`;
  }

  async uploadBuffer(objectKey: string, mime: string, data: Buffer): Promise<void> {
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = this.toPublicId(objectKey);
    const paramsToSign = `folder=${this.folder}&overwrite=true&public_id=${publicId}&timestamp=${timestamp}`;
    const signature = createHash('sha1')
      .update(`${paramsToSign}${this.apiSecret}`)
      .digest('hex');

    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(data)], { type: mime }), objectKey.split('/').pop() ?? 'image');
    form.append('api_key', this.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', this.folder);
    form.append('public_id', publicId);
    form.append('overwrite', 'true');
    form.append('signature', signature);

    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(this.cloudName)}/image/upload`,
      { method: 'POST', body: form },
    );

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new AppError(`Cloudinary upload failed (${res.status})`, {
        statusCode: 502,
        code: 'UPLOAD_FAILED',
        details: detail.slice(0, 200),
      });
    }
  }
}
