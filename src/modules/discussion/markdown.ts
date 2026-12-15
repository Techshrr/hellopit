import { Marked, type Tokens } from "marked";
import sanitizeHtml from "sanitize-html";
import { resolveMentions } from "@/modules/identity";
import type { Database } from "@/shared/db";
import { highlightCodeToSafeHtml } from "@/shared/markdown/highlight";

export interface SafeMarkdownOptions {
  appOrigin?: string;
  mediaOrigin?: string;
}

export interface RenderedMarkdown {
  html: string;
  externalLinkCount: number;
  externalUrls: string[];
  excerpt: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function tryNormalizeOrigin(raw?: string): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

export function validateSafeUrl(
  rawUrl: string | null | undefined,
  allowedOrigins: { appOrigin: string | null; mediaOrigin: string | null }
): { safeUrl: string | null; isExternal: boolean; isHttpExternal: boolean } {
  if (!rawUrl) {
    return { safeUrl: null, isExternal: false, isHttpExternal: false };
  }

  const trimmed = rawUrl.trim();
  // 剥离空白与控制字符，防范 java\tscript: 等协议混淆绕过
  const normalizedControlFree = trimmed.replace(/[\u0000-\u0020]+/g, "");
  if (!normalizedControlFree) {
    return { safeUrl: null, isExternal: false, isHttpExternal: false };
  }

  if (
    (normalizedControlFree.startsWith("/") && !normalizedControlFree.startsWith("//")) ||
    normalizedControlFree.startsWith("#") ||
    normalizedControlFree.startsWith("?")
  ) {
    return { safeUrl: normalizedControlFree, isExternal: false, isHttpExternal: false };
  }

  let parsed: URL;
  try {
    parsed = new URL(normalizedControlFree);
  } catch {
    return { safeUrl: null, isExternal: false, isHttpExternal: false };
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== "http:" && protocol !== "https:" && protocol !== "mailto:") {
    return { safeUrl: null, isExternal: false, isHttpExternal: false };
  }

  if (protocol === "mailto:") {
    return { safeUrl: parsed.href, isExternal: true, isHttpExternal: false };
  }

  const origin = parsed.origin;
  const isInternal =
    (allowedOrigins.appOrigin !== null && origin === allowedOrigins.appOrigin) ||
    (allowedOrigins.mediaOrigin !== null && origin === allowedOrigins.mediaOrigin);

  return {
    safeUrl: parsed.href,
    isExternal: !isInternal,
    isHttpExternal: !isInternal,
  };
}

/**
 * 双层安全 GFM Markdown 渲染管线（marked 安全 Renderer + sanitize-html 严格白名单）：
 * - 严禁任何原始 HTML、script、事件处理器；
 * - 严格 URL 协议白名单（拒绝 javascript:/data:/vbscript: 等）；
 * - 全部外部链接强制附加 rel="noopener noreferrer ugc nofollow" 并统计外链数。
 */
export function renderSafeMarkdown(
  markdown: string,
  options: SafeMarkdownOptions = {}
): RenderedMarkdown {
  const appOrigin = tryNormalizeOrigin(options.appOrigin);
  const mediaOrigin = tryNormalizeOrigin(options.mediaOrigin);
  const allowedOrigins = { appOrigin, mediaOrigin };
  const externalUrls: string[] = [];

  const marked = new Marked({
    gfm: true,
    breaks: true,
  });

  marked.use({
    renderer: {
      html({ raw }: Tokens.HTML | Tokens.Tag): string {
        return escapeHtml(raw);
      },
      code({ text, lang }: Tokens.Code): string {
        const safeLang = (lang ?? "")
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, "");
        const classAttr = safeLang ? ` class="language-${safeLang}"` : "";
        const highlighted = highlightCodeToSafeHtml(text, safeLang);
        return `<pre class="hp-code"><code${classAttr}>${highlighted}</code></pre>\n`;
      },
      link({ href, title, tokens }: Tokens.Link): string {
        const inner = this.parser.parseInline(tokens);
        const check = validateSafeUrl(href, allowedOrigins);
        if (!check.safeUrl) {
          return `<span class="hp-blocked-url">${inner}</span>`;
        }
        if (check.isHttpExternal) {
          externalUrls.push(check.safeUrl);
        }
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
        const relAttr = check.isExternal
          ? ` target="_blank" rel="noopener noreferrer ugc nofollow"`
          : "";
        return `<a href="${escapeHtml(check.safeUrl)}"${titleAttr}${relAttr}>${inner}</a>`;
      },
      image({ href, title, text }: Tokens.Image): string {
        const check = validateSafeUrl(href, allowedOrigins);
        if (!check.safeUrl || (!check.safeUrl.startsWith("/") && !check.safeUrl.startsWith("http"))) {
          return `<span>${escapeHtml(text || "[已拦截不安全图片]")}</span>`;
        }
        if (check.isHttpExternal) {
          externalUrls.push(check.safeUrl);
        }
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
        return `<img src="${escapeHtml(check.safeUrl)}" alt="${escapeHtml(text)}"${titleAttr} loading="lazy" />`;
      },
    },
  });

