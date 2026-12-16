import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  BRAND_ASSET_SLOTS,
  BRAND_ASSET_SPECS,
  BrandAssetError,
  buildBrandAssetUrl,
  createEmptyPublicSiteBranding,
  isBrandAssetSlot,
  processBrandAssetUpload,
} from "@/shared/branding";

describe("网站动态品牌资产规格与安全处理器 (site-branding)", () => {
  it("定义完整 5 个品牌资产槽位且拒绝非法槽位名称", () => {
    expect(BRAND_ASSET_SLOTS).toEqual([
      "logo_light",
      "logo_dark",
      "favicon",
      "email_logo",
      "og_image",
    ]);
    for (const slot of BRAND_ASSET_SLOTS) {
      expect(isBrandAssetSlot(slot)).toBe(true);
      expect(BRAND_ASSET_SPECS[slot].maxBytes).toBeGreaterThan(0);
    }
    expect(isBrandAssetSlot("evil_svg")).toBe(false);
    expect(isBrandAssetSlot("")).toBe(false);

    const empty = createEmptyPublicSiteBranding();
    expect(empty.updatedAt).toBeNull();
    expect(empty.assets.logo_light).toBeNull();
    expect(buildBrandAssetUrl("logo_light", "abc123456789")).toBe(
      "/api/v1/branding/assets/logo_light?v=abc123456789"
    );
  });

  it("严格拒绝 SVG / HTML / 脚本载荷以及伪装文件头", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    await expect(processBrandAssetUpload("logo_light", svg)).rejects.toMatchObject({
      code: "SVG_NOT_ALLOWED",
      status: 400,
    });

    const html = Buffer.from("<!DOCTYPE html><html><script>alert(1)</script></html>");
    await expect(processBrandAssetUpload("favicon", html)).rejects.toMatchObject({
      code: "SVG_NOT_ALLOWED",
      status: 400,
    });

    const fakePng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from("not-a-real-png-payload"),
    ]);
    await expect(processBrandAssetUpload("logo_light", fakePng)).rejects.toBeInstanceOf(BrandAssetError);
  });

  it("强制校验尺寸范围与大小限制，并剥离 EXIF 后生成带版本哈希的安全 PNG / JPEG", async () => {
    const tooSmall = await sharp({
      create: { width: 8, height: 8, channels: 4, background: { r: 59, g: 91, b: 219, alpha: 1 } },
    })
      .png()
      .toBuffer();

    await expect(processBrandAssetUpload("logo_light", tooSmall)).rejects.toMatchObject({
      code: "BRAND_IMAGE_DIMENSIONS_INVALID",
      status: 400,
    });

    const validLogoPng = await sharp({
      create: { width: 180, height: 48, channels: 4, background: { r: 22, g: 32, b: 51, alpha: 1 } },
    })
      .withMetadata({ exif: { IFD0: { ImageDescription: "SENSITIVE_GPS_TAG" } } })
      .png()
      .toBuffer();

    const processedLogo = await processBrandAssetUpload("logo_light", validLogoPng);
    expect(processedLogo.contentType).toBe("image/png");
    expect(processedLogo.width).toBe(180);
    expect(processedLogo.height).toBe(48);
    expect(processedLogo.version).toMatch(/^[a-f0-9]{12}$/);
    const reReadLogoMeta = await sharp(Buffer.from(processedLogo.buffer)).metadata();
    expect(reReadLogoMeta.exif).toBeUndefined();

    const validOgJpeg = await sharp({
      create: { width: 1200, height: 630, channels: 3, background: { r: 59, g: 91, b: 219 } },
    })
      .withMetadata({ exif: { IFD0: { Artist: "SecretAuthor" } } })
      .jpeg({ quality: 90 })
      .toBuffer();

    const processedOg = await processBrandAssetUpload("og_image", validOgJpeg);
    expect(processedOg.contentType).toBe("image/jpeg");
    expect(processedOg.width).toBe(1200);
    expect(processedOg.height).toBe(630);
    const ogMeta = await sharp(Buffer.from(processedOg.buffer)).metadata();
    expect(ogMeta.exif).toBeUndefined();
  });
});
