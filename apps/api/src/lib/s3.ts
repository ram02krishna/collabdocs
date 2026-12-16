import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { ApiConfig } from '../config.js';

export interface ObjectStorage {
  presignPut(objectKey: string, mime: string, sizeBytes: number): Promise<string>;
  presignGet(objectKey: string): Promise<string>;
}

export class S3ObjectStorage implements ObjectStorage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(
    config: Pick<
      ApiConfig,
      | 'S3_ENDPOINT'
      | 'S3_PUBLIC_ENDPOINT'
      | 'S3_REGION'
      | 'S3_BUCKET'
      | 'S3_ACCESS_KEY'
      | 'S3_SECRET_KEY'
    >,
  ) {
    this.bucket = config.S3_BUCKET;
    // Sign against the public endpoint when provided so browser PUT/GET signatures match Host header.
    const endpoint = config.S3_PUBLIC_ENDPOINT ?? config.S3_ENDPOINT;
    this.client = new S3Client({
      region: config.S3_REGION,
      endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.S3_ACCESS_KEY,
        secretAccessKey: config.S3_SECRET_KEY,
      },
    });
  }

  async presignPut(objectKey: string, mime: string, sizeBytes: number): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: objectKey,
      ContentType: mime,
      ContentLength: sizeBytes,
    });
    return getSignedUrl(this.client, command, { expiresIn: 300 });
  }

  async presignGet(objectKey: string): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: objectKey,
    });
    return getSignedUrl(this.client, command, { expiresIn: 300 });
  }
}
