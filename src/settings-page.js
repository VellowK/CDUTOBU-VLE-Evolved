// Shared Drupal /user primary-tabs coordinator (hosts Quiz Snapshot & Settings cleanly).
const VLEUserTabs = (() => {
  'use strict';
  const isUserPage = window.top === window.self
    && /^\/user(?:\/(?!login(?:\/|$)|register(?:\/|$)|password(?:\/|$)|logout(?:\/|$))[^/]+)*\/?$/i.test(location.pathname);
  const hideAttr = 'data-vle-user-tab-hidden';
  const tabs = [];
  let activeId = '';
  let hiddenSiblings = [];
  let savedActiveTabs = [];
  let observerStarted = false;

  if (isUserPage) {
    const style = document.createElement('style');
    style.textContent = `[${hideAttr}="1"] { display: none !important; }`;
    document.head.append(style);
  }

  function findTabsList() {
    return document.querySelector('#content ul.tabs.primary')
      || document.querySelector('ul.tabs.primary');
  }

  function syncNativeStyle(targetHost) {
    const bodyStyle = getComputedStyle(document.body);
    const link = document.querySelector('#block-views-registered-modules-block-1 .content a, #sidebar-first .content a, #content p a');
    const linkColor = link ? getComputedStyle(link).color : '';
    targetHost.style.setProperty('--vle-font', bodyStyle.fontFamily);
    targetHost.style.setProperty('--vle-font-size', bodyStyle.fontSize);
    targetHost.style.setProperty('--vle-line-height', bodyStyle.lineHeight);
    targetHost.style.setProperty('--vle-color', bodyStyle.color);
    if (linkColor && linkColor !== 'rgb(255, 255, 255)' && linkColor !== 'rgba(0, 0, 0, 0)') {
      targetHost.style.setProperty('--vle-link-color', linkColor);
    }
  }

  function deactivateAll() {
    for (const t of tabs) {
      if (t.host) { t.host.hidden = true; t.host.setAttribute(hideAttr, '1'); }
      t.li?.classList.remove('active');
      t.link?.classList.remove('active');
    }
    for (const el of hiddenSiblings) el.removeAttribute(hideAttr);
    hiddenSiblings = [];
    for (const el of savedActiveTabs) el.classList.add('active');
    savedActiveTabs = [];
    activeId = '';
  }

  function activate(id) {
    const target = tabs.find(t => t.id === id);
    const tabsUl = findTabsList();
    if (!target || !tabsUl) return;
    if (activeId === id) {
      target.render();
      return;
    }
    const tabsWrapper = tabsUl.parentElement?.classList.contains('tabs') ? tabsUl.parentElement : tabsUl;
    if (!activeId) {
      savedActiveTabs = [];
      for (const li of tabsUl.querySelectorAll('li')) {
        if (tabs.some(t => t.li === li)) continue;
        if (li.classList.contains('active')) {
          li.classList.remove('active');
          savedActiveTabs.push(li);
        }
        const a = li.querySelector('a');
        if (a && a.classList.contains('active')) {
          a.classList.remove('active');
          savedActiveTabs.push(a);
        }
      }
    }
    for (const t of tabs) {
      if (t.host) { t.host.hidden = true; t.host.setAttribute(hideAttr, '1'); }
      t.li?.classList.remove('active');
      t.link?.classList.remove('active');
    }
    const host = target.host = target.ensureHost();
    host.removeAttribute(hideAttr);
    if (tabsWrapper.nextElementSibling !== host) tabsWrapper.after(host);
    if (!activeId) {
      hiddenSiblings = [];
      let sibling = tabsWrapper.nextElementSibling;
      while (sibling) {
        if (!tabs.some(t => t.host === sibling) && sibling.getAttribute(hideAttr) !== '1') {
          sibling.setAttribute(hideAttr, '1');
          hiddenSiblings.push(sibling);
        }
        sibling = sibling.nextElementSibling;
      }
    }
    target.li?.classList.add('active');
    target.link?.classList.add('active');
    host.hidden = false;
    activeId = id;
    syncNativeStyle(host);
    target.render();
  }

  function syncByHash() {
    const matched = tabs.find(t => t.hash === location.hash);
    if (matched) activate(matched.id);
    else if (activeId) deactivateAll();
  }

  function mountAll() {
    if (!isUserPage) return;
    const tabsUl = findTabsList();
    if (!tabsUl) return;
    const ordered = [...tabs].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
    for (const t of ordered) {
      let li = tabsUl.querySelector(`li.${t.tabClass}`);
      if (!li) {
        li = document.createElement('li');
        li.className = t.tabClass;
        const a = document.createElement('a');
        a.href = t.hash;
        a.textContent = t.label;
        a.addEventListener('click', event => {
          event.preventDefault();
          if (location.hash !== t.hash) {
            history.replaceState(null, '', location.pathname + location.search + t.hash);
          }
          activate(t.id);
        });
        li.append(a);
      }
      t.li = li;
      t.link = li.querySelector('a');
    }
    const alreadyOrdered = ordered.every((t, idx) =>
      t.li.parentElement === tabsUl && (idx === 0 || ordered[idx - 1].li.nextElementSibling === t.li));
    if (!alreadyOrdered) {
      for (const t of ordered) tabsUl.append(t.li);
    }
    syncByHash();
  }

  function register(entry) {
    if (!isUserPage) return;
    tabs.push(entry);
    if (!observerStarted) {
      observerStarted = true;
      window.addEventListener('hashchange', syncByHash);
      const observer = new MutationObserver(mountAll);
      observer.observe(document.body, { childList: true, subtree: true });
    }
    mountAll();
  }

  return { isUserPage, register, syncNativeStyle, mountAll };
})();

