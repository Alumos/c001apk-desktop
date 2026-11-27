import { describe, expect, it } from 'vitest';
import {
  exportArticleToMarkdown,
  getArticleAllImageUrls,
  getArticlePreviewText,
  isStructuredArticleFeed,
  parseFeedArticleBlocks,
} from '../articleContent';

describe('articleContent', () => {
  const sampleArticle = {
    id: '123456',
    feedType: 'feedArticle',
    isHtmlArticle: 1,
    username: '酷友测试',
    message_title: '酷安桌面端翻新实录',
    message_cover: 'https://image.coolapk.com/cover.jpg',
    message_raw_output: JSON.stringify([
      { type: 'text', message: '## 第一部分\n这是**正文**内容。' },
      { type: 'image', url: 'https://image.coolapk.com/pic1.jpg', description: '图 1 说明' },
      { type: 'shareUrl', title: '项目主页', url: 'https://github.com/KiritoXDone/c001apk', subTitle: 'GitHub' },
      { type: 'image', url: 'https://image.coolapk.com/cover.jpg', description: '重复封面' },
    ]),
  };

  it('解析结构化图文块并识别文章类型', () => {
    expect(isStructuredArticleFeed(sampleArticle)).toBe(true);
    const blocks = parseFeedArticleBlocks(sampleArticle);
    expect(blocks).toHaveLength(4);
    expect(blocks[0]).toMatchObject({ type: 'text' });
    expect(blocks[1]).toMatchObject({ type: 'image', url: 'https://image.coolapk.com/pic1.jpg', description: '图 1 说明' });
    expect(blocks[2]).toMatchObject({ type: 'shareUrl', title: '项目主页', url: 'https://github.com/KiritoXDone/c001apk' });
  });

  it('提取去重的文章图集并优先包含封面图', () => {
    expect(getArticleAllImageUrls(sampleArticle)).toEqual([
      'https://image.coolapk.com/cover.jpg',
      'https://image.coolapk.com/pic1.jpg',
    ]);
  });

  it('提取可读摘要而不是泄漏原始 JSON', () => {
    const preview = getArticlePreviewText(sampleArticle);
    expect(preview).toContain('第一部分');
    expect(preview).not.toContain('"type":"text"');
  });

  it('导出标准 Markdown 文档', () => {
    const md = exportArticleToMarkdown(sampleArticle);
    expect(md).toContain('# 酷安桌面端翻新实录');
    expect(md).toContain('![封面](https://image.coolapk.com/cover.jpg)');
    expect(md).toContain('![图 1 说明](https://image.coolapk.com/pic1.jpg)');
    expect(md).toContain('- [项目主页](https://github.com/KiritoXDone/c001apk)');
  });
});
