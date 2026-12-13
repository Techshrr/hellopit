export const MEDIA_MODULE = "media" as const;

export { MediaError } from "./errors";
export {
  detectImageFormatByMagicBytes,
  processUploadedImage,
  type AllowedMagicFormat,
  type ImageProcessOptions,
  type ProcessedImageResult,
} from "./image-processor";
export { getMediaDeps } from "./runtime";
export {
  cleanupOrphanMediaAssets,
  listMediaAssetsByPublicIds,
  markMediaAssetsReferenced,
  purgeMediaAssetsByTarget,
  uploadImageAsset,
  type MediaDeps,
  type PublicMediaAsset,
} from "./service";
