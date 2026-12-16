import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import scss from "highlight.js/lib/languages/scss";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

let languagesRegistered = false;

function ensureLanguagesRegistered(): void {
  if (languagesRegistered) return;
  hljs.registerLanguage("typescript", typescript);
  hljs.registerLanguage("javascript", javascript);
  hljs.registerLanguage("python", python);
  hljs.registerLanguage("go", go);
  hljs.registerLanguage("rust", rust);
  hljs.registerLanguage("bash", bash);
  hljs.registerLanguage("sql", sql);
  hljs.registerLanguage("json", json);
  hljs.registerLanguage("yaml", yaml);
  hljs.registerLanguage("xml", xml);
  hljs.registerLanguage("css", css);
  hljs.registerLanguage("scss", scss);
  hljs.registerLanguage("dockerfile", dockerfile);
  hljs.registerLanguage("diff", diff);
  hljs.registerLanguage("c", c);
  hljs.registerLanguage("cpp", cpp);
  hljs.registerLanguage("java", java);
  hljs.registerLanguage("markdown", markdown);
  hljs.registerLanguage("ini", ini);
  languagesRegistered = true;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const LANGUAGE_ALIASES: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  typescript: "typescript",
  js: "javascript",
  jsx: "javascript",
  javascript: "javascript",
  py: "python",
  python: "python",
  go: "go",
  golang: "go",
  rs: "rust",
  rust: "rust",
  sh: "bash",
  bash: "bash",
  shell: "bash",
  zsh: "bash",
  sql: "sql",
  json: "json",
  jsonc: "json",
  yml: "yaml",
  yaml: "yaml",
  html: "xml",
  xml: "xml",
  svg: "xml",
  css: "css",
  scss: "scss",
  dockerfile: "dockerfile",
  docker: "dockerfile",
  diff: "diff",
  patch: "diff",
  c: "c",
  cpp: "cpp",
  "c++": "cpp",
  java: "java",
  md: "markdown",
  markdown: "markdown",
  ini: "ini",
  toml: "ini",
  env: "ini",
};

const DISPLAY_LANG_LABELS: Record<string, string> = {
  ts: "TypeScript",
  tsx: "TSX",
  typescript: "TypeScript",
  js: "JavaScript",
  jsx: "JSX",
  javascript: "JavaScript",
  python: "Python",
  py: "Python",
  go: "Go",
  rust: "Rust",
  bash: "Shell",
  sh: "Shell",
  shell: "Shell",
  zsh: "Zsh",
  sql: "SQL",
  json: "JSON",
  yaml: "YAML",
  yml: "YAML",
  html: "HTML",
  xml: "XML",
  css: "CSS",
  scss: "SCSS",
  dockerfile: "Dockerfile",
  diff: "Diff",
  c: "C",
  cpp: "C++",
  java: "Java",
  markdown: "Markdown",
  md: "Markdown",
  ini: "INI",
  toml: "TOML",
};

export function formatCodeLanguageLabel(rawLang?: string): string {
  const norm = (rawLang ?? "").trim().toLowerCase().replace(/^language-/, "");
  if (!norm) return "文本";
  return DISPLAY_LANG_LABELS[norm] ?? norm.toUpperCase();
}

/**
 * 基于 highlight.js/lib/core 的同步语法高亮器，运行在服务端 `sanitize-html` 清洗之前：
 * - 使用真实词法解析输出 `<span class="hljs-*">`，彻底取代脆弱正则染色；
 * - 对未知或纯文本片段严格执行 HTML 实体转义，防止任何标签注入。
 */
export function highlightCodeToSafeHtml(code: string, rawLang?: string): string {
  const norm = (rawLang ?? "").trim().toLowerCase().replace(/^language-/, "");
  if (!norm || norm === "text" || norm === "plain" || norm === "plaintext") {
    return escapeHtml(code);
  }

  ensureLanguagesRegistered();
  const mappedLang = LANGUAGE_ALIASES[norm] ?? norm;
  if (!hljs.getLanguage(mappedLang)) {
    return escapeHtml(code);
  }

  try {
    return hljs.highlight(code, { language: mappedLang, ignoreIllegals: true }).value;
  } catch {
    return escapeHtml(code);
  }
}
