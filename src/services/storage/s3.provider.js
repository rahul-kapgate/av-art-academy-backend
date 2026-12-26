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
    getSignedUrl: (object, expiresIn) => getSignedUrl(client, new sdk.GetObjectCommand(location(object)), { expiresIn }),
    getFileMetadata: object => send(new sdk.HeadObjectCommand(location(object))),
  };
}