  const firstPassHtml = marked.parse(markdown, { async: false });

  const cleanHtml = sanitizeHtml(firstPassHtml, {
    allowedTags: [
      "p",
      "br",
      "blockquote",
      "pre",
      "code",
      "ul",
      "ol",
      "li",
      "strong",
      "em",
      "del",
      "a",
      "img",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "hr",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
      "span",
    ],
    allowedAttributes: {
      a: ["href", "target", "rel", "title"],
      img: ["src", "alt", "title", "loading"],
      code: ["class"],
      pre: ["class"],
      span: ["class"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: {
      img: ["http", "https"],
    },
    allowProtocolRelative: false,
    disallowedTagsMode: "escape",
    transformTags: {
      a: (tagName, attribs) => {
        const href = attribs.href ?? "";
        const check = validateSafeUrl(href, allowedOrigins);
        if (!check.safeUrl) {
          return { tagName: "span", attribs: {} };
        }
        if (check.isExternal) {
          return {
            tagName,
            attribs: {
              ...attribs,
              href: check.safeUrl,
              target: "_blank",
              rel: "noopener noreferrer ugc nofollow",
            },
          };
        }
        return {
          tagName,
          attribs: {
            ...attribs,
            href: check.safeUrl,
          },
        };
      },
    },
  });

  const plainText = cleanHtml
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const excerpt = plainText.slice(0, 160);

  return {
    html: cleanHtml,
    externalLinkCount: externalUrls.length,
    externalUrls,
    excerpt,
  };
}

const PROTECTED_HTML_SEGMENT_RE = /(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>|<a\b[\s\S]*?<\/a>|<[^>]+>)/gi;
const MENTION_TOKEN_RE = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{3,20})\b/g;
const FLOOR_TOKEN_RE = /(^|[^A-Za-z0-9_&#])#([1-9][0-9]{0,5})\b/g;

/**
 * 在已净化的 HTML 文本节点中安全注入 @成员（支持历史别名解析）与 #楼层 引用锚点，
 * 自动跳过 <pre>、<code>、<a> 与任何标签属性内部，严防 HTML 破坏与 XSS。
 */
export async function enhanceDiscussionRefsHtml(
  safeHtml: string,
  db: Database
): Promise<string> {
  const segments = safeHtml.split(PROTECTED_HTML_SEGMENT_RE);
  const candidateMentions = new Set<string>();

  for (let i = 0; i < segments.length; i++) {
    // 偶数位为非标签、非 <pre>/<code>/<a> 的纯文本节点
    if (i % 2 === 1) continue;
    const text = segments[i] ?? "";
    for (const match of text.matchAll(MENTION_TOKEN_RE)) {
      if (match[2]) {
        candidateMentions.add(match[2]);
      }
    }
  }

  const mentionMap =
    candidateMentions.size > 0
      ? await resolveMentions(db, Array.from(candidateMentions))
      : new Map();

  for (let i = 0; i < segments.length; i++) {
    if (i % 2 === 1) continue;
    let text = segments[i] ?? "";

    if (mentionMap.size > 0) {
      text = text.replace(MENTION_TOKEN_RE, (full, prefix: string, rawUsername: string) => {
        const resolved = mentionMap.get(rawUsername.toLowerCase());
        if (!resolved) {
          return full;
        }
        const safeCanonical = escapeHtml(resolved.username);
        const safeRaw = escapeHtml(rawUsername);
        return `${prefix}<a href="/u/${encodeURIComponent(resolved.username)}" class="hp-mention" data-mention-username="${safeCanonical}">@${safeRaw}</a>`;
      });
    }

    text = text.replace(FLOOR_TOKEN_RE, (_full, prefix: string, floorDigits: string) => {
      return `${prefix}<a href="#reply-${floorDigits}" class="hp-floor-ref" data-floor-ref="${floorDigits}">#${floorDigits}</a>`;
    });

    segments[i] = text;
  }

  return segments.join("");
}
