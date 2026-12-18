import { createHash, createHmac } from 'node:crypto';
import { ProductionError } from './errors';

export interface S3DriverConfig {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

export function getS3Config(): S3DriverConfig | null {
  if (process.env.SHOWREEL_STORAGE_BACKEND !== 's3') return null;
  const endpoint = process.env.SHOWREEL_S3_ENDPOINT?.trim().replace(/\/+$/, '');
  const bucket = process.env.SHOWREEL_S3_BUCKET?.trim();
  const region = process.env.SHOWREEL_S3_REGION?.trim() || 'auto';
  const accessKeyId = process.env.SHOWREEL_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.SHOWREEL_S3_SECRET_ACCESS_KEY?.trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new ProductionError('S3 storage requires SHOWREEL_S3_ENDPOINT, SHOWREEL_S3_BUCKET, SHOWREEL_S3_ACCESS_KEY_ID, and SHOWREEL_S3_SECRET_ACCESS_KEY.', 'INVALID_STORAGE_CONFIG', 503);
  }
  return { endpoint, bucket, region, accessKeyId, secretAccessKey };
}

export class S3StorageDriver {
  constructor(private readonly cfg: S3DriverConfig) {}

  private signRequest(method: 'GET' | 'PUT' | 'DELETE', key: string, body: Uint8Array = new Uint8Array(0)) {
    const cleanKey = key.replace(/^\/+/, '');
    const url = new URL(`${this.cfg.endpoint}/${encodeURIComponent(this.cfg.bucket)}/${cleanKey.split('/').map(encodeURIComponent).join('/')}`);
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(body);
    const canonicalHeaders = `host:${url.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
    const canonicalRequest = [method, url.pathname, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
    const credentialScope = `${dateStamp}/${this.cfg.region}/s3/aws4_request`;
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
    const kDate = hmac(`AWS4${this.cfg.secretAccessKey}`, dateStamp);
    const kRegion = hmac(kDate, this.cfg.region);
    const kService = hmac(kRegion, 's3');
    const kSigning = hmac(kService, 'aws4_request');
    const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');
    const authorization = `AWS4-HMAC-SHA256 Credential=${this.cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return {
      url,
      headers: {
        'x-amz-date': amzDate,
        'x-amz-content-sha256': payloadHash,
        Authorization: authorization,
      },
    };
  }

  async putObject(key: string, buffer: Uint8Array, contentType = 'application/octet-stream'): Promise<void> {
    const { url, headers } = this.signRequest('PUT', key, buffer);
    const res = await fetch(url, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': contentType },
      body: Buffer.from(buffer),
      signal: AbortSignal.timeout(30_000),
      redirect: 'error',
    });
    if (!res.ok) throw new ProductionError(`S3 upload failed (HTTP ${res.status}).`, 'STORAGE_UPLOAD_FAILED', 502);
  }

  async getObject(key: string): Promise<Buffer> {
    const { url, headers } = this.signRequest('GET', key);
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(30_000),
      redirect: 'error',
    });
    if (res.status === 404) throw new ProductionError('Workspace asset is unavailable.', 'ASSET_UNAVAILABLE', 404);
    if (!res.ok) throw new ProductionError(`S3 read failed (HTTP ${res.status}).`, 'STORAGE_READ_FAILED', 502);
    return Buffer.from(await res.arrayBuffer());
  }

  async deleteObject(key: string): Promise<void> {
    const { url, headers } = this.signRequest('DELETE', key);
    const res = await fetch(url, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(30_000),
      redirect: 'error',
    });
    if (!res.ok && res.status !== 404) {
      throw new ProductionError(`S3 delete failed (HTTP ${res.status}).`, 'STORAGE_DELETE_FAILED', 502);
    }
  }
}
