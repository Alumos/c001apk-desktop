import { describe, expect, it } from 'vitest';
import {
  hasCoolapkMarkdown,
  isAllowedMarkdownUrl,
  renderCoolapkMarkdownOrRichText,
} from '../coolapkMarkdown';

describe('coolapkMarkdown', () => {
  it('校验安全 URL 白名单并拒绝危险协议', () => {
    expect(isAllowedMarkdownUrl('https://www.coolapk.com/feed/1')).toBe(true);
    expect(isAllowedMarkdownUrl('/u/12345')).toBe(true);
    expect(isAllowedMarkdownUrl('coolmarket://feed/12345')).toBe(true);
    expect(isAllowedMarkdownUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedMarkdownUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isAllowedMarkdownUrl('https://user:pass@example.com/a')).toBe(false);
  });

  it('普通纯文本不误判为 Markdown，保持原有富文本渲染', () => {
    const plain = '今天天气真好 <a class="feed-link-uname" href="/u/1">@张三</a>';
    expect(hasCoolapkMarkdown(plain)).toBe(false);
    const rendered = renderCoolapkMarkdownOrRichText(plain);
    expect(rendered.isMarkdown).toBe(false);
    expect(rendered.html).toContain('href="/u/1"');
  });

  it('正确渲染标题、代码块、表格与酷安原生链接，且转义危险 HTML', () => {
    const md = [
      '## 性能对比',
      '',
      '由 <a class="feed-link-uname" href="/u/42">@测试用户</a> 提供，包含 **粗体** 和 `inline` 以及 <script>alert(1)</script>',
      '',
      '| 项目 | 分数 |',
      '| --- | ---: |',
      '| A | 95 |',
      '',
      '```ts',
      'const x = 1 < 2;',
      '```',
    ].join('\n');

    expect(hasCoolapkMarkdown(md)).toBe(true);
    const rendered = renderCoolapkMarkdownOrRichText(md);
    expect(rendered.isMarkdown).toBe(true);
    expect(rendered.html).toContain('<h3 class="md-heading md-h2">性能对比</h3>');
    expect(rendered.html).toContain('href="/u/42"');
    expect(rendered.html).toContain('<strong>粗体</strong>');
    expect(rendered.html).toContain('<code>inline</code>');
    expect(rendered.html).toContain('<table>');
    expect(rendered.html).toContain('data-copy-code="1"');
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).toContain('&lt;script&gt;');
  });
});
