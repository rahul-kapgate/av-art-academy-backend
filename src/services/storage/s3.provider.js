import { readBoundedBody } from "./read-bounded-body.js";

// Lazy imports keep the existing auth/course APIs independent from storage setup.
let sdkPromise;
function loadSdk() {
  return sdkPromise ??= Promise.all([
    import("@aws-sdk/client-s3"),
    import("@aws-sdk/s3-request-presigner"),
  ]);
}
const clients = new Map();

export async function s3Provider(config) {
  const [sdk, { getSignedUrl }] = await loadSdk();
  let client = clients.get(config.provider);
  if (!client) {
    client = new sdk.S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      // Use basic S3 compatibility rather than optional AWS-specific checksums.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      maxAttempts: 2,
    });
    clients.set(config.provider, client);
  }
  const send = command => client.send(command, { abortSignal: AbortSignal.timeout(60000) });
  const location = object => ({ Bucket: object.storageBucket, Key: object.objectKey });
  return {
    uploadFile: (object, bytes, mimeType) => send(new sdk.PutObjectCommand({
      ...location(object), Body: bytes, ContentType: mimeType,
      ContentLength: bytes.length, CacheControl: "private, no-store",
    })),
    deleteFile: object => send(new sdk.DeleteObjectCommand(location(object))),
    getSignedUrl: (object, expiresIn, options) => getSignedUrl(client, new sdk.GetObjectCommand({
      ...location(object),
      ...(options?.downloadName ? {
        ResponseContentDisposition: "attachment; filename*=UTF-8''" + encodeURIComponent(options.downloadName).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16)),
      } : {}),
    }), { expiresIn }),
    async readFile(object, limit) {
      // Read the exact stored Bucket and Key via the authenticated S3 SDK.
      // Do not use a presigned browser URL or response-* overrides.
      const result = await send(new sdk.GetObjectCommand(location(object)));
      return readBoundedBody(result.Body, limit, result.ContentLength);
    },
    getFileMetadata: object => send(new sdk.HeadObjectCommand(location(object))),
  };
}
