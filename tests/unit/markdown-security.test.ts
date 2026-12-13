import { describe, expect, it } from "vitest";
import { renderSafeMarkdown } from "@/modules/discussion";

describe("T09 GFM Markdown 安全净化与 XSS/协议拦截单元测试", () => {
  const opts = {
    appOrigin: "https://hellopit.example",
    mediaOrigin: "https://cdn.hellopit.invalid",
  };

  it("应彻底转义原始 HTML、script、iframe 与事件处理器 XSS 载荷", () => {
    const dirty = [
      '正常段落 <script>alert("xss")</script>',
      "",
      '<img src="x" onerror="alert(1)" />',
      "",
      '<iframe src="https://evil.example"></iframe>',
      "",
      '<div onclick="alert(2)">点我</div>',
      "",
      '![恶意属性逃逸](https://cdn.hellopit.invalid/a.webp "t\\" onerror=\\"alert(3)")',
    ].join("\n");

    const rendered = renderSafeMarkdown(dirty, opts);
    expect(rendered.html).not.toContain("<script");
    expect(rendered.html).not.toContain("<iframe");
    expect(rendered.html).not.toContain("<div");
    expect(rendered.html).not.toMatch(/<[a-z]+(?:\s+[a-z-]+="[^"]*")*\s+on[a-z]+\s*=/i);
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.html).toContain("&lt;img src=");
    expect(rendered.html).toContain('title="t&quot; onerror=&quot;alert(3)"');
  });

  it("应拦截 javascript:/data:/vbscript: 危险协议，并对合法外链附加安全 rel 属性", () => {
    const md = [
      "[恶意JS](javascript:alert(1))",
      "[混淆JS](java\tscript:alert(2))",
      "[恶意Data](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)",
      "[恶意VBS](vbscript:msgbox(1))",
      "[站内话题](/t/abc123def456)",
      "[外链站点](https://example.org/docs)",
      "![上传配图](https://cdn.hellopit.invalid/images/2026/12/abc123def456.webp)",
    ].join("\n\n");

    const rendered = renderSafeMarkdown(md, opts);
    expect(rendered.html.toLowerCase()).not.toContain("javascript:");
    expect(rendered.html.toLowerCase()).not.toContain("vbscript:");
    expect(rendered.html.toLowerCase()).not.toContain("data:text/html");

    // 站内路径与隔离 CDN 图片不计入第三方外链
    expect(rendered.html).toContain('href="/t/abc123def456"');
    expect(rendered.html).toContain('src="https://cdn.hellopit.invalid/images/2026/12/abc123def456.webp"');
    expect(rendered.externalLinkCount).toBe(1);
    expect(rendered.externalUrls).toEqual(["https://example.org/docs"]);
    expect(rendered.html).toContain('rel="noopener noreferrer ugc nofollow"');
    expect(rendered.html).toContain('target="_blank"');
  });

  it("应支持 GFM 表格与代码块安全渲染", () => {
    const md = [
      "```ts",
      "const x: number = 1 < 2 ? 3 : 4;",
      "```",
      "",
      "| 列A | 列B |",
      "| --- | --- |",
      "| 1 | 2 |",
    ].join("\n");

    const rendered = renderSafeMarkdown(md, opts);
    expect(rendered.html).toContain('<pre class="hp-code"><code class="language-ts">');
    expect(rendered.html).toContain("<table>");
    expect(rendered.html).toContain("<th>列A</th>");
  });
});
