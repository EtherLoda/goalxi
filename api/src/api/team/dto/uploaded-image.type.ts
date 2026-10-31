/**
 * The slice of a multer file we actually use.
 *
 * Declared here instead of pulling `@types/multer`: adding a dev dependency to
 * this workspace relinks native modules that the dev server holds open (see
 * the note in `storage.service.ts`), and one three-field interface is cheaper
 * than that dance.
 */
export interface UploadedImage {
  buffer: Buffer;
  mimetype: string;
  size: number;
  originalname?: string;
}
