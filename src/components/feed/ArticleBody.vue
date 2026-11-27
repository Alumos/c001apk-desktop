<template>
  <div class="article-body-reader" @click="handleContainerClick">
    <!-- 图文标识与主标题 -->
    <header v-if="articleTitle" class="article-header">
      <div class="article-kicker">
        <span class="article-badge">
          <i class="fas fa-newspaper" aria-hidden="true"></i>
          <span>图文</span>
        </span>
        <span v-if="blocks.length > 0" class="article-meta-count">
          {{ readingSummary }}
        </span>
      </div>
      <h1 class="article-title" v-html="formattedTitle"></h1>
    </header>

    <!-- 题图封面 -->
    <figure v-if="coverUrl" class="article-cover-figure" @click.stop="openGalleryImage(coverUrl)">
      <AppImage
        :src="coverUrl"
        :alt="articleTitle || '文章封面'"
        image-class="article-cover-img"
        fit="cover"
      />
    </figure>

    <!-- 有序图文混排块 -->
    <div v-if="blocks.length > 0" class="article-blocks">
      <template v-for="block in blocks" :key="block.key">
        <!-- 文本/Markdown 块 -->
        <div
          v-if="block.type === 'text' && block.message"
          :class="['article-text-block', { 'is-markdown': renderedTextOf(block).isMarkdown }]"
          v-html="renderedTextOf(block).html"
        ></div>

        <!-- 行内配图与图注 -->
        <figure
          v-else-if="block.type === 'image' && block.url"
          class="article-image-block"
          @click.stop="openGalleryImage(block.url)"
        >
          <div class="article-image-frame">
            <AppImage
              :src="block.url"
              :alt="block.description || '文章配图'"
              image-class="article-inline-img"
              fit="contain"
            />
          </div>
          <figcaption v-if="block.description" class="article-image-caption">
            {{ block.description }}
          </figcaption>
        </figure>

        <!-- 外链 / 分享卡片 -->
        <a
          v-else-if="block.type === 'shareUrl'"
          class="article-share-card"
          :href="block.url || '#'"
          rel="noopener noreferrer"
          @click.prevent.stop="openShareCard(block)"
        >
          <div v-if="block.logo" class="article-share-logo">
            <AppImage :src="block.logo" :alt="block.title || '链接图标'" image-class="article-share-logo-img" fit="cover" />
          </div>
          <div v-else class="article-share-icon">
            <i class="fas fa-link" aria-hidden="true"></i>
          </div>
          <div class="article-share-meta">
            <div class="article-share-title">{{ block.title || block.url }}</div>
            <div v-if="block.subTitle || shareCardHost(block.url)" class="article-share-sub">
              {{ block.subTitle || shareCardHost(block.url) }}
            </div>
          </div>
          <i class="fas fa-arrow-up-right-from-square article-share-arrow" aria-hidden="true"></i>
        </a>
      </template>
    </div>

    <!-- 兜底：无 message_raw_output 时退回常规富文本/Markdown 正文 -->
    <div
      v-else-if="fallbackRendered.html"
      :class="['article-text-block', { 'is-markdown': fallbackRendered.isMarkdown }]"
      v-html="fallbackRendered.html"
    ></div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import AppImage from '../common/AppImage.vue';
import { useAppStore } from '../../stores/app';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { handleAnchorClick } from '../../utils/anchorClick';
import { normalizeCoolapkRoute } from '../../utils/coolapkRoute';
import { renderCoolapkRichText } from '../../utils/richText';
import { renderCoolapkMarkdownOrRichText } from '../../utils/coolapkMarkdown';
import {
  getArticleAllImageUrls,
  getArticleCoverUrl,
  getArticleTitle,
  parseFeedArticleBlocks,
  type ArticleBlock,
} from '../../utils/articleContent';
import { showToast } from '../../utils/toast';

const props = defineProps<{
  feed: any;
  highlightKeyword?: string;
}>();

const router = useRouter();
const appStore = useAppStore();

const blocks = computed(() => parseFeedArticleBlocks(props.feed));
const coverUrl = computed(() => getArticleCoverUrl(props.feed));
const articleTitle = computed(() => getArticleTitle(props.feed));
const allGalleryImages = computed(() => getArticleAllImageUrls(props.feed));

