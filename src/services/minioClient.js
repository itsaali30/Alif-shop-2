const Minio = require('minio');
const { Readable } = require('stream');

const MINIO_ENDPOINT = process.env.MINIO_ENDPOINT || 'localhost';
const MINIO_PORT = parseInt(process.env.MINIO_PORT || '9000', 10);
const MINIO_USE_SSL = process.env.MINIO_USE_SSL === 'true';
const MINIO_ACCESS_KEY = process.env.MINIO_ACCESS_KEY || 'admin';
const MINIO_SECRET_KEY = process.env.MINIO_SECRET_KEY || 'admin123';
const MINIO_PUBLIC_URL = (process.env.MINIO_PUBLIC_URL || 'http://localhost:9000').replace(/\/$/, '');

const BUCKETS = {
  PRODUCTS: 'product-images',
  CATEGORIES: 'category-banners',
  AVATARS: 'user-avatars',
  REPLACEMENTS: 'replacement-proofs'
};

let minioClient = null;
try {
  minioClient = new Minio.Client({
    endPoint: MINIO_ENDPOINT,
    port: MINIO_PORT,
    useSSL: MINIO_USE_SSL,
    accessKey: MINIO_ACCESS_KEY,
    secretKey: MINIO_SECRET_KEY
  });
} catch (err) {
  console.warn('⚠️ MinIO client init error:', err.message);
}

async function ensureBucket(bucketName) {
  if (!minioClient) return false;
  try {
    const exists = await minioClient.bucketExists(bucketName);
    if (!exists) {
      await minioClient.makeBucket(bucketName);
    }
    const policy = {
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Principal: '*',
          Action: ['s3:GetObject'],
          Resource: [`arn:aws:s3:::${bucketName}/*`]
        }
      ]
    };
    await minioClient.setBucketPolicy(bucketName, JSON.stringify(policy));
    return true;
  } catch (err) {
    console.warn(`⚠️ MinIO ensureBucket(${bucketName}) warning:`, err.message);
    return false;
  }
}

async function initMinioBuckets() {
  for (const bucket of Object.values(BUCKETS)) {
    await ensureBucket(bucket);
  }
}

function getPublicUrl(bucket, objectName) {
  return `${MINIO_PUBLIC_URL}/${bucket}/${encodeURIComponent(objectName).replace(/%2F/g, '/')}`;
}

async function uploadBuffer(bucket, objectName, buffer, contentType = 'application/octet-stream') {
  if (!minioClient) {
    return `/media/${bucket}/${objectName}`;
  }
  await ensureBucket(bucket);
  await minioClient.putObject(bucket, objectName, buffer, buffer.length, {
    'Content-Type': contentType
  });
  return getPublicUrl(bucket, objectName);
}

async function uploadBase64(bucket, objectName, dataUrl) {
  const matches = /^data:([A-Za-z-+\/]+);base64,(.+)$/.exec(dataUrl || '');
  if (!matches) {
    throw new Error('Invalid base64 image payload');
  }
  const contentType = matches[1];
  const buffer = Buffer.from(matches[2], 'base64');
  return uploadBuffer(bucket, objectName, buffer, contentType);
}

async function getPresignedUploadUrl(bucket, objectName, expirySeconds = 300) {
  if (!minioClient) return null;
  await ensureBucket(bucket);
  const rawUrl = await minioClient.presignedPutObject(bucket, objectName, expirySeconds);
  // Rewrite internal docker hostname (e.g. minio:9000) to browser-reachable public URL
  return rawUrl.replace(/^https?:\/\/[^/]+/, MINIO_PUBLIC_URL);
}

async function getObjectStream(bucket, objectName) {
  if (!minioClient) throw new Error('MinIO client unavailable');
  return minioClient.getObject(bucket, objectName);
}

function buildSvgBadge(title, subtitle, bg1, bg2, emoji) {
  const safeTitle = String(title).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const safeSub = String(subtitle).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="320" viewBox="0 0 400 320">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${bg1}"/>
      <stop offset="100%" stop-color="${bg2}"/>
    </linearGradient>
  </defs>
  <rect width="400" height="320" rx="28" fill="url(#g)"/>
  <circle cx="200" cy="126" r="68" fill="rgba(255,255,255,0.88)"/>
  <text x="200" y="148" font-size="64" text-anchor="middle" font-family="Segoe UI Emoji, Apple Color Emoji, sans-serif">${emoji}</text>
  <text x="200" y="238" font-size="24" font-weight="700" fill="#111827" text-anchor="middle" font-family="Inter, Arial, sans-serif">${safeTitle}</text>
  <text x="200" y="270" font-size="15" font-weight="600" fill="#374151" text-anchor="middle" font-family="Inter, Arial, sans-serif">${safeSub}</text>
</svg>`;
}

async function seedSvgAsset(bucket, objectName, title, subtitle, bg1, bg2, emoji) {
  const svg = buildSvgBadge(title, subtitle, bg1, bg2, emoji);
  const buffer = Buffer.from(svg, 'utf8');
  return uploadBuffer(bucket, objectName, buffer, 'image/svg+xml');
}

module.exports = {
  minioClient,
  BUCKETS,
  MINIO_PUBLIC_URL,
  initMinioBuckets,
  getPublicUrl,
  uploadBuffer,
  uploadBase64,
  getPresignedUploadUrl,
  getObjectStream,
  seedSvgAsset,
  Readable
};
