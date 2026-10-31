export type StorageConfig = {
  /** R2 S3 endpoint, e.g. `https://<account>.r2.cloudflarestorage.com`. */
  endpoint: string | null;
  bucket: string | null;
  accessKeyId: string | null;
  secretAccessKey: string | null;
  /**
   * Public read base, e.g. `https://pub-xxxx.r2.dev` or a custom domain.
   * Object URLs handed to the browser are `${publicBaseUrl}/${key}`.
   */
  publicBaseUrl: string | null;
};
