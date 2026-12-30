// Native-styled "Quiz Snapshot" tab under Drupal /user pages:
// browse saved quiz attempts (with embedded images, answers, AI confidence) and export single or batch (.md / .zip).
(() => {
  'use strict';
  if (typeof VLEUserTabs === 'undefined' || !VLEUserTabs.isUserPage) return;

  const hashTarget = '#vle-evolved-snapshots';
  const rootId = 'vle-evolved-snapshots-root';
  const tabClass = 'vle-evolved-snapshots-tab';
  let host = null;
  let ui = null;
  let selectedId = '';
  const checkedIds = new Set();
  let notice = { text: '', kind: '' };

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function triggerDownload(filename, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function ensureHost() {
    if (host) return host;
    host = document.createElement('section');
    host.id = rootId;
    host.hidden = true;
    ui = host.attachShadow({ mode: 'closed' });
    ui.innerHTML = `<style>
      :host {
        display: block;
        font-family: var(--vle-font, Georgia, 'Times New Roman', serif);
        font-size: var(--vle-font-size, 13px);
        line-height: var(--vle-line-height, 1.5);
        color: var(--vle-color, #222);
        margin-top: 12px;
      }
      :host([hidden]) { display: none !important; }
      * { box-sizing: border-box; }
      fieldset {
        border: 1px solid #ccc;
        margin: 0 0 16px;
        padding: 12px 16px 14px;
        background: #fff;
      }
      legend { font-weight: bold; padding: 0 6px; color: #222; }
      .notice {
        margin: 0 0 12px;
        padding: 8px 12px;
        border: 1px solid #ccc;
        background: #f5f5f5;
      }
      .notice.ok { border-color: #b7d5b7; background: #f3faf3; color: #1e561e; }
      .notice.err { border-color: #d8a4a4; background: #fdf3f3; color: #8d0000; }
      .notice:empty { display: none; }
      button {
        font: inherit;
        padding: 4px 10px;
        margin: 0 6px 4px 0;
        border: 1px solid #bbb;
        background: #f3f3f3;
        color: #222;
        cursor: pointer;
      }
      button:hover:not(:disabled) { background: #e8e8e8; }
      button:disabled { opacity: 0.55; cursor: default; }
      button.primary {
        background: var(--vle-link-color, #ba0000);
        border-color: var(--vle-link-color, #ba0000);
        color: #fff;
      }
      button.primary:hover:not(:disabled) { filter: brightness(0.92); background: var(--vle-link-color, #ba0000); }
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-bottom: 12px;
        padding-bottom: 10px;
        border-bottom: 1px solid #e2e2e2;
      }
      .checkbox-inline { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
      .layout {
        display: grid;
        grid-template-columns: 240px minmax(0, 1fr);
        gap: 16px;
        align-items: start;
      }
      @media (max-width: 720px) {
        .layout { grid-template-columns: 1fr; }
      }
      .snap-list {
        list-style: none;
        margin: 0;
        padding: 0;
        border: 1px solid #d6d6d6;
        background: #fafafa;
      }
      .snap-row {
        display: flex;
        align-items: flex-start;
        gap: 6px;
        padding: 8px 8px;
        border-bottom: 1px solid #e2e2e2;
      }
      .snap-row:last-child { border-bottom: 0; }
      .snap-row.selected {
        background: #fff;
        border-left: 3px solid var(--vle-link-color, #ba0000);
        padding-left: 5px;
      }
      .snap-row input[type=checkbox] { margin-top: 3px; flex: 0 0 auto; }
      .snap-btn {
        flex: 1;
        min-width: 0;
        text-align: left;
        border: 0;
        background: transparent;
        padding: 0;
        margin: 0;
        cursor: pointer;
      }
      .snap-btn:hover { background: transparent; }
      .snap-title { display: block; font-weight: bold; overflow-wrap: anywhere; }
      .snap-meta { display: block; font-size: 0.88em; color: #666; margin-top: 2px; }
      .detail-box {
        border: 1px solid #d6d6d6;
        background: #fcfcfc;
        padding: 12px 14px;
      }
      .detail-head {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
        padding-bottom: 10px;
        margin-bottom: 12px;
        border-bottom: 1px solid #e2e2e2;
      }
      .detail-head h3 { margin: 0 0 4px; font-size: 1.15em; }
      .meta-line { color: #666; font-size: 0.9em; margin: 0; }
      .q-card {
        border: 1px solid #ddd;
        background: #fff;
        padding: 10px 12px;
        margin: 0 0 12px;
      }
      .q-card:last-child { margin-bottom: 0; }
      .q-head { font-weight: bold; margin: 0 0 6px; color: #222; }
      .q-stem { margin: 0 0 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
      .q-images { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 8px; }
      .q-images img {
        max-width: 100%;
        max-height: 260px;
        border: 1px solid #ccc;
        background: #fafafa;
      }
      .q-options { list-style: none; margin: 0 0 8px; padding: 0; }
      .q-options li { padding: 3px 6px; margin: 2px 0; border: 1px solid #eee; background: #fafafa; }
      .q-options li.picked { border-color: #d6c87a; background: #fffbe0; font-weight: bold; }
      .q-ref {
        border-left: 3px solid #bbb;
        background: #f6f6f6;
        padding: 6px 10px;
        font-size: 0.92em;
        color: #333;
      }
      .q-ref p { margin: 3px 0; overflow-wrap: anywhere; }
      .badge {
        display: inline-block;
        padding: 1px 6px;
        font-size: 0.85em;
        border: 1px solid #ccc;
        background: #f5f5f5;
        color: #444;
        white-space: nowrap;
      }
      .badge.score-badge {
        border-color: var(--vle-link-color, #ba0000);
        color: var(--vle-link-color, #ba0000);
        background: #fff7f7;
      }
      .empty { color: #666; margin: 8px 0; }
    </style>
    <div class="snap-body"></div>`;
    return host;
  }

  function render() {
    if (!ui) return;
    VLEUserTabs.syncNativeStyle(host);
    const body = ui.querySelector('.snap-body');
    if (typeof VLESnapshots === 'undefined' || !VLESnapshots.gmAvailable()) {
      body.innerHTML = `<fieldset><legend>Quiz Snapshot</legend>
        <p class="empty">请通过 Tampermonkey 安装脚本后再查看与导出测验快照。</p></fieldset>`;
      return;
    }

    const list = VLESnapshots.loadAll();
    const validIds = new Set(list.map(s => s.id));
    for (const id of [...checkedIds]) if (!validIds.has(id)) checkedIds.delete(id);
    if (!selectedId || !validIds.has(selectedId)) selectedId = list[0]?.id || '';
    const current = list.find(s => s.id === selectedId) || null;
    const allChecked = list.length > 0 && checkedIds.size === list.length;

    const listHtml = list.length
      ? `<ul class="snap-list">${list.map(s => {
          const isSel = s.id === selectedId;
          const isChk = checkedIds.has(s.id);
          const imgCount = s.questions.reduce((sum, q) => sum + (q.images?.length || 0), 0);
          return `<li class="snap-row${isSel ? ' selected' : ''}">
            <input type="checkbox" data-check-snap="${esc(s.id)}" aria-label="选择 ${esc(s.title)}"${isChk ? ' checked' : ''}>
            <button type="button" class="snap-btn" data-select-snap="${esc(s.id)}">
              <span class="snap-title">${esc(s.title)}</span>
              <span class="snap-meta">${esc(VLESnapshots.formatTime(s.updatedAt || s.startedAt))} · ${s.questions.length} 题${imgCount ? ` · ${imgCount} 图` : ''}${s.scoreText ? ` · ${esc(s.scoreText)}` : ''}</span>
            </button>
          </li>`;
        }).join('')}</ul>`
      : '<p class="empty">暂无测验快照。开始做 Quiz 后会自动记录题目、题图、作答与 AI 参考。</p>';

    let detailHtml = '<div class="detail-box"><p class="empty">请在左侧选择一条测验快照查看详情或导出。</p></div>';
    if (current) {
      const qCards = current.questions.map((q, idx) => {
        const num = q.order || (idx + 1);
        const imgs = Array.isArray(q.images) && q.images.length
          ? `<div class="q-images">${q.images.map((src, i) => `<img src="${esc(src)}" alt="第${num}题附图${i + 1}">`).join('')}</div>`
          : '';
        const picked = new Set(q.userAnswer?.indices || []);
        const opts = q.type !== 'short' && Array.isArray(q.options) && q.options.length
          ? `<ul class="q-options">${q.options.map((opt, i) => `<li class="${picked.has(i) ? 'picked' : ''}">${picked.has(i) ? '☑ ' : '☐ '}${esc(opt)}</li>`).join('')}</ul>`
          : '';
        const aiBlock = q.ai
          ? `<p><strong>AI 参考：</strong>${esc(VLESnapshots.formatAiAnswer(q))}（置信度：${typeof q.ai.confidence === 'number' ? Math.round(q.ai.confidence * 100) + '%' : '未知'}${q.ai.model ? ' · ' + esc(q.ai.model) : ''}）</p>`
            + (q.ai.reason ? `<p><strong>解析：</strong>${esc(q.ai.reason)}</p>` : '')
          : '';
        const scoreBlock = q.scoreText ? `<p><strong>得分：</strong>${esc(q.scoreText)}</p>` : '';
        return `<div class="q-card">
          <div class="q-head">第 ${num} 题 · ${esc(VLESnapshots.typeLabel(q.type))}</div>
          <div class="q-stem">${esc(q.stem)}</div>
          ${imgs}
          ${opts}
          <div class="q-ref">
            <p><strong>我的作答：</strong>${esc(VLESnapshots.formatUserAnswer(q))}</p>
            ${aiBlock}
            ${scoreBlock}
          </div>
        </div>`;
      }).join('');

      detailHtml = `<div class="detail-box">
        <div class="detail-head">
          <div>
            <h3>${esc(current.title)} ${current.scoreText ? `<span class="badge score-badge">${esc(current.scoreText)}</span>` : ''}</h3>
            <p class="meta-line">记录时间：${esc(VLESnapshots.formatTime(current.updatedAt || current.startedAt))} · 共 ${current.questions.length} 题</p>
          </div>
          <div>
            <button type="button" class="primary" data-action="export-md">导出 .md（含图）</button>
            <button type="button" data-action="export-zip">导出 .zip（md + 图片）</button>
            <button type="button" data-action="delete-one">删除</button>
          </div>
        </div>
        ${qCards || '<p class="empty">该快照尚未记录题目。</p>'}
      </div>`;
    }

    body.innerHTML = `
      <div class="notice${notice.kind ? ' ' + notice.kind : ''}" role="status" aria-live="polite">${esc(notice.text)}</div>
      <fieldset>
        <legend>Quiz Snapshot（已保存 ${list.length} 份）</legend>
        <div class="toolbar">
          <label class="checkbox-inline"><input type="checkbox" data-action="check-all"${allChecked ? ' checked' : ''}${list.length ? '' : ' disabled'}> 全选（已选 ${checkedIds.size}）</label>
          <button type="button" data-action="batch-md"${checkedIds.size ? '' : ' disabled'}>批量导出 .md（含图）</button>
          <button type="button" data-action="batch-zip"${checkedIds.size ? '' : ' disabled'}>批量导出 .zip（分文件夹）</button>
          <button type="button" data-action="clear-all"${list.length ? '' : ' disabled'}>清空全部</button>
        </div>
        <div class="layout">
          <div>${listHtml}</div>
          <div>${detailHtml}</div>
        </div>
      </fieldset>`;

    bindEvents(list, current);
  }

  function bindEvents(list, current) {
    ui.querySelector('[data-action="check-all"]')?.addEventListener('change', event => {
      if (event.target.checked) list.forEach(s => checkedIds.add(s.id));
      else checkedIds.clear();
      render();
    });

    for (const cb of ui.querySelectorAll('[data-check-snap]')) {
      cb.addEventListener('change', () => {
        const id = cb.getAttribute('data-check-snap') || '';
        if (cb.checked) checkedIds.add(id);
        else checkedIds.delete(id);
        render();
      });
    }

    for (const btn of ui.querySelectorAll('[data-select-snap]')) {
      btn.addEventListener('click', () => {
        selectedId = btn.getAttribute('data-select-snap') || '';
        notice = { text: '', kind: '' };
        render();
      });
    }

    ui.querySelector('[data-action="export-md"]')?.addEventListener('click', () => {
      if (!current) return;
      const { markdown } = VLESnapshots.buildMarkdown(current, { embedImages: true });
      const name = `${VLESnapshots.safeFilename(current.title)}.md`;
      triggerDownload(name, new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
      notice = { text: `已导出单文件 Markdown：${name}`, kind: 'ok' };
      render();
    });

    ui.querySelector('[data-action="export-zip"]')?.addEventListener('click', () => {
      if (!current) return;
      const bytes = VLESnapshots.exportZipBytes(current);
      const name = `${VLESnapshots.safeFilename(current.title)}.zip`;
      triggerDownload(name, new Blob([bytes], { type: 'application/zip' }));
      notice = { text: `已导出 ZIP（含 quiz.md 与图片文件夹）：${name}`, kind: 'ok' };
      render();
    });

    ui.querySelector('[data-action="batch-md"]')?.addEventListener('click', () => {
      const selected = list.filter(s => checkedIds.has(s.id));
      if (!selected.length) return;
      const md = VLESnapshots.exportBatchMarkdown(selected);
      const name = `quiz-snapshots-${selected.length}.md`;
      triggerDownload(name, new Blob([md], { type: 'text/markdown;charset=utf-8' }));
      notice = { text: `已批量导出 ${selected.length} 份测验至 ${name}`, kind: 'ok' };
      render();
    });

    ui.querySelector('[data-action="batch-zip"]')?.addEventListener('click', () => {
      const selected = list.filter(s => checkedIds.has(s.id));
      if (!selected.length) return;
      const bytes = VLESnapshots.exportBatchZipBytes(selected);
      const name = `quiz-snapshots-${selected.length}.zip`;
      triggerDownload(name, new Blob([bytes], { type: 'application/zip' }));
      notice = { text: `已批量打包 ${selected.length} 份测验至 ${name}`, kind: 'ok' };
      render();
    });

    ui.querySelector('[data-action="delete-one"]')?.addEventListener('click', () => {
      if (!current) return;
      VLESnapshots.deleteSnapshot(current.id);
      checkedIds.delete(current.id);
      notice = { text: `已删除快照「${current.title}」。`, kind: 'ok' };
      render();
    });

    ui.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => {
      if (!confirm('确定要清空所有已保存的 Quiz Snapshot 吗？此操作不可撤销。')) return;
      VLESnapshots.clearAll();
      checkedIds.clear();
      selectedId = '';
      notice = { text: '已清空所有测验快照。', kind: 'ok' };
      render();
    });
  }

  VLEUserTabs.register({
    id: 'snapshots',
    order: 10,
    hash: hashTarget,
    label: 'Quiz Snapshot',
    tabClass,
    ensureHost,
    render
  });
})();
