import { describe, expect, it } from "vitest";
import { renderSafeMarkdown } from "@/modules/discussion/markdown";
import { formatCodeLanguageLabel, highlightCodeToSafeHtml } from "@/shared/markdown/highlight";

describe("markdown syntax highlighting & XSS protection", () => {
  it("highlights TypeScript, Bash, SQL and JSON snippets with safe token classes", () => {
    const tsHtml = highlightCodeToSafeHtml(
      `const count: number = 42;\nexport async function runTask(name: string) {\n  // comment\n  return \`ok:\${name}\`;\n}`,
      "ts"
    );
    expect(tsHtml).toContain('<span class="hp-tok-kw">const</span>');
    expect(tsHtml).toContain('<span class="hp-tok-num">42</span>');
    expect(tsHtml).toContain('<span class="hp-tok-kw">export</span>');
    expect(tsHtml).toContain('<span class="hp-tok-fn">runTask</span>');
    expect(tsHtml).toContain('<span class="hp-tok-comment">// comment</span>');
    expect(tsHtml).toContain('<span class="hp-tok-str">');

    const sqlHtml = highlightCodeToSafeHtml(
      `SELECT id, username FROM accounts WHERE status = 'active' -- active only`,
      "sql"
    );
    expect(sqlHtml).toContain('<span class="hp-tok-kw">SELECT</span>');
    expect(sqlHtml).toContain('<span class="hp-tok-kw">FROM</span>');
    expect(sqlHtml).toContain('<span class="hp-tok-str">&#39;active&#39;</span>');
    expect(sqlHtml).toContain('<span class="hp-tok-comment">-- active only</span>');

    expect(formatCodeLanguageLabel("ts")).toBe("TypeScript");
    expect(formatCodeLanguageLabel("sh")).toBe("Shell");
    expect(formatCodeLanguageLabel("")).toBe("文本");
  });

  it("renders fenced code blocks inside <pre class='hp-code'> and neutralizes XSS payloads", () => {
    const md = [
      "安全代码展示：",
      "",
      "```ts",
      'const xss = "<script>alert(1)</script>";',
      "```",
      "",
      '<img src="https://evil.invalid/x.png" onerror="alert(2)" />',
      "",
      "[危险链接](javascript:alert(3))",
    ].join("\n");

    const rendered = renderSafeMarkdown(md, {
      appOrigin: "https://hellopit.com",
    });

    expect(rendered.html).toContain('<pre class="hp-code"><code class="language-ts">');
    expect(rendered.html).toContain('<span class="hp-tok-kw">const</span>');
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).not.toContain("<img");
    expect(rendered.html).toContain("&lt;img");
    expect(rendered.html).not.toContain("javascript:alert");
    expect(rendered.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});