const formattedTitle = computed(() =>
  articleTitle.value ? renderCoolapkRichText(articleTitle.value, props.highlightKeyword) : ''
);

const readingSummary = computed(() => {
  const imageCount = blocks.value.filter((b) => b.type === 'image').length;
  const charCount = blocks.value
    .filter((b) => b.type === 'text')
    .reduce((acc, b) => acc + String(b.message || '').replace(/<[^>]+>/g, '').trim().length, 0);
  const parts: string[] = [];
  if (charCount > 0) parts.push(`约 ${charCount} 字`);
  if (imageCount > 0) parts.push(`${imageCount} 张配图`);
  return parts.join(' · ');
});

const renderedBlocksMap = computed(() => {
  const map = new Map<string, { html: string; isMarkdown: boolean }>();
  for (const block of blocks.value) {
    if (block.type === 'text' && block.message) {
      map.set(block.key, renderCoolapkMarkdownOrRichText(block.message, props.highlightKeyword));
    }
  }
  return map;
});

function renderedTextOf(block: ArticleBlock) {
  return renderedBlocksMap.value.get(block.key) || { html: '', isMarkdown: false };
}

const fallbackRendered = computed(() => {
  const raw = typeof props.feed?.message === 'string' ? props.feed.message : '';
  return renderCoolapkMarkdownOrRichText(raw, props.highlightKeyword);
});

function openGalleryImage(url: string) {
  const gallery = allGalleryImages.value.length > 0 ? allGalleryImages.value : [url];
  const index = Math.max(0, gallery.indexOf(url));
  appStore.openImageViewer(gallery, index);
}

function shareCardHost(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function openShareCard(block: ArticleBlock) {
  const url = block.url?.trim();
  if (!url) return;
  const internalRoute = normalizeCoolapkRoute(url);
  if (internalRoute) {
    void router.push(internalRoute);
    return;
  }
  void CoolapkTauriAPI.openUrl(url, 'system');
}

async function handleContainerClick(e: Event) {
  const target = e.target as HTMLElement | null;
  const copyBtn = target?.closest<HTMLButtonElement>('[data-copy-code="1"]');
  if (copyBtn) {
    e.preventDefault();
    e.stopPropagation();
    const codeText = copyBtn.closest('.md-code-block')?.querySelector('pre code')?.textContent || '';
    try {
      await navigator.clipboard.writeText(codeText);
      showToast('代码已复制到剪贴板', 'success');
    } catch {
      showToast('复制代码失败', 'error');
    }
    return;
  }

  const inlineImg = target?.closest<HTMLImageElement>('img.md-inline-image');
  if (inlineImg?.src) {
    e.preventDefault();
    e.stopPropagation();
    openGalleryImage(inlineImg.src);
    return;
  }

  handleAnchorClick(e, props.feed?.id);
}
</script>

<style scoped>
.article-body-reader {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-bottom: 14px;
  user-select: text;
}

.article-body-reader * {
  user-select: text;
}

.article-header {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.article-kicker {
  display: flex;
  align-items: center;
  gap: 10px;
}

.article-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--brand-soft, rgba(16, 185, 129, 0.12));
  color: var(--brand-primary, #10b981);
  font-size: 12px;
  font-weight: 600;
}

.article-meta-count {
  font-size: 12px;
  color: var(--text-tertiary);
}

.article-title {
  margin: 0;
  font-size: calc(var(--font-size-body, 15.5px) + 6px);
  font-weight: 700;
  line-height: 1.38;
  color: var(--text-primary);
  letter-spacing: -0.015em;
}

.article-cover-figure {
  margin: 0;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--border-light);
  background: var(--background-secondary);
  cursor: zoom-in;
}

.article-cover-figure :deep(.article-cover-img) {
  width: 100%;
  max-height: 440px;
  object-fit: cover;
  display: block;
}

