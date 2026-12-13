import http from "node:http";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  detectImageFormatByMagicBytes,
  processUploadedImage,
} from "@/modules/media";
import { S3ObjectStorageAdapter } from "@/shared/adapters";

describe("T08 Media 图片安全校验、去 EXIF 与 S3 SigV4 单元测试", () => {
  it("应正确识别真实 PNG/JPEG/WebP 魔数，并拒绝 SVG 与伪造魔数文件", async () => {
    const pngBuf = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 10, g: 20, b: 30 } },
    })
      .png()
      .toBuffer();

    expect(detectImageFormatByMagicBytes(pngBuf)).toBe("png");

    const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(() => detectImageFormatByMagicBytes(svgBytes)).toThrowError(/SVG/);

    const xmlSvgBytes = Buffer.from('<?xml version="1.0"?><svg></svg>');
    expect(() => detectImageFormatByMagicBytes(xmlSvgBytes)).toThrowError(/SVG/);

    const fakePng = Buffer.from("THIS_IS_A_TEXT_FILE_NAMED_IMAGE_PNG");
    expect(() => detectImageFormatByMagicBytes(fakePng)).toThrowError(/PNG/);
  });

  it("含 EXIF/相机信息的 JPEG 重编码为 WebP 后必须彻底剥离敏感元数据，并拦截超限像素", async () => {
    const jpegWithExif = await sharp({
      create: { width: 64, height: 48, channels: 3, background: { r: 120, g: 80, b: 200 } },
    })
      .jpeg()
      .withMetadata({
        exif: {
          IFD0: {
            Make: "TestCameraBrand",
            Model: "SecretGPSModel999",
            Copyright: "SensitiveOwnerInfo",
          },
        },
      })
      .toBuffer();

    const inputMeta = await sharp(jpegWithExif).metadata();
    expect(inputMeta.exif).toBeDefined();
    expect(jpegWithExif.toString("latin1")).toContain("SecretGPSModel999");

    const processed = await processUploadedImage(jpegWithExif, {
      maxBytes: 1024 * 1024,
      maxDimension: 128,
    });

    expect(processed.contentType).toBe("image/webp");
    expect(processed.width).toBe(64);
    expect(processed.height).toBe(48);

    const outMeta = await sharp(Buffer.from(processed.buffer)).metadata();
    expect(outMeta.format).toBe("webp");
    expect(outMeta.exif).toBeUndefined();
    expect(outMeta.xmp).toBeUndefined();
    expect(outMeta.iptc).toBeUndefined();
    expect(Buffer.from(processed.buffer).toString("latin1")).not.toContain("SecretGPSModel999");

    // 尺寸超限拦截
    await expect(
      processUploadedImage(jpegWithExif, { maxDimension: 32 })
    ).rejects.toMatchObject({ code: "IMAGE_DIMENSIONS_EXCEEDED", status: 400 });

    // 伪造头部（PNG 魔数后拼接垃圾字节导致解码失败）拦截
    const spoofedPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from("corrupted-payload"),
    ]);
    await expect(processUploadedImage(spoofedPng)).rejects.toMatchObject({
      code: "INVALID_IMAGE_DECODE",
      status: 400,
    });
  });

  it("S3ObjectStorageAdapter 应生成合法 AWS4-HMAC-SHA256 签名完成 PUT/HEAD/GET/DELETE 并返回隔离域名 URL", async () => {
    const objects = new Map<string, { body: Buffer; contentType: string }>();
    const authHeadersSeen: string[] = [];

    const mockS3 = http.createServer((req, res) => {
      const authHeader = req.headers.authorization ?? "";
      authHeadersSeen.push(authHeader);
      const url = new URL(req.url ?? "/", "http://127.0.0.1");

      if (!authHeader.startsWith("AWS4-HMAC-SHA256 ") || !req.headers["x-amz-date"]) {
        res.writeHead(403).end("Missing SigV4");
        return;
      }

      if (req.method === "PUT") {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          objects.set(url.pathname, {
            body: Buffer.concat(chunks),
            contentType: req.headers["content-type"] ?? "application/octet-stream",
          });
          res.writeHead(200).end();
        });
        return;
      }

      if (req.method === "HEAD") {
        res.writeHead(objects.has(url.pathname) ? 200 : 404).end();
        return;
      }

      if (req.method === "GET") {
        const item = objects.get(url.pathname);
        if (!item) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { "Content-Type": item.contentType }).end(item.body);
        return;
      }

      if (req.method === "DELETE") {
        objects.delete(url.pathname);
        res.writeHead(204).end();
        return;
      }

      res.writeHead(405).end();
    });

    await new Promise<void>((resolve) => mockS3.listen(0, "127.0.0.1", resolve));
    const addr = mockS3.address() as { port: number };

    try {
      const adapter = new S3ObjectStorageAdapter({
        endpoint: `http://127.0.0.1:${addr.port}`,
        region: "us-east-1",
        bucket: "hellopit-media",
        accessKeyId: "AKIA_TEST",
        secretAccessKey: "SECRET_TEST",
        publicBaseUrl: "https://media-cdn.hellopit.example",
        forcePathStyle: true,
      });

      const payload = new Uint8Array([1, 2, 3, 4]);
      const meta = await adapter.putObject({
        key: "images/2026/12/abc123def456.webp",
        body: payload,
        contentType: "image/webp",
      });

      expect(meta.url).toBe("https://media-cdn.hellopit.example/images/2026/12/abc123def456.webp");
      expect(await adapter.exists("images/2026/12/abc123def456.webp")).toBe(true);

      const downloaded = await adapter.getObject("images/2026/12/abc123def456.webp");
      expect(Array.from(downloaded ?? [])).toEqual([1, 2, 3, 4]);

      await adapter.deleteObject("images/2026/12/abc123def456.webp");
      expect(await adapter.exists("images/2026/12/abc123def456.webp")).toBe(false);
      expect(authHeadersSeen.length).toBe(5);
    } finally {
      await new Promise<void>((resolve) => mockS3.close(() => resolve()));
    }
  });
});
