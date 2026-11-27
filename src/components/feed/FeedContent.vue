<template>
  <div class="feed-content-wrapper">
    <h3 v-if="shouldShowTitle || questionMode || answerMode" class="feed-title">
      <span v-if="questionMode" class="question-title-badge" title="提问" aria-label="提问">
        <i class="fas fa-circle-question" aria-hidden="true"></i>
        <span>提问</span>
      </span>
      <span v-if="answerMode" class="answer-title-badge" title="回答" aria-label="回答">
        <i class="fas fa-comment-dots" aria-hidden="true"></i>
        <span>回答</span>
      </span>
      <span v-if="shouldShowTitle" v-html="formattedTitle"></span>
    </h3>
    <div
      ref="bodyRef"
      :class="['feed-body', { 'is-collapsed': shouldCollapse, 'is-markdown': renderedMessage.isMarkdown }]"
      :style="shouldCollapse ? { WebkitLineClamp: collapseLines } : undefined"
      v-html="formattedMessage"
      @click="onBodyClick"
    ></div>
    <button
      v-if="shouldShowExpandButton"
      class="expand-btn"
      :disabled="expanding"
      @click.stop="handleExpand"
    >
      {{ expanding ? '正在加载全文...' : expandError ? '全文加载失败，重试' : '展开全文' }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { observeResizeOnFrame } from '../../utils/observeResizeOnFrame';
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { renderCoolapkRichText } from '../../utils/richText';
import { renderCoolapkMarkdownOrRichText } from '../../utils/coolapkMarkdown';
import { showToast } from '../../utils/toast';
import { handleAnchorClick } from '../../utils/anchorClick';
import { useSettingsStore } from '../../stores/settings';
import { hasFeedMoreSuffix, stripFeedMoreSuffix } from '../../utils/feedContent';
import { loadFeedFullText } from '../../utils/feedFullTextCache';
import { logDiagnostic } from '../../utils/diagnosticLogger';

const props = defineProps<{
  feedId?: string | number;
  title?: string;
  message?: string;
  username?: string;
  forceExpanded?: boolean;
  maxLines?: number;
  highlightKeyword?: string;
  questionMode?: boolean;
  answerMode?: boolean;
}>();

const settingsStore = useSettingsStore();

const bodyRef = ref<HTMLElement | null>(null);
const isExpanded = ref(false);
const expanding = ref(false);
const expandError = ref(false);
const isOverflowing = ref(false);
const fullMessage = ref('');

const currentMessage = computed(() => fullMessage.value || props.message || '');
const needsRemoteFullText = computed(() => hasFeedMoreSuffix(props.message || ''));
const collapseLines = computed(() => {
  if (typeof props.maxLines === 'number' && props.maxLines > 0) {
    return props.maxLines;
  }
  return settingsStore.settings.collapseLines || 0;
});

function checkOverflow() {
  if (needsRemoteFullText.value) {
    isOverflowing.value = true;
    return;
  }
  if (!bodyRef.value || collapseLines.value <= 0) {
    isOverflowing.value = false;
    return;
  }
  const el = bodyRef.value;
  // 只有在元素真实内容高度大于可视高度（发生了 CSS line-clamp 截断）时才判定为需要展开
  isOverflowing.value = el.scrollHeight > el.clientHeight + 4;
}

const shouldCollapse = computed(() => {
  if (isExpanded.value) return false;
  if (collapseLines.value <= 0) return false;
  return true;
});

const shouldShowExpandButton = computed(() => {
  if (expanding.value || expandError.value) return true;
  if (isExpanded.value) return false;
  if (collapseLines.value <= 0) return false;
  return needsRemoteFullText.value || isOverflowing.value;
});

function onBodyClick(e: Event) {
  const target = e.target as HTMLElement | null;
  const copyBtn = target?.closest<HTMLButtonElement>('[data-copy-code="1"]');
  if (copyBtn) {
    e.preventDefault();
    e.stopPropagation();
    const codeText = copyBtn.closest('.md-code-block')?.querySelector('pre code')?.textContent || '';
    void navigator.clipboard.writeText(codeText)
      .then(() => showToast('代码已复制到剪贴板', 'success'))
      .catch(() => showToast('复制代码失败', 'error'));
    return;
  }
  const anchor = target?.closest('a');
  if (anchor) {
    const text = anchor.textContent?.trim() || '';
    if (text.includes('查看更多')) {
      e.preventDefault();
      e.stopPropagation();
      void handleExpand();
      return;
    }
  }
  handleAnchorClick(e, props.feedId);
}

async function handleExpand() {
  logDiagnostic('info', 'feed_content', 'expand_requested', `feed_id=${String(props.feedId || '')} remote=${needsRemoteFullText.value}`);
  isExpanded.value = true;
  expandError.value = false;
  if (!needsRemoteFullText.value || !props.feedId || fullMessage.value || expanding.value) return;

  const requestedFeedId = String(props.feedId);
  expanding.value = true;
  try {
    const message = await loadFeedFullText(requestedFeedId);
    if (String(props.feedId) === requestedFeedId) fullMessage.value = message;
  } catch (error) {
    console.warn('加载动态完整正文失败：', error);
    expandError.value = true;
  } finally {
    expanding.value = false;
  }
}

// 过滤无实质意义的 Coolapk 默认通用标题（如 "fishVD的动态" 或 "xxx的动态"）
const shouldShowTitle = computed(() => {
  if (!props.title) return false;
  const trimmed = props.title.trim();
  if (trimmed.endsWith('的动态')) return false;
  if (props.username && (trimmed === `${props.username}的动态` || trimmed === `${props.username} 的动态`)) return false;
  return true;
});

const formattedTitle = computed(() => {
  if (!props.title) return '';
  return renderCoolapkRichText(props.title, props.highlightKeyword);
});

const renderedMessage = computed(() => {
  if (!currentMessage.value) return { html: '', isMarkdown: false };
  // 自动识别 Markdown 与酷安原生富文本/表情，与 c001apk 保持一致
  return renderCoolapkMarkdownOrRichText(stripFeedMoreSuffix(currentMessage.value), props.highlightKeyword);
});

const formattedMessage = computed(() => renderedMessage.value.html);

let stopObservingResize: (() => void) | undefined;

onMounted(() => {
  nextTick(() => {
    checkOverflow();
    if (bodyRef.value) stopObservingResize = observeResizeOnFrame(bodyRef.value, checkOverflow);
  });
});

onUnmounted(() => {
  stopObservingResize?.();
});

watch([formattedMessage, collapseLines], () => {
  nextTick(() => {
    checkOverflow();
  });
});

watch(
  () => [props.feedId, props.message],
  () => {
    fullMessage.value = '';
    expandError.value = false;
    isExpanded.value = Boolean(props.forceExpanded);

    nextTick(() => {
      checkOverflow();
    });

  },
  { immediate: true }
);
</script>

<style scoped>
.feed-content-wrapper {
  margin-bottom: 10px;
  user-select: text;
}

.feed-content-wrapper * {
  user-select: text;
}

.feed-title {
  font-size: calc(var(--font-size-body, 15px) + 2px);
  font-weight: 700;
  color: var(--text-primary);
  margin-bottom: 8px;
  line-height: 1.4;
  letter-spacing: -0.2px;
}

.answer-title-badge,
.question-title-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-right: 7px;
  padding: 2px 7px;
  border-radius: 6px;
  color: var(--brand-primary, #10b981);
  background: var(--brand-soft, rgba(16, 185, 129, 0.1));
  font-size: 12px;
  font-weight: 600;
  line-height: 1.35;
  vertical-align: 2px;
  white-space: nowrap;
}

.answer-title-badge i,
.question-title-badge i {
  font-size: 11px;
}

.feed-body {
  font-size: var(--font-size-body, 15.5px);
  line-height: 1.65;
  color: var(--text-primary);
  word-break: break-word;
  position: relative;
}

.feed-body :deep(div),
.feed-body :deep(p) {
  margin: 6px 0;
  clear: both;
}

.feed-body :deep(img):not(.coolapk-emoji) {
  max-width: 100%;
  border-radius: 10px;
  margin: 8px 0;
  display: block;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}

.feed-body :deep(a) {
  color: var(--brand-primary, #10b981);
  font-weight: 600;
  text-decoration: none;
  padding: 0 4px;
  border-radius: 4px;
  transition: all 0.18s ease;
}

.feed-body :deep(a):hover {
  background-color: var(--brand-soft, rgba(16, 185, 129, 0.12));
  text-decoration: underline;
}

.feed-body.is-collapsed {
  display: -webkit-box;
  -webkit-line-clamp: 12;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.expand-btn {
  color: var(--brand-primary, #10b981);
  font-size: 14px;
  font-weight: 600;
  margin-top: 6px;
  padding: 3px 10px;
  border-radius: 6px;
  background: var(--brand-soft, rgba(16, 185, 129, 0.08));
  border: none;
  cursor: pointer;
  transition: all 0.2s ease;
}

.expand-btn:hover {
  background: rgba(16, 185, 129, 0.16);
}

.feed-body :deep(mark.search-highlight),
.feed-body :deep(.search-highlight) {
  background-color: rgba(245, 158, 11, 0.22);
  color: #d97706;
  font-weight: 700;
  border-radius: 3px;
  padding: 1px 3px;
  margin: 0 1px;
}

[data-theme='dark'] .feed-body :deep(mark.search-highlight),
[data-theme='dark'] .feed-body :deep(.search-highlight) {
  background-color: rgba(245, 158, 11, 0.35);
  color: #fbbf24;
}

.feed-body.is-markdown :deep(.md-heading) {
  margin: 12px 0 6px;
  font-weight: 700;
  line-height: 1.35;
}

.feed-body.is-markdown :deep(blockquote) {
  margin: 8px 0;
  padding: 6px 12px;
  border-left: 3px solid var(--brand-primary, #10b981);
  background: var(--background-secondary);
  border-radius: 0 6px 6px 0;
  color: var(--text-secondary);
}

.feed-body.is-markdown :deep(ul),
.feed-body.is-markdown :deep(ol) {
  margin: 6px 0;
  padding-left: 20px;
}

.feed-body.is-markdown :deep(.md-task-item) {
  list-style: none;
  margin-left: -16px;
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.feed-body.is-markdown :deep(code) {
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 0.88em;
  background: var(--background-secondary);
  border: 1px solid var(--border-light);
  border-radius: 4px;
  padding: 1px 4px;
}

.feed-body.is-markdown :deep(.md-code-block) {
  margin: 8px 0;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--border);
  background: var(--background-secondary);
}

.feed-body.is-markdown :deep(.md-code-header) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 10px;
  border-bottom: 1px solid var(--border-light);
  background: var(--surface-hover);
  font-size: 12px;
  color: var(--text-tertiary);
}

.feed-body.is-markdown :deep(.md-code-copy-btn) {
  border: 0;
  background: transparent;
  color: var(--brand-primary, #10b981);
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
}

.feed-body.is-markdown :deep(.md-code-block pre) {
  margin: 0;
  padding: 10px 12px;
  overflow-x: auto;
}

.feed-body.is-markdown :deep(.md-code-block pre code) {
  border: 0;
  padding: 0;
  background: transparent;
}

.feed-body.is-markdown :deep(.md-table-wrap) {
  overflow-x: auto;
  margin: 8px 0;
  border: 1px solid var(--border);
  border-radius: 6px;
}

.feed-body.is-markdown :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.92em;
}

.feed-body.is-markdown :deep(th),
.feed-body.is-markdown :deep(td) {
  padding: 6px 10px;
  border-bottom: 1px solid var(--border-light);
}

.feed-body.is-markdown :deep(th) {
  background: var(--background-secondary);
  font-weight: 600;
}
</style>