.article-blocks {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.article-text-block {
  font-size: calc(var(--font-size-body, 15.5px) + 0.5px);
  line-height: 1.78;
  color: var(--text-primary);
  word-break: break-word;
}

.article-text-block :deep(p) {
  margin: 0 0 10px;
}

.article-text-block :deep(p:last-child) {
  margin-bottom: 0;
}

.article-text-block :deep(a) {
  color: var(--brand-primary, #10b981);
  font-weight: 600;
  text-decoration: none;
  padding: 0 3px;
  border-radius: 4px;
}

.article-text-block :deep(a:hover) {
  background: var(--brand-soft, rgba(16, 185, 129, 0.12));
  text-decoration: underline;
}

.article-text-block :deep(.md-heading) {
  margin: 16px 0 8px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--text-primary);
}

.article-text-block :deep(.md-h1) { font-size: 1.35em; }
.article-text-block :deep(.md-h2) { font-size: 1.22em; }
.article-text-block :deep(.md-h3) { font-size: 1.1em; }

.article-text-block :deep(blockquote) {
  margin: 10px 0;
  padding: 8px 14px;
  border-left: 3px solid var(--brand-primary, #10b981);
  background: var(--background-secondary);
  border-radius: 0 8px 8px 0;
  color: var(--text-secondary);
}

.article-text-block :deep(ul),
.article-text-block :deep(ol) {
  margin: 8px 0;
  padding-left: 22px;
}

.article-text-block :deep(.md-task-item) {
  list-style: none;
  margin-left: -18px;
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.article-text-block :deep(code) {
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 0.88em;
  background: var(--background-secondary);
  border: 1px solid var(--border-light);
  border-radius: 5px;
  padding: 1px 5px;
}

.article-text-block :deep(.md-code-block) {
  margin: 10px 0;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--border);
  background: var(--background-secondary);
}

.article-text-block :deep(.md-code-header) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border-light);
  background: var(--surface-hover);
  font-size: 12px;
  color: var(--text-tertiary);
}

.article-text-block :deep(.md-code-copy-btn) {
  border: 0;
  background: transparent;
  color: var(--brand-primary, #10b981);
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 4px;
}

.article-text-block :deep(.md-code-copy-btn:hover) {
  background: var(--brand-soft, rgba(16, 185, 129, 0.12));
}

.article-text-block :deep(.md-code-block pre) {
  margin: 0;
  padding: 12px 14px;
  overflow-x: auto;
  line-height: 1.55;
}

.article-text-block :deep(.md-code-block pre code) {
  border: 0;
  padding: 0;
  background: transparent;
}

.article-text-block :deep(.md-table-wrap) {
  overflow-x: auto;
  margin: 10px 0;
  border: 1px solid var(--border);
  border-radius: 8px;
}

.article-text-block :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.94em;
}

.article-text-block :deep(th),
.article-text-block :deep(td) {
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-light);
  text-align: left;
}

.article-text-block :deep(th) {
  background: var(--background-secondary);
  font-weight: 600;
}

.article-text-block :deep(hr) {
  border: 0;
  border-top: 1px solid var(--border);
  margin: 14px 0;
}

.article-text-block :deep(img.md-inline-image) {
  max-width: 100%;
  border-radius: 10px;
  margin: 10px 0;
  display: block;
  cursor: zoom-in;
}

.article-image-block {
  margin: 4px 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  cursor: zoom-in;
}

.article-image-frame {
  width: 100%;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--border-light);
  background: var(--background-secondary);
}

.article-image-frame :deep(.article-inline-img) {
  width: 100%;
  max-height: 640px;
  object-fit: contain;
  display: block;
}

.article-image-caption {
  font-size: 12.5px;
  color: var(--text-tertiary);
  text-align: center;
  line-height: 1.45;
  padding: 0 8px;
}

.article-share-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--background-secondary);
  text-decoration: none;
  color: var(--text-primary);
  transition: border-color 0.16s ease, background-color 0.16s ease;
}

.article-share-card:hover {
  border-color: var(--brand-primary, #10b981);
  background: var(--surface-hover);
}

.article-share-logo,
.article-share-icon {
  width: 40px;
  height: 40px;
  flex: 0 0 40px;
  border-radius: 10px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--brand-soft, rgba(16, 185, 129, 0.12));
  color: var(--brand-primary, #10b981);
}

.article-share-logo :deep(.article-share-logo-img) {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.article-share-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.article-share-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.article-share-sub {
  font-size: 12px;
  color: var(--text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.article-share-arrow {
  font-size: 12px;
  color: var(--text-tertiary);
  flex-shrink: 0;
}
</style>
