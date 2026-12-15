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
  tsx: "tsx",
  typescript: "typescript",
  js: "javascript",
  jsx: "jsx",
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
  yml: "yaml",
  yaml: "yaml",
  html: "html",
  xml: "xml",
  css: "css",
  scss: "scss",
  dockerfile: "dockerfile",
  docker: "dockerfile",
  diff: "diff",
  c: "c",
  cpp: "cpp",
  java: "java",
  md: "markdown",
  markdown: "markdown",
};

const DISPLAY_LANG_LABELS: Record<string, string> = {
  typescript: "TypeScript",
  tsx: "TSX",
  javascript: "JavaScript",
  jsx: "JSX",
  python: "Python",
  go: "Go",
  rust: "Rust",
  bash: "Shell",
  sql: "SQL",
  json: "JSON",
  yaml: "YAML",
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
};

export function formatCodeLanguageLabel(rawLang: string): string {
  const norm = rawLang.trim().toLowerCase().replace(/^language-/, "");
  if (!norm) return "文本";
  const canonical = LANGUAGE_ALIASES[norm] ?? norm;
  return DISPLAY_LANG_LABELS[canonical] ?? norm.toUpperCase();
}

const KEYWORDS_COMMON = new Set([
  "const", "let", "var", "function", "return", "if", "else", "for", "while", "switch",
  "case", "break", "continue", "default", "import", "from", "export", "type", "interface",
  "class", "extends", "implements", "new", "async", "await", "try", "catch", "finally",
  "throw", "typeof", "keyof", "in", "of", "as", "true", "false", "null", "undefined",
  "def", "elif", "lambda", "with", "yield", "pass", "raise", "none", "and", "or", "not",
  "fn", "pub", "mod", "use", "struct", "enum", "impl", "trait", "mut", "match", "package",
  "func", "go", "defer", "chan", "select", "range", "map", "make",
  "select", "insert", "update", "delete", "create", "alter", "drop", "table", "index",
  "where", "join", "left", "right", "inner", "on", "group", "by", "order", "limit",
  "values", "set", "into", "not", "exists", "and", "or", "as", "distinct", "primary",
  "key", "references", "null", "begin", "commit", "rollback", "then", "end",
  "fi", "done", "do", "echo", "exit", "local", "sudo", "apt", "docker", "pnpm", "git",
  "from", "run", "copy", "workdir", "cmd", "entrypoint", "env", "expose", "user", "arg",
]);

function isKeyword(lang: string, word: string): boolean {
  if (lang === "sql" || lang === "dockerfile") {
    return KEYWORDS_COMMON.has(word.toLowerCase());
  }
  return KEYWORDS_COMMON.has(word);
}

/**
 * 纯 TypeScript 零依赖单遍语法高亮器（先对每一片段严格做 HTML 转义，仅输出 `<span class="hp-tok-*">`），
 * 运行在 `sanitize-html` 清洗之前，绝对防范任何原始 HTML/XSS 注入。
 */
export function highlightCodeToSafeHtml(code: string, rawLang?: string): string {
  const norm = (rawLang ?? "").trim().toLowerCase().replace(/^language-/, "");
  const lang = LANGUAGE_ALIASES[norm] ?? norm;
  if (!lang || lang === "text" || lang === "plain") {
    return escapeHtml(code);
  }

  if (lang === "diff") {
    return code
      .split("\n")
      .map((line) => {
        const escaped = escapeHtml(line);
        if (line.startsWith("+") && !line.startsWith("+++")) {
          return `<span class="hp-tok-str">${escaped}</span>`;
        }
        if (line.startsWith("-") && !line.startsWith("---")) {
          return `<span class="hp-tok-num">${escaped}</span>`;
        }
        if (line.startsWith("@@") || line.startsWith("diff ") || line.startsWith("--- ") || line.startsWith("+++ ")) {
          return `<span class="hp-tok-kw">${escaped}</span>`;
        }
        return escaped;
      })
      .join("\n");
  }

  const tokenRegex =
    /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*|--\s[^\n]*|<!--[\s\S]*?-->)|(`(?:\\[\s\S]|[^`\\])*`|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*')|(\b0x[0-9a-fA-F_]+\b|\b\d+(?:\.\d+)?(?:ms|s|px|rem|em|%)?\b)|(\b[A-Z][A-Za-z0-9_]*\b)|(\b[a-zA-Z_][a-zA-Z0-9_]*\b)(?=\s*\()|(\b[a-zA-Z_][a-zA-Z0-9_-]*\b)|([{}()[\].,:;+-/*=<>!&|?]+)/g;

  let result = "";
  let lastIndex = 0;

  for (const match of code.matchAll(tokenRegex)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      result += escapeHtml(code.slice(lastIndex, idx));
    }

    const full = match[0];
    const escaped = escapeHtml(full);
    const [, commentTok, strTok, numTok, typeTok, fnTok, identTok, opTok] = match;

    if (commentTok) {
      result += `<span class="hp-tok-comment">${escaped}</span>`;
    } else if (strTok) {
      result += `<span class="hp-tok-str">${escaped}</span>`;
    } else if (numTok) {
      result += `<span class="hp-tok-num">${escaped}</span>`;
    } else if (typeTok) {
      result += isKeyword(lang, typeTok)
        ? `<span class="hp-tok-kw">${escaped}</span>`
        : `<span class="hp-tok-type">${escaped}</span>`;
    } else if (fnTok) {
      result += isKeyword(lang, fnTok)
        ? `<span class="hp-tok-kw">${escaped}</span>`
        : `<span class="hp-tok-fn">${escaped}</span>`;
    } else if (identTok) {
      result += isKeyword(lang, identTok)
        ? `<span class="hp-tok-kw">${escaped}</span>`
        : escaped;
    } else if (opTok) {
      result += `<span class="hp-tok-op">${escaped}</span>`;
    } else {
      result += escaped;
    }

    lastIndex = idx + full.length;
  }

  if (lastIndex < code.length) {
    result += escapeHtml(code.slice(lastIndex));
  }

  return result;
}