// Injects a native-styled "Settings" tab on Drupal /user pages for managing
// multiple AI providers, model lists (fetch & hide), and the active answering model.
(() => {
  'use strict';
  if (!VLEUserTabs.isUserPage) return;

  const hashTarget = '#vle-evolved-settings';
  const rootId = 'vle-evolved-settings-root';
  const tabClass = 'vle-evolved-settings-tab';
  let host = null;
  let ui = null;
  let selectedProviderId = '';
  let fetchingProviderId = '';
  let showHiddenModels = true;
  let templateChoice = 'deepseek';
  let customSubTemplate = 'custom';
  let statusNotice = { text: '', kind: '' };

  function notifyConfigChanged() {
    window.dispatchEvent(new CustomEvent('vle-ai-config-changed'));
  }

  function syncNativeStyle(targetHost) {
    VLEUserTabs.syncNativeStyle(targetHost);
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
      legend {
        font-weight: bold;
        padding: 0 6px;
        color: #222;
      }
      .notice {
        margin: 0 0 12px;
        padding: 8px 12px;
        border: 1px solid #ccc;
        background: #f5f5f5;
      }
      .notice.ok { border-color: #b7d5b7; background: #f3faf3; color: #1e561e; }
      .notice.err { border-color: #d8a4a4; background: #fdf3f3; color: #8d0000; }
      .notice:empty { display: none; }
      .form-item { margin: 0 0 12px; }
      .form-item label { display: block; font-weight: bold; margin-bottom: 3px; }
      .description { color: #666; font-size: 0.9em; margin-top: 3px; }
      input[type=text], input[type=password], input[type=url], select {
        font: inherit;
        padding: 4px 6px;
        border: 1px solid #bbb;
        background: #fff;
        color: #222;
        max-width: 100%;
      }
      input.wide, select.wide { width: 100%; max-width: 480px; }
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
      button.link-btn {
        border: 0;
        background: transparent;
        color: var(--vle-link-color, #ba0000);
        padding: 2px 4px;
        margin: 0 4px 0 0;
      }
      button.link-btn:hover:not(:disabled) { text-decoration: underline; background: transparent; }
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin-bottom: 12px;
        padding-bottom: 10px;
        border-bottom: 1px solid #e2e2e2;
      }
      .layout {
        display: grid;
        grid-template-columns: 220px minmax(0, 1fr);
        gap: 16px;
        align-items: start;
      }
      @media (max-width: 720px) {
        .layout { grid-template-columns: 1fr; }
      }
      .provider-list {
        list-style: none;
        margin: 0;
        padding: 0;
        border: 1px solid #d6d6d6;
        background: #fafafa;
      }
      .provider-list li {
        border-bottom: 1px solid #e2e2e2;
      }
      .provider-list li:last-child { border-bottom: 0; }
      .provider-item {
        display: block;
        width: 100%;
        text-align: left;
        border: 0;
        margin: 0;
        padding: 8px 10px;
        background: transparent;
      }
      .provider-item:hover { background: #efefef; }
      .provider-item.selected {
        background: #fff;
        border-left: 3px solid var(--vle-link-color, #ba0000);
        padding-left: 7px;
        font-weight: bold;
      }
      .provider-meta {
        display: block;
        font-weight: normal;
        font-size: 0.88em;
        color: #666;
        margin-top: 2px;
      }
      .editor-box {
        border: 1px solid #d6d6d6;
        background: #fcfcfc;
        padding: 12px 14px;
      }
      .row-inline {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }
      .models-header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin: 14px 0 8px;
        padding-top: 12px;
        border-top: 1px solid #e2e2e2;
      }
      table.models-table {
        width: 100%;
        border-collapse: collapse;
        margin-top: 8px;
        background: #fff;
      }
      table.models-table th, table.models-table td {
        border: 1px solid #ddd;
        padding: 5px 8px;
        text-align: left;
        vertical-align: middle;
      }
      table.models-table th { background: #f2f2f2; font-weight: bold; }
      tr.is-hidden td.model-id { color: #888; text-decoration: line-through; }
      .badge {
        display: inline-block;
        padding: 1px 6px;
        font-size: 0.85em;
        border: 1px solid #ccc;
        background: #f5f5f5;
        color: #444;
        white-space: nowrap;
      }
      table.models-table td.model-actions { white-space: nowrap; }
      .badge.active-badge {
        border-color: var(--vle-link-color, #ba0000);
        color: var(--vle-link-color, #ba0000);
        background: #fff7f7;
      }
      .empty { color: #666; padding: 10px 0; margin: 0; }
      .checkbox-inline { display: inline-flex; align-items: center; gap: 5px; font-weight: normal; cursor: pointer; }
      [hidden] { display: none !important; }
    </style>
    <div class="settings-body"></div>`;
    return host;
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function protocolLabel(id) {
    return VLEProviders.protocols.find(p => p.id === id)?.label || id;
  }

  function setNotice(text, kind = '') {
    statusNotice = { text, kind };
    const el = ui?.querySelector('.notice');
    if (el) {
      el.textContent = text;
      el.className = 'notice' + (kind ? ' ' + kind : '');
    }
  }

  function render() {
    if (!ui) return;
    syncNativeStyle(host);
    const body = ui.querySelector('.settings-body');
    if (!VLEProviders.gmAvailable()) {
      body.innerHTML = `<fieldset><legend>CDUTOBU VLE Evolved 设置</legend>
        <p class="empty">请通过 Tampermonkey 安装脚本后再配置 Provider 与 API Key。</p></fieldset>`;
      return;
    }

    const config = VLEProviders.loadConfig();
    if (!selectedProviderId || !config.providers.some(p => p.id === selectedProviderId)) {
      selectedProviderId = config.active?.providerId || config.providers[0]?.id || '';
    }
    const selected = config.providers.find(p => p.id === selectedProviderId) || null;
    const activeKey = config.active?.providerId && config.active?.modelId
      ? `${config.active.providerId}::${config.active.modelId}` : '';

    // Build active model selector options grouped by provider (excluding hidden models).
    let modelOptionsHtml = '';
    let availableModelCount = 0;
    for (const p of config.providers) {
      const visible = VLEProviders.visibleModels(p);
      if (!visible.length) continue;
      availableModelCount += visible.length;
      const keyTag = p.apiKey ? '' : '（未填 Key）';
      modelOptionsHtml += `<optgroup label="${esc(p.name + keyTag)}">`;
      for (const m of visible) {
        const val = `${p.id}::${m}`;
        modelOptionsHtml += `<option value="${esc(val)}"${val === activeKey ? ' selected' : ''}>${esc(m)}</option>`;
      }
      modelOptionsHtml += '</optgroup>';
    }
    if (!availableModelCount) {
      modelOptionsHtml = '<option value="">暂无可选模型，请先添加 Provider 与模型</option>';
    }

    const providerListHtml = config.providers.length
      ? `<ul class="provider-list">${config.providers.map(p => {
          const visCount = VLEProviders.visibleModels(p).length;
          const totalCount = p.models.length;
          const isSelected = p.id === selectedProviderId;
          return `<li><button type="button" class="provider-item${isSelected ? ' selected' : ''}" data-select-provider="${esc(p.id)}">
            ${esc(p.name)}
            <span class="provider-meta">${esc(p.protocol)} · ${p.apiKey ? '已设 Key' : '未设 Key'} · ${visCount}/${totalCount} 模型</span>
          </button></li>`;
        }).join('')}</ul>`
      : '<p class="empty">还没有配置 Provider，请从上方模板添加一个。</p>';

    let editorHtml = '<div class="editor-box"><p class="empty">请在左侧选择一个 Provider，或从上方模板新建。</p></div>';
    if (selected) {
      const hiddenSet = new Set(selected.hiddenModels || []);
      const listedModels = showHiddenModels
        ? selected.models
        : selected.models.filter(m => !hiddenSet.has(m));
      const isFetching = fetchingProviderId === selected.id;
      const rowsHtml = listedModels.length
        ? `<table class="models-table"><thead><tr><th style="width:48px;text-align:center">显示</th><th>模型 ID</th><th>状态</th><th>操作</th></tr></thead><tbody>${listedModels.map(m => {
            const isHidden = hiddenSet.has(m);
            const isCurrent = config.active?.providerId === selected.id && config.active?.modelId === m;
            return `<tr class="${isHidden ? 'is-hidden' : ''}">
              <td style="text-align:center"><input type="checkbox" data-toggle-visible="${esc(m)}" aria-label="显示模型 ${esc(m)}"${isHidden ? '' : ' checked'}></td>
              <td class="model-id">${esc(m)}</td>
              <td>${isCurrent ? '<span class="badge active-badge">当前答题模型</span>' : isHidden ? '<span class="badge">已隐藏</span>' : '<span class="badge">可选</span>'}</td>
              <td class="model-actions">
                ${!isHidden && !isCurrent ? `<button type="button" class="link-btn" data-use-model="${esc(m)}">设为答题模型</button>` : ''}
                <button type="button" class="link-btn" data-remove-model="${esc(m)}">删除</button>
              </td>
            </tr>`;
          }).join('')}</tbody></table>`
        : '<p class="empty">当前没有可显示的模型。可点击“拉取模型列表”或手动添加模型 ID。</p>';

      editorHtml = `<div class="editor-box">
        <div class="form-item">
          <label for="vle-p-name">Provider 名称</label>
          <input id="vle-p-name" class="wide" type="text" data-field="name" value="${esc(selected.name)}" placeholder="例如 DeepSeek / My OpenAI">
        </div>
        <div class="form-item">
          <label for="vle-p-protocol">接口协议</label>
          <select id="vle-p-protocol" class="wide" data-field="protocol">
            ${VLEProviders.protocols.map(pr => `<option value="${esc(pr.id)}"${pr.id === selected.protocol ? ' selected' : ''}>${esc(pr.label)}</option>`).join('')}
          </select>
        </div>
        <div class="form-item">
          <label for="vle-p-url">Base URL</label>
          <input id="vle-p-url" class="wide" type="url" data-field="baseUrl" value="${esc(selected.baseUrl)}" placeholder="https://api.openai.com/v1">
          <div class="description">自动按协议拼接路径（/chat/completions、/responses 或 /messages），也可直接填写完整端点。</div>
        </div>
        <div class="form-item">
          <label for="vle-p-key">API Key</label>
          <input id="vle-p-key" class="wide" type="password" data-field="apiKey" autocomplete="off" spellcheck="false"
            placeholder="${selected.apiKey ? '已保存（留空保存将保留原 Key）' : '粘贴 API Key'}">
          <div class="description">${selected.apiKey ? '已保存 API Key（不回显明文）。' : '尚未配置 API Key。'} Key 仅存于油猴脚本存储，不写入网页存储。</div>
        </div>
        <div class="row-inline">
          <button type="button" class="primary" data-action="save-provider">保存 Provider</button>
          ${selected.apiKey ? '<button type="button" data-action="clear-key">清除 Key</button>' : ''}
          <button type="button" data-action="delete-provider">删除 Provider</button>
        </div>

        <div class="models-header">
          <strong>模型列表（共 ${selected.models.length} 个，已隐藏 ${selected.hiddenModels.length} 个）</strong>
          <label class="checkbox-inline"><input type="checkbox" data-action="toggle-show-hidden"${showHiddenModels ? ' checked' : ''}> 显示已隐藏模型</label>
        </div>
        <div class="row-inline">
          <button type="button" data-action="fetch-models"${isFetching ? ' disabled' : ''}>${isFetching ? '正在拉取模型…' : '从接口拉取模型列表'}</button>
          <input type="text" data-field="manualModel" placeholder="手动添加模型 ID，如 gpt-4.1" style="min-width:220px">
          <button type="button" data-action="add-model">添加模型</button>
        </div>
        ${rowsHtml}
      </div>`;
    }

    body.innerHTML = `
      <div class="notice${statusNotice.kind ? ' ' + statusNotice.kind : ''}" role="status" aria-live="polite">${esc(statusNotice.text)}</div>
      <fieldset>
        <legend>答题模型</legend>
        <div class="form-item">
          <label for="vle-active-model">当前用于解题助手的模型</label>
          <select id="vle-active-model" class="wide" data-action="select-active-model"${availableModelCount ? '' : ' disabled'}>
            ${modelOptionsHtml}
          </select>
          <div class="description">仅列出下方各 Provider 中未被隐藏的模型。切换后左侧“解题助手”会立即生效。</div>
        </div>
      </fieldset>
      <fieldset>
        <legend>Provider 配置（支持多 Provider 与多协议）</legend>
        <div class="toolbar">
          <label for="vle-template-select" style="font-weight:bold;margin:0">从模板新建：</label>
          <select id="vle-template-select" data-field="template">
            <option value="deepseek"${templateChoice === 'deepseek' ? ' selected' : ''}>DeepSeek（OpenAI Chat）</option>
            <option value="custom"${templateChoice === 'custom' ? ' selected' : ''}>自定义兼容接口</option>
          </select>
          <select id="vle-custom-subtemplate" data-field="customSubTemplate"${templateChoice === 'custom' ? '' : ' hidden'}>
            <option value="custom"${customSubTemplate === 'custom' ? ' selected' : ''}>空白自定义（OpenAI Chat）</option>
            <option value="openai-responses"${customSubTemplate === 'openai-responses' ? ' selected' : ''}>OpenAI（Responses）</option>
            <option value="openai-chat"${customSubTemplate === 'openai-chat' ? ' selected' : ''}>OpenAI（Chat Completions）</option>
            <option value="anthropic"${customSubTemplate === 'anthropic' ? ' selected' : ''}>Anthropic（Messages）</option>
          </select>
          <button type="button" data-action="add-provider">添加 Provider</button>
        </div>
        <div class="layout">
          <div>${providerListHtml}</div>
          <div>${editorHtml}</div>
        </div>
      </fieldset>`;

    bindEvents();
  }

  function readEditorPatch(config, provider) {
    const nameInput = ui.querySelector('[data-field="name"]');
    const protocolSelect = ui.querySelector('[data-field="protocol"]');
    const urlInput = ui.querySelector('[data-field="baseUrl"]');
    const keyInput = ui.querySelector('[data-field="apiKey"]');
    const rawKey = keyInput ? keyInput.value.trim() : '';
    if (rawKey && (rawKey.length < 6 || rawKey.length > 512 || /\s/.test(rawKey))) {
      throw new Error('API Key 格式不正确（不能包含空白字符）。');
    }
    const baseUrl = urlInput ? urlInput.value.trim() : provider.baseUrl;
    if (baseUrl) VLEProviders.validateBaseUrl(baseUrl);
    return {
      ...provider,
      name: (nameInput?.value || '').trim() || provider.name,
      protocol: protocolSelect?.value || provider.protocol,
      baseUrl: baseUrl.replace(/\/+$/, ''),
      apiKey: rawKey || provider.apiKey
    };
  }

  function bindEvents() {
    const activeSelect = ui.querySelector('[data-action="select-active-model"]');
    activeSelect?.addEventListener('change', () => {
      const value = activeSelect.value;
      const [providerId, ...rest] = value.split('::');
      const modelId = rest.join('::');
      const config = VLEProviders.loadConfig();
      config.active = { providerId, modelId };
      VLEProviders.saveConfig(config);
      notifyConfigChanged();
      setNotice(`已切换答题模型为：${modelId}`, 'ok');
      render();
    });

    const tplSelect = ui.querySelector('[data-field="template"]');
    const subSelect = ui.querySelector('[data-field="customSubTemplate"]');
    tplSelect?.addEventListener('change', () => {
      templateChoice = tplSelect.value || 'deepseek';
      if (subSelect) subSelect.hidden = templateChoice !== 'custom';
    });
    subSelect?.addEventListener('change', () => {
      customSubTemplate = subSelect.value || 'custom';
    });

    ui.querySelector('[data-action="add-provider"]')?.addEventListener('click', () => {
      const mainTpl = tplSelect?.value || 'deepseek';
      const tpl = mainTpl === 'custom' ? (subSelect?.value || 'custom') : mainTpl;
      const config = VLEProviders.loadConfig();
      const created = VLEProviders.createFromTemplate(tpl);
      // Avoid duplicate display names when adding multiple from same template.
      const sameCount = config.providers.filter(p => p.name === created.name || p.name.startsWith(created.name + ' #')).length;
      if (sameCount > 0) created.name = `${created.name} #${sameCount + 1}`;
      config.providers.push(created);
      VLEProviders.saveConfig(config);
      selectedProviderId = created.id;
      notifyConfigChanged();
      setNotice(`已添加 Provider「${created.name}」，请填写 API Key 后保存。`, 'ok');
      render();
    });

    for (const btn of ui.querySelectorAll('[data-select-provider]')) {
      btn.addEventListener('click', () => {
        selectedProviderId = btn.getAttribute('data-select-provider') || '';
        statusNotice = { text: '', kind: '' };
        render();
      });
    }

    ui.querySelector('[data-action="save-provider"]')?.addEventListener('click', () => {
      try {
        const config = VLEProviders.loadConfig();
        const idx = config.providers.findIndex(p => p.id === selectedProviderId);
        if (idx < 0) return;
        config.providers[idx] = VLEProviders.normalizeProvider(readEditorPatch(config, config.providers[idx]));
        VLEProviders.saveConfig(config);
        notifyConfigChanged();
        setNotice(`已保存 Provider「${config.providers[idx].name}」。`, 'ok');
        render();
      } catch (err) {
        setNotice(err.message || '保存失败。', 'err');
      }
    });

    ui.querySelector('[data-action="clear-key"]')?.addEventListener('click', () => {
      const config = VLEProviders.loadConfig();
      const idx = config.providers.findIndex(p => p.id === selectedProviderId);
      if (idx < 0) return;
      config.providers[idx].apiKey = '';
      VLEProviders.saveConfig(config);
      notifyConfigChanged();
      setNotice(`已清除「${config.providers[idx].name}」的 API Key。`, 'ok');
      render();
    });

    ui.querySelector('[data-action="delete-provider"]')?.addEventListener('click', () => {
      const config = VLEProviders.loadConfig();
      const target = config.providers.find(p => p.id === selectedProviderId);
      if (!target) return;
      config.providers = config.providers.filter(p => p.id !== selectedProviderId);
      selectedProviderId = config.providers[0]?.id || '';
      VLEProviders.saveConfig(config);
      notifyConfigChanged();
      setNotice(`已删除 Provider「${target.name}」。`, 'ok');
      render();
    });

    ui.querySelector('[data-action="toggle-show-hidden"]')?.addEventListener('change', event => {
      showHiddenModels = Boolean(event.target.checked);
      render();
    });

    ui.querySelector('[data-action="add-model"]')?.addEventListener('click', () => {
      const input = ui.querySelector('[data-field="manualModel"]');
      const modelId = (input?.value || '').trim();
      if (!modelId || /\s/.test(modelId)) {
        setNotice('请输入有效的模型 ID（不能包含空白字符）。', 'err');
        return;
      }
      const config = VLEProviders.loadConfig();
      const p = config.providers.find(item => item.id === selectedProviderId);
      if (!p) return;
      if (!p.models.includes(modelId)) p.models.push(modelId);
      p.hiddenModels = p.hiddenModels.filter(m => m !== modelId);
      VLEProviders.saveConfig(config);
      notifyConfigChanged();
      setNotice(`已添加模型：${modelId}`, 'ok');
      render();
    });

    ui.querySelector('[data-action="fetch-models"]')?.addEventListener('click', async () => {
      let updated;
      try {
        const config = VLEProviders.loadConfig();
        const idx = config.providers.findIndex(item => item.id === selectedProviderId);
        if (idx < 0) return;
        updated = VLEProviders.normalizeProvider(readEditorPatch(config, config.providers[idx]));
        config.providers[idx] = updated;
        VLEProviders.saveConfig(config);
      } catch (err) {
        setNotice(err.message || '请先填写正确的 Base URL 和 API Key。', 'err');
        return;
      }
      fetchingProviderId = updated.id;
      setNotice(`正在从 ${updated.name} 拉取模型列表…`, '');
      render();
      try {
        const fetched = await VLEProviders.fetchModels(updated);
        const config = VLEProviders.loadConfig();
        const idx = config.providers.findIndex(item => item.id === updated.id);
        if (idx >= 0) {
          const merged = new Set([...config.providers[idx].models, ...fetched]);
          config.providers[idx].models = [...merged].sort((a, b) => a.localeCompare(b));
          VLEProviders.saveConfig(config);
          notifyConfigChanged();
        }
        fetchingProviderId = '';
        setNotice(`已拉取 ${fetched.length} 个模型并合并到「${updated.name}」。`, 'ok');
        render();
      } catch (err) {
        fetchingProviderId = '';
        setNotice(err.message || '拉取模型列表失败。', 'err');
        render();
      }
    });

    for (const btn of ui.querySelectorAll('[data-use-model]')) {
      btn.addEventListener('click', () => {
        const modelId = btn.getAttribute('data-use-model') || '';
        const config = VLEProviders.loadConfig();
        config.active = { providerId: selectedProviderId, modelId };
        VLEProviders.saveConfig(config);
        notifyConfigChanged();
        setNotice(`已将答题模型设为：${modelId}`, 'ok');
        render();
      });
    }

    for (const checkbox of ui.querySelectorAll('[data-toggle-visible]')) {
      checkbox.addEventListener('change', () => {
        const modelId = checkbox.getAttribute('data-toggle-visible') || '';
        const config = VLEProviders.loadConfig();
        const p = config.providers.find(item => item.id === selectedProviderId);
        if (!p) return;
        const hidden = new Set(p.hiddenModels || []);
        if (checkbox.checked) hidden.delete(modelId);
        else hidden.add(modelId);
        p.hiddenModels = [...hidden];
        VLEProviders.saveConfig(config);
        notifyConfigChanged();
        setNotice(checkbox.checked ? `已显示模型：${modelId}` : `已隐藏模型：${modelId}`, 'ok');
        render();
      });
    }

    for (const btn of ui.querySelectorAll('[data-remove-model]')) {
      btn.addEventListener('click', () => {
        const modelId = btn.getAttribute('data-remove-model') || '';
        const config = VLEProviders.loadConfig();
        const p = config.providers.find(item => item.id === selectedProviderId);
        if (!p) return;
        p.models = p.models.filter(m => m !== modelId);
        p.hiddenModels = p.hiddenModels.filter(m => m !== modelId);
        VLEProviders.saveConfig(config);
        notifyConfigChanged();
        setNotice(`已移除模型：${modelId}`, 'ok');
        render();
      });
    }
  }

  VLEUserTabs.register({
    id: 'settings',
    order: 20,
    hash: hashTarget,
    label: 'Settings',
    tabClass,
    ensureHost,
    render
  });
})();
