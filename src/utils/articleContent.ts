/**
 * 酷安图文文章（feedArticle / isHtmlArticle）结构化解析器与导出工具。
 *
 * 语义移植自 c001apk 的 `FeedArticleContentBean`、`FeedViewModel` 与 `ContentExport`：
 * - 将 `message_raw_output` JSON 数组解析为有序的 `text` / `image` / `shareUrl` 块；
 * - 提取题图（message_cover）、标题（message_title / title）、摘要预览及完整图集；
 * - 支持一键导出为标准 Markdown 文档。
 */

export interface ArticleBlock {
  key: string;
  type: 'text' | 'image' | 'shareUrl';
  message?: string;
  url?: string;
  description?: string;
  title?: string;
  subTitle?: string;
  logo?: string;
}

function asNonEmptyString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function extractRawOutputString(feed: any): string {
  if (!feed || typeof feed !== 'object') return '';
  const candidates = [
    feed.message_raw_output,
    feed.messageRawOutput,
    feed.feedInfo?.message_raw_output,
    feed.feedInfo?.messageRawOutput,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().startsWith('[')) {
      return candidate.trim();
    }
  }
  return '';
}

/**
 * 解析酷安图文 `message_raw_output` 为结构化内容块列表。
 * 若输入不是合法的图文 JSON 数组，返回空数组（普通动态仍走常规文本渲染）。
 */
export function parseFeedArticleBlocks(feed: any): ArticleBlock[] {
  const raw = extractRawOutputString(feed);
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const blocks: ArticleBlock[] = [];
  parsed.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const item = entry as Record<string, unknown>;
    const type = asNonEmptyString(item.type);

    if (type === 'text') {
      const message = typeof item.message === 'string' ? item.message : '';
      if (!message.trim()) return;
      blocks.push({
        key: `text-${index}`,
        type: 'text',
        message,
      });
      return;
    }

    if (type === 'image') {
      const url = asNonEmptyString(item.url || item.pic);
      if (!url) return;
      const description = asNonEmptyString(item.description || item.title);
      blocks.push({
        key: `image-${index}`,
        type: 'image',
        url,
        description: description || undefined,
      });
      return;
    }

    if (type === 'shareUrl' || type === 'card') {
      const url = asNonEmptyString(item.url);
      const title = asNonEmptyString(item.title || item.message || url);
      if (!url && !title) return;
      blocks.push({
        key: `shareUrl-${index}`,
        type: 'shareUrl',
        url: url || undefined,
        title: title || url,
        subTitle: asNonEmptyString(item.subTitle || item.sub_title || item.description) || undefined,
        logo: asNonEmptyString(item.logo || item.pic) || undefined,
      });
    }
  });

  return blocks;
}

export function getArticleCoverUrl(feed: any): string {
  if (!feed || typeof feed !== 'object') return '';
  return asNonEmptyString(
    feed.message_cover
    || feed.messageCover
    || feed.feedInfo?.message_cover
    || feed.feedInfo?.messageCover
  );
}

export function getArticleTitle(feed: any): string {
  if (!feed || typeof feed !== 'object') return '';
  return asNonEmptyString(
    feed.message_title
    || feed.messageTitle
    || feed.title
    || feed.feedInfo?.message_title
    || feed.feedInfo?.title
  );
}

export function isStructuredArticleFeed(feed: any): boolean {
  if (!feed || typeof feed !== 'object') return false;
  if (parseFeedArticleBlocks(feed).length > 0) return true;
  const feedType = String(feed.feedType || feed.feed_type || '').toLowerCase();
  const isHtmlArticle = Number(feed.isHtmlArticle ?? feed.is_html_article ?? 0) === 1;
  return (feedType === 'feedarticle' || feedType === 'article' || isHtmlArticle)
    && Boolean(getArticleCoverUrl(feed) || getArticleTitle(feed));
}

/**
 * 提取图文文章的纯文本摘要（用于列表卡片与搜索预览，避免将原始 JSON 字符串暴露给用户）。
 */
export function getArticlePreviewText(feed: any, maxLength = 260): string {
  const blocks = parseFeedArticleBlocks(feed);
  if (blocks.length > 0) {
    const joined = blocks
      .filter((block) => block.type === 'text' && block.message)
      .map((block) =>
        String(block.message || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter(Boolean)
      .join('\n');
    if (joined) {
      return joined.length > maxLength ? `${joined.slice(0, maxLength)}…` : joined;
    }
  }
  const fallback = typeof feed?.message === 'string' ? feed.message.trim() : '';
  if (fallback && !fallback.startsWith('[')) {
    return fallback;
  }
  return getArticleTitle(feed);
}

/**
 * 按文章阅读顺序收集题图与全部行内配图（去重），供大图预览器无缝翻页。
 */
export function getArticleAllImageUrls(feed: any): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const url = raw.trim();
    if (!url || seen.has(url)) return;
    seen.add(url);
    urls.push(url);
  };

  const cover = getArticleCoverUrl(feed);
  if (cover) add(cover);

  for (const block of parseFeedArticleBlocks(feed)) {
    if (block.type === 'image' && block.url) {
      add(block.url);
    }
  }
  return urls;
}

/**
 * 将结构化酷安图文导出为标准 Markdown（移植自 c001apk `ContentExport`）。
 */
export function exportArticleToMarkdown(feed: any): string {
  const lines: string[] = [];
  const title = getArticleTitle(feed);
  const author = asNonEmptyString(feed?.username || feed?.userInfo?.username);
  const id = feed?.id ? String(feed.id) : '';
  const cover = getArticleCoverUrl(feed);

  if (title) {
    lines.push(`# ${title}`, '');
  }
  const meta: string[] = [];
  if (author) meta.push(`作者：${author}`);
  if (id) meta.push(`原文：https://www.coolapk.com/feed/${id}`);
  if (meta.length > 0) {
    lines.push(`> ${meta.join(' · ')}`, '');
  }
  if (cover) {
    lines.push(`![封面](${cover})`, '');
  }

  const blocks = parseFeedArticleBlocks(feed);
  if (blocks.length > 0) {
    for (const block of blocks) {
      if (block.type === 'text' && block.message) {
        lines.push(block.message.trim(), '');
      } else if (block.type === 'image' && block.url) {
        const alt = block.description || '图片';
        lines.push(`![${alt}](${block.url})`);
        if (block.description) {
          lines.push(`*${block.description}*`);
        }
        lines.push('');
      } else if (block.type === 'shareUrl' && block.url) {
        const label = block.title || block.url;
        lines.push(`- [${label}](${block.url})`, '');
      }
    }
  } else if (typeof feed?.message === 'string' && feed.message.trim()) {
    lines.push(feed.message.trim(), '');
  }

  return lines.join('\n').trim() + '\n';
}
