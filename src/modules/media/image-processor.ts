import sharp, { type Metadata } from "sharp";
import { MediaError } from "./errors";

export type AllowedMagicFormat = "png" | "jpeg" | "webp" | "gif";

export interface ImageProcessOptions {
  maxBytes?: number;
  maxDimension?: number;
}

export interface ProcessedImageResult {
  buffer: Uint8Array;
  contentType: "image/webp";
  extension: "webp";
  width: number;
  height: number;
  sizeBytes: number;
  sourceFormat: AllowedMagicFormat;
}

function isLikelySvgOrXml(buffer: Uint8Array): boolean {
  const sample = Buffer.from(buffer.subarray(0, 512))
    .toString("utf8")
    .replace(/^\uFEFF/, "")
    .trimStart()
    .toLowerCase();

  return (
    sample.startsWith("<svg") ||
    sample.startsWith("<!doctype svg") ||
    (sample.startsWith("<?xml") && sample.includes("<svg"))
  );
}

/**
 * 严格基于文件头魔数（Magic Bytes）识别图片格式，拒绝 SVG 及伪装文件。
 */
export function detectImageFormatByMagicBytes(buffer: Uint8Array): AllowedMagicFormat {
  if (buffer.byteLength === 0) {
    throw new MediaError("EMPTY_FILE", 400, "上传图片内容不能为空");
  }

  if (isLikelySvgOrXml(buffer)) {
    throw new MediaError("SVG_NOT_ALLOWED", 400, "V1 严禁上传 SVG 格式图片");
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.byteLength >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }

  // JPEG: FF D8 FF
  if (
    buffer.byteLength >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "jpeg";
  }

  // GIF: GIF87a / GIF89a
  if (buffer.byteLength >= 6) {
    const header = Buffer.from(buffer.subarray(0, 6)).toString("ascii");
    if (header === "GIF87a" || header === "GIF89a") {
      return "gif";
    }
  }

  // WebP: RIFF....WEBP
  if (buffer.byteLength >= 12) {
    const riff = Buffer.from(buffer.subarray(0, 4)).toString("ascii");
    const webp = Buffer.from(buffer.subarray(8, 12)).toString("ascii");
    if (riff === "RIFF" && webp === "WEBP") {
      return "webp";
    }
  }

  throw new MediaError(
    "UNSUPPORTED_IMAGE_FORMAT",
    400,
    "仅支持真实 PNG、JPEG、WebP 或 GIF 图片"
  );
}

/**
 * 对上传图片执行魔数识别、真实像素解码（防像素炸弹）、尺寸校验并重编码为无 EXIF/GPS 的 WebP。
 */
export async function processUploadedImage(
  inputBuffer: Uint8Array,
  options: ImageProcessOptions = {}
): Promise<ProcessedImageResult> {
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
  const maxDimension = options.maxDimension ?? 4096;
  const maxPixels = maxDimension * maxDimension;

  if (inputBuffer.byteLength > maxBytes) {
    throw new MediaError(
      "FILE_TOO_LARGE",
      413,
      `图片大小超出限制（最大允许 ${Math.round(maxBytes / (1024 * 1024))} MB）`
    );
  }

  const magicFormat = detectImageFormatByMagicBytes(inputBuffer);
  const rawBuffer = Buffer.from(inputBuffer);

  let metadata: Metadata;
  try {
    metadata = await sharp(rawBuffer, {
      limitInputPixels: maxPixels,
      failOn: "error",
    }).metadata();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.toLowerCase().includes("pixel limit")) {
      throw new MediaError(
        "IMAGE_DIMENSIONS_EXCEEDED",
        400,
        `图片像素尺寸过大（单边或总像素超过上限）`
      );
    }
    throw new MediaError("INVALID_IMAGE_DECODE", 400, "图片解码失败或已损坏");
  }

  if (metadata.format !== magicFormat) {
    throw new MediaError(
      "IMAGE_FORMAT_MISMATCH",
      400,
      "图片真实解码格式与文件头不匹配"
    );
  }

  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (width <= 0 || height <= 0 || width > maxDimension || height > maxDimension) {
    throw new MediaError(
      "IMAGE_DIMENSIONS_EXCEEDED",
      400,
      `图片宽高不得超过 ${maxDimension}x${maxDimension}`
    );
  }

  try {
    // rotate() 根据 EXIF 修正方向后再输出无任何 EXIF/GPS/XMP/IPTC 的全新 WebP
    const { data, info } = await sharp(rawBuffer, {
      limitInputPixels: maxPixels,
      failOn: "error",
    })
      .rotate()
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });

    return {
      buffer: new Uint8Array(data),
      contentType: "image/webp",
      extension: "webp",
      width: info.width,
      height: info.height,
      sizeBytes: data.byteLength,
      sourceFormat: magicFormat,
    };
  } catch {
    throw new MediaError("IMAGE_REENCODE_FAILED", 400, "图片安全重编码失败");
  }
}
