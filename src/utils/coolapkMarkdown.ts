/**
 * 酷安帖子与图文正文的 Markdown + 富文本安全渲染引擎。
 *
 * 语义移植自 c001apk 的 `MarkdownContent.kt`：
 * - 保护酷安原生 `<a class="feed-link-...">` 链接（@用户、#话题#、站内链接）不破坏 Markdown 解析；
 * - 自动识别标题、围栏代码块、行内代码、GFM 表格、任务列表、删除线、引用块、列表与 Markdown 链接/图片；
 * - 严格校验 URL 白名单（支持 http/https、站内相对路径与 coolmarket:// 协议，拒绝危险协议）；
 * - 非 Markdown 正文回退到 `renderCoolapkRichText`，保证普通动态显示完全兼容。
 */

import { renderCoolapkRichText } from './richText';
import { renderCoolapkEmoji } from './coolapkEmoji';

const MAX_MARKDOWN_SOURCE_LENGTH = 200_000;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function unescapeBasicEntities(value: string): string {
  return value
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');
}

export function isAllowedMarkdownUrl(raw: string, isImage = false): boolean {
  const value = raw.trim();
  if (!value) return false;
  if (/[\x00-\x20\x7f\\]/.test(value)) return false;

  if (value.startsWith('/') && !value.startsWith('//')) {
    return !isImage;
  }
  if (value.startsWith('#')) {
    return !isImage;
  }
  if (value.toLowerCase().startsWith('coolmarket://')) {
    if (isImage) return false;
    try {
      const parsed = new URL(value);
      if (parsed.username || parsed.password) return false;
      const host = parsed.hostname.toLowerCase();
      const pathParts = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
      const parts = ['coolapk.com', 'www.coolapk.com', 'm.coolapk.com', 'com.coolapk.market'].includes(host)
        ? pathParts
        : [host, ...pathParts];
      return parts.length >= 2
        && ['feed', 'event', 'u', 'apk', 'game', 't', 'product'].includes(parts[0])
        && Boolean(parts[1]);
    } catch {
      return false;
    }
  }
  try {
    const parsed = new URL(value);
    if (parsed.username || parsed.password) return false;
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

interface NativeLinkEntry {
  href: string;
  label: string;
  isUser: boolean;
}

function normalizeCoolapkSource(source: string): { normalized: string; nativeLinks: Map<string, NativeLinkEntry> } {
  const nativeLinks = new Map<string, NativeLinkEntry>();
  const input = source.replace(/<!--break-->/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const lines = input.split('\n');
  const out: string[] = [];
  let fenceChar: string | null = null;
  let fenceLen = 0;

  const transformSegment = (segment: string): string => {
    const anchored = segment.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (full, attrs: string, inner: string) => {
      const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const href = unescapeBasicEntities(hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '').trim();
      const plainLabel = unescapeBasicEntities(inner.replace(/<[^>]+>/g, '')).trim();
      if (!plainLabel) return '';
      if (!isAllowedMarkdownUrl(href)) return plainLabel;
      const token = `\uE000C001LINK${nativeLinks.size}\uE001`;
      nativeLinks.set(token, {
        href,
        label: plainLabel,
        isUser: /^\/u\//i.test(href),
      });
      return token;
    });
    return unescapeBasicEntities(
      anchored
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/?p\b[^>]*>/gi, '\n\n')
    );
  };

  for (const line of lines) {
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fenceChar) {
      out.push(line);
      if (fenceMatch && fenceMatch[1][0] === fenceChar && fenceMatch[1].length >= fenceLen && !fenceMatch[2].trim()) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }
    if (fenceMatch) {
      fenceChar = fenceMatch[1][0];
      fenceLen = fenceMatch[1].length;
      out.push(line);
      continue;
    }
    // 保留行内代码反引号内的原始内容不被 HTML 替换破坏
    let result = '';
    let pos = 0;
    const inlineCodeRe = /`+[^`]*`+/g;
    let match: RegExpExecArray | null;
    while ((match = inlineCodeRe.exec(line)) !== null) {
      result += transformSegment(line.slice(pos, match.index));
      result += match[0];
      pos = match.index + match[0].length;
    }
    result += transformSegment(line.slice(pos));
    out.push(result);
  }

  return { normalized: out.join('\n'), nativeLinks };
}

/**
 * 判断规范化后的文本是否包含明确的 Markdown 结构语法。
 * 普通纯文本或仅含酷安原生链接的动态返回 false，继续走原有富文本渲染。
 */
export function hasCoolapkMarkdown(source: string): boolean {
  if (!source || source.length > MAX_MARKDOWN_SOURCE_LENGTH) return false;
  const { normalized } = normalizeCoolapkSource(source);
  if (/(?:^|\n) {0,3}(?:`{3,}|~{3,})/.test(normalized)) return true;
  if (/(?:^|\n) {0,3}#{1,6}\s+\S/.test(normalized)) return true;
  if (/(?:^|\n) {0,3}>\s+\S/.test(normalized)) return true;
  if (/(?:^|\n) {0,3}(?:[-*_]\s*){3,}(?:\n|$)/.test(normalized)) return true;
  if (/(?:^|\n)\|?.+\|.+\n {0,3}\|?\s*:?-{3,}:?\s*\|/.test(normalized)) return true;
  if (/`[^`\n]+`/.test(normalized)) return true;
  if (/\*\*[^*\n]+\*\*|~~[^~\n]+~~/.test(normalized)) return true;
  if (/!\[[^\]\n]*\]\((https?:\/\/[^\s)]+)\)/.test(normalized)) return true;
  if (/\[[^\]\n]+\]\((?:https?:\/\/|coolmarket:\/\/|\/|#\/)[^\s)]+\)/.test(normalized)) return true;
  const listMatches = normalized.match(/(?:^|\n) {0,3}(?:[-*+]|\d+\.)\s+\S/g);
  if (listMatches && listMatches.length >= 2) return true;
  return false;
}

function highlightKeywordInText(htmlSafeText: string, keyword?: string): string {
  const kw = keyword?.trim();
  if (!kw) return htmlSafeText;
  const escapedKw = escapeHtml(kw).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return htmlSafeText.replace(new RegExp(`(${escapedKw})`, 'gi'), '<mark class="search-highlight">$1</mark>');
}

function parseInlineMarkdown(
  raw: string,
  nativeLinks: Map<string, NativeLinkEntry>,
  keyword?: string
): string {
  const tokens: string[] = [];
  const stash = (html: string) => {
    const id = `\uE002MDTOK${tokens.length}\uE003`;
    tokens.push(html);
    return id;
  };

  let text = escapeHtml(raw);

  // 1. 还原酷安原生链接占位符
  text = text.replace(/\uE000C001LINK(\d+)\uE001/g, (_match, idx) => {
    const entry = nativeLinks.get(`\uE000C001LINK${idx}\uE001`);
    if (!entry) return '';
    const cls = entry.isUser ? ' class="coolapk-user-link"' : '';
    const labelHtml = renderCoolapkEmoji(highlightKeywordInText(escapeHtml(entry.label), keyword));
    return stash(`<a href="${escapeHtml(entry.href)}"${cls} rel="noopener noreferrer">${labelHtml}</a>`);
  });

  // 2. 行内代码 `code`（内部不做表情与高亮替换）
  text = text.replace(/`([^`\n]+)`/g, (_match, code: string) => stash(`<code>${code}</code>`));

  // 3. Markdown 图片 ![alt](url)
  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_match, alt: string, rawUrl: string) => {
    const decodedUrl = unescapeBasicEntities(rawUrl);
    if (!isAllowedMarkdownUrl(decodedUrl, true)) return alt;
    return stash(`<img class="md-inline-image" src="${escapeHtml(decodedUrl)}" alt="${alt}" loading="lazy" />`);
  });

  // 4. Markdown 链接 [label](url)
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, rawUrl: string) => {
    const decodedUrl = unescapeBasicEntities(rawUrl);
    if (!isAllowedMarkdownUrl(decodedUrl, false)) return label;
    const labelHtml = renderCoolapkEmoji(highlightKeywordInText(label, keyword));
    return stash(`<a href="${escapeHtml(decodedUrl)}" rel="noopener noreferrer">${labelHtml}</a>`);
  });

  // 5. 删除线、粗体、斜体
  text = text.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  text = text.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em>$1</em>');

  // 6. 裸 http(s) 链接
  text = text.replace(/(https?:\/\/[^\s<>"')\]]+)/g, (_match, url: string) => {
    const decodedUrl = unescapeBasicEntities(url);
    if (!isAllowedMarkdownUrl(decodedUrl, false)) return url;
    return stash(`<a href="${escapeHtml(decodedUrl)}" rel="noopener noreferrer">${url}</a>`);
  });

  // 7. 关键词高亮与酷安表情（仅作用于普通文本片段）
  const parts = text.split(/(\uE002MDTOK\d+\uE003|<[^>]+>)/g);
  const rendered = parts
    .map((part) => {
      if (!part) return '';
      if (part.startsWith('\uE002MDTOK') || part.startsWith('<')) return part;
      return renderCoolapkEmoji(highlightKeywordInText(part, keyword));
    })
    .join('');

  return rendered.replace(/\uE002MDTOK(\d+)\uE003/g, (_match, idx) => tokens[Number(idx)] || '');
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length >= 2 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function parseTableAlignments(line: string): Array<'left' | 'center' | 'right' | ''> {
  return splitTableRow(line).map((cell) => {
    if (cell.startsWith(':') && cell.endsWith(':')) return 'center';
    if (cell.endsWith(':')) return 'right';
    if (cell.startsWith(':')) return 'left';
    return '';
  });
}

function renderNormalizedMarkdown(
  normalized: string,
  nativeLinks: Map<string, NativeLinkEntry>,
  keyword?: string
): string {
  const lines = normalized.split('\n');
  const html: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 围栏代码块 ```lang 或 ~~~lang
    const fenceOpen = rawLine.match(/^ {0,3}(`{3,}|~{3,})\s*([^\s`~]*)/);
    if (fenceOpen) {
      const fenceChar = fenceOpen[1][0];
      const fenceLen = fenceOpen[1].length;
      const lang = fenceOpen[2].replace(/[^a-zA-Z0-9_+-]/g, '');
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const closeMatch = lines[i].match(/^ {0,3}(`{3,}|~{3,})\s*$/);
        if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      const codeText = codeLines.join('\n');
      const langBadge = lang ? `<span class="md-code-lang">${escapeHtml(lang)}</span>` : '<span class="md-code-lang">code</span>';
      html.push(
        `<div class="md-code-block"><div class="md-code-header">${langBadge}<button type="button" class="md-code-copy-btn" data-copy-code="1">复制代码</button></div><pre><code>${escapeHtml(codeText)}</code></pre></div>`
      );
      continue;
    }

    // 分割线
    if (/^ {0,3}(?:[-*_]\s*){3,}$/.test(trimmed)) {
      html.push('<hr />');
      i += 1;
      continue;
    }

    // 标题 # ~ ######
    const headingMatch = rawLine.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      const level = Math.min(6, headingMatch[1].length);
      const tag = `h${Math.min(6, level + 1)}`;
      html.push(`<${tag} class="md-heading md-h${level}">${parseInlineMarkdown(headingMatch[2], nativeLinks, keyword)}</${tag}>`);
      i += 1;
      continue;
    }

    // GFM 表格
    if (rawLine.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headers = splitTableRow(rawLine);
      const aligns = parseTableAlignments(lines[i + 1]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const thead = headers
        .map((cell, idx) => {
          const alignAttr = aligns[idx] ? ` style="text-align:${aligns[idx]}"` : '';
          return `<th${alignAttr}>${parseInlineMarkdown(cell, nativeLinks, keyword)}</th>`;
        })
        .join('');
      const tbody = rows
        .map((row) => {
          const cols = headers
            .map((_, idx) => {
              const alignAttr = aligns[idx] ? ` style="text-align:${aligns[idx]}"` : '';
              return `<td${alignAttr}>${parseInlineMarkdown(row[idx] ?? '', nativeLinks, keyword)}</td>`;
            })
            .join('');
          return `<tr>${cols}</tr>`;
        })
        .join('');
      html.push(`<div class="md-table-wrap"><table><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table></div>`);
      continue;
    }

    // 引用块
    if (/^ {0,3}>/.test(rawLine)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^ {0,3}>\s?/, ''));
        i += 1;
      }
      const quoteBody = quoteLines
        .map((line) => parseInlineMarkdown(line, nativeLinks, keyword))
        .join('<br/>');
      html.push(`<blockquote>${quoteBody}</blockquote>`);
      continue;
    }

    // 列表（支持无序、有序与任务列表）
    const listMatch = rawLine.match(/^ {0,3}([-*+]|\d+\.)\s+(.+)$/);
    if (listMatch) {
      const isOrdered = /^\d+\./.test(listMatch[1]);
      const tag = isOrdered ? 'ol' : 'ul';
      const items: string[] = [];
      while (i < lines.length) {
        const current = lines[i].match(isOrdered ? /^ {0,3}\d+\.\s+(.+)$/ : /^ {0,3}[-*+]\s+(.+)$/);
        if (!current) break;
        const body = current[1];
        const taskMatch = !isOrdered ? body.match(/^\[([ xX])\]\s+(.+)$/) : null;
        if (taskMatch) {
          const checked = taskMatch[1].toLowerCase() === 'x';
          items.push(
            `<li class="md-task-item"><input type="checkbox" disabled${checked ? ' checked' : ''} /><span>${parseInlineMarkdown(taskMatch[2], nativeLinks, keyword)}</span></li>`
          );
        } else {
          items.push(`<li>${parseInlineMarkdown(body, nativeLinks, keyword)}</li>`);
        }
        i += 1;
      }
      html.push(`<${tag}>${items.join('')}</${tag}>`);
      continue;
    }

    // 普通段落：合并连续普通行
    const paragraphLines: string[] = [];
    while (i < lines.length) {
      const candidate = lines[i];
      if (
        !candidate.trim()
        || /^ {0,3}(`{3,}|~{3,})/.test(candidate)
        || /^ {0,3}#{1,6}\s+/.test(candidate)
        || /^ {0,3}>/.test(candidate)
        || /^ {0,3}(?:[-*+]|\d+\.)\s+/.test(candidate)
        || /^ {0,3}(?:[-*_]\s*){3,}$/.test(candidate.trim())
        || (candidate.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paragraphLines.push(candidate);
      i += 1;
    }
    const body = paragraphLines
      .map((line) => parseInlineMarkdown(line, nativeLinks, keyword))
      .join('<br/>');
    html.push(`<p>${body}</p>`);
  }

  return html.join('\n');
}

/**
 * 统一渲染酷安动态或图文段落：自动检测 Markdown，否则保持原有 `renderCoolapkRichText` 行为。
 */
export function renderCoolapkMarkdownOrRichText(
  source: string,
  keyword?: string
): { html: string; isMarkdown: boolean } {
  if (!source) return { html: '', isMarkdown: false };
  if (source.length > MAX_MARKDOWN_SOURCE_LENGTH || !hasCoolapkMarkdown(source)) {
    return { html: renderCoolapkRichText(source, keyword), isMarkdown: false };
  }
  const { normalized, nativeLinks } = normalizeCoolapkSource(source);
  return {
    html: renderNormalizedMarkdown(normalized, nativeLinks, keyword),
    isMarkdown: true,
  };
}
