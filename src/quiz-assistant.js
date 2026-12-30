(() => {
  'use strict';
  if (window.top !== window.self || document.getElementById('vle-deepseek-assistant')) return;
  const hostedName = 'vle-deepseek-hosted-mode';
  const confidenceFloor = 0.85;
  const hostedRandomFloor = 0.30;
  const supportedImage = /\.(?:png|jpe?g|gif|webp)$/i;
  const highlightClass = 'vle-ai-suggested-option';
  const highlightTableClass = 'vle-ai-suggestion-table';
  const highlightedElements = new Set();
  const highlightedTables = new Set();
  let highlightedFingerprint = '';
  const highlightStyle = document.createElement('style');
  highlightStyle.textContent = `
    #quiz-question-answering-form table.${highlightTableClass} {
      border-collapse: collapse !important;
      border-spacing: 0 !important;
    }
    #quiz-question-answering-form input.${highlightClass},
    #quiz-question-answering-form tr.${highlightClass},
    #quiz-question-answering-form tr.${highlightClass} > td,
    #quiz-question-answering-form tr.${highlightClass} > th {
      background-color: #fff3a3 !important;
    }
    #quiz-question-answering-form tr.${highlightClass} > td,
    #quiz-question-answering-form tr.${highlightClass} > th {
      border-inline-color: #fff3a3 !important;
    }`;
  document.head.append(highlightStyle);
  const host = document.createElement('section');
  host.id = 'vle-deepseek-assistant';
  host.className = 'block block-vle-assistant';
  const ui = host.attachShadow({ mode: 'closed' });
  ui.innerHTML = `<style>
    :host { display:block; }
    * { box-sizing:border-box; } h2 {margin:0;display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 6px}
    h2 .model-link{font-size:.78em;font-weight:normal;overflow-wrap:anywhere;color:var(--vle-link-color,#ba0000);text-decoration:var(--vle-link-decoration,none)}
    h2 .model-link:hover{text-decoration:underline}
    p {margin:8px 0;overflow-wrap:anywhere} button,input{font:inherit}
    .hosted-row{display:flex;align-items:center;gap:6px;margin:2px 0 8px}.hosted-row label{display:inline-flex;align-items:center;gap:5px;cursor:pointer}.hosted-row input{margin:0}.info{display:inline-grid;place-items:center;width:16px;height:16px;border:1px solid #888;border-radius:50%;font-size:12px;line-height:1;cursor:help;opacity:.8}.info:focus{outline:2px solid #555}
    button {padding:5px 8px;margin:4px 3px 4px 0;border:1px solid #bbb;background:#fafafa;color:#222;cursor:pointer}
    button:disabled{opacity:.5;cursor:default} button.primary{background:var(--vle-link-color,#555);color:#fff;border-color:var(--vle-link-color,#555)}
    .small{opacity:.8}.result{white-space:pre-wrap;max-height:300px;overflow:auto}
    a{color:var(--vle-link-color,inherit);text-decoration:var(--vle-link-decoration,none)} a:hover{text-decoration:underline} [hidden]{display:none!important}
  </style><h2><span>解题助手</span><a class="model-link" href="/user#vle-evolved-settings"></a></h2>
  <div class="assistant-content">
  <p class="state" role="status" aria-live="polite">正在识别页面…</p>
  <div><button class="solve" type="button">解答当前题目</button></div>
  <div><button class="auto primary" type="button">自动答题</button>
    <button class="stop" type="button" disabled>停止</button></div>
  <div class="hosted-row"><label><input class="hosted" type="checkbox"> 托管模式</label>
    <span class="info" title="托管模式开启后，自动答题遇到置信度低于 85% 的答案会继续使用模型建议；低于 30% 时选择题随机选一个选项，填空题继续使用模型给出的文字答案；最后一题填写完成后会自动点击 Finish 提交。没有可用答案或题目结构不受支持时仍会暂停。" aria-label="托管模式说明" tabindex="0">ⓘ</span></div>
  <p class="result"></p>
  </div>`;
  const find = s => ui.querySelector(s);
  const modelLink = find('.model-link');
  const state = find('.state');
  const result = find('.result');
  const solveButton = find('.solve');
  const autoButton = find('.auto');
  const stopButton = find('.stop');
  const hostedCheckbox = find('.hosted');
  let busy = false;
  let controller;
  let generation = 0;
  let suggestion = null;
  let tabData = {};
  let run = { enabled: false };
  let lastFingerprint = '';
  let nextCheckTimer;
  const boundForms = new WeakSet();
  const capturedImageFingerprints = new Set();
  let capturedResultsPath = '';
  let capturedFeedbackPath = '';
  let advancingFeedbackPath = '';
  const gmAvailable = VLEProviders.gmAvailable();
  const canContinue = typeof GM_getTab === 'function' && typeof GM_saveTab === 'function';
  const ready = new Promise(resolve => {
    if (!canContinue) return resolve();
    GM_getTab(data => { tabData = data || {}; run = tabData.vleQuizAI || { enabled: false }; resolve(); });
  });

  function putRun(next) {
    run = next;
    tabData.vleQuizAI = run;
    if (canContinue) GM_saveTab(tabData);
  }
  function getHostedMode() { try { return gmAvailable && GM_getValue(hostedName, false) === true; } catch { return false; } }
  function quizPath() { return location.pathname.match(/^\/node\/\d+\/take(?:\/\d+(?:\/feedback)?)?\/?$/)?.[0].match(/^\/node\/\d+\/take/)?.[0] || ''; }
  function feedbackForm() {
    const form = document.querySelector('#quiz-take-question-feedback-form');
    if (!form || !shown(form)) return null;
    const button = form.querySelector('#edit-next, #edit-actions input[type=submit], input[type=submit][name="op"]');
    return shown(button) ? { form, button } : null;
  }
  function quizTitle() {
    const h1 = document.querySelector('#content h1, #page-title, h1');
    return (h1?.textContent || document.title.split('|')[0] || 'Quiz').trim();
  }
  function shown(el) { return !!el && !el.disabled && !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'; }

  function readCurrentUserAnswer(q) {
    if (q.type === 'short') {
      const text = (q.field?.input?.value || '').trim();
      return text ? { text, indices: [], texts: [] } : null;
    }
    const indices = [];
    const texts = [];
    q.options.forEach((opt, idx) => {
      if (opt.input.checked) { indices.push(idx); texts.push(opt.text); }
    });
    return indices.length ? { indices, texts, text: '' } : null;
  }

  function currentSnapshotId() {
    if (tabData.vleSnapshot && tabData.vleSnapshot.quizPath === quizPath()) {
      return tabData.vleSnapshot.id || '';
    }
    return '';
  }

  function rememberSnapshotId(id) {
    if (!id) return;
    tabData.vleSnapshot = { id, quizPath: quizPath() };
    if (canContinue) GM_saveTab(tabData);
  }

  function captureSnapshot(q, { images, ai, includeAnswer = true } = {}) {
    if (typeof VLESnapshots === 'undefined' || !VLESnapshots.gmAvailable() || !q?.fingerprint) return;
    const params = {
      snapshotId: currentSnapshotId(),
      quizPath: quizPath(),
      title: quizTitle(),
      progress: q.progress,
      question: q
    };
    if (images) params.images = images;
    if (ai !== undefined) params.ai = ai;
    if (includeAnswer) {
      const userAnswer = readCurrentUserAnswer(q);
      if (userAnswer) params.userAnswer = userAnswer;
    }
    const id = VLESnapshots.upsertQuestion(params);
    if (id) rememberSnapshotId(id);

    // Lazily fetch same-origin question images once per question so manual attempts also keep images.
    if (!images && Array.isArray(q.images) && q.images.length && !capturedImageFingerprints.has(q.fingerprint)) {
      capturedImageFingerprints.add(q.fingerprint);
      Promise.all(q.images.map(url => imageData(url).catch(() => null))).then(list => {
        const valid = list.filter(Boolean);
        if (!valid.length) return;
        const nextId = VLESnapshots.upsertQuestion({
          snapshotId: id || currentSnapshotId(),
          quizPath: quizPath(),
          title: quizTitle(),
          progress: q.progress,
          question: q,
          images: valid
        });
        if (nextId) rememberSnapshotId(nextId);
      }).catch(() => {});
    }
  }

  function captureFeedbackScore(fb) {
    if (!fb || typeof VLESnapshots === 'undefined' || !VLESnapshots.gmAvailable()) return;
    const key = location.pathname + location.search;
    if (capturedFeedbackPath === key) return;
    capturedFeedbackPath = key;
    const scoreText = fb.form.querySelector('.quiz-report-score-container')?.textContent.trim() || '';
    const stem = [...fb.form.querySelectorAll('.field-name-body p, fieldset p')]
      .map(p => p.textContent.trim()).filter(Boolean).join('\n');
    if (!scoreText) return;
    const nodeMatch = /^\/node\/(\d+)/.exec(location.pathname);
    VLESnapshots.recordResults({
      snapshotId: currentSnapshotId(),
      nodeId: nodeMatch ? nodeMatch[1] : '',
      title: quizTitle(),
      scoreText: '',
      items: [{ stem, scoreText }]
    });
  }

  function advanceFeedbackIfRunning(fb) {
    if (!fb || !run.enabled || run.quizPath !== quizPath()) return false;
    const key = location.pathname + location.search;
    if (advancingFeedbackPath === key) return true;
    const action = (fb.button.value || fb.button.textContent || '').trim().toLowerCase();
    if (action === 'finish') {
      if (run.hosted === true) {
        advancingFeedbackPath = key;
        putRun({ enabled: false });
        busy = false;
        state.textContent = '托管模式：单题反馈已记录，正在自动提交…';
        buttons();
        fb.button.click();
        return true;
      }
      halt('已到达最后一题反馈页，请核对后由你点击 Finish 正式提交。');
      return true;
    }
    advancingFeedbackPath = key;
    putRun({ ...run, enabled: true, phase: 'navigating' });
    state.textContent = '自动答题：已通过单题反馈页，正在进入下一题…';
    buttons();
    fb.button.click();
    return true;
  }

  function captureResultsIfPresent() {
    if (typeof VLESnapshots === 'undefined' || !VLESnapshots.gmAvailable()) return;
    const scoreEl = document.querySelector('.quiz-score');
    const resultFieldsets = [...document.querySelectorAll('fieldset.quiz-result')];
    if (!scoreEl && !resultFieldsets.length) return;
    const key = location.pathname + location.search + '|' + (scoreEl?.textContent || '') + '|' + resultFieldsets.length;
    if (capturedResultsPath === key) return;
    capturedResultsPath = key;
    const nodeMatch = /^\/node\/(\d+)/.exec(location.pathname);
    const items = resultFieldsets.map(fs => {
      const ps = [...fs.querySelectorAll('p')].map(p => p.textContent.trim()).filter(Boolean);
      const scoreLine = ps.find(t => /^Score:/i.test(t)) || '';
      const stem = ps.find(t => !/^Score:/i.test(t)) || '';
      return { stem, scoreText: scoreLine };
    });
    const scoreText = (scoreEl?.textContent || '').replace(/^Your\s+score:\s*/i, '').trim();
    VLESnapshots.recordResults({
      snapshotId: tabData.vleSnapshot?.id || '',
      nodeId: nodeMatch ? nodeMatch[1] : '',
      title: quizTitle(),
      scoreText,
      items
    });
    if (tabData.vleSnapshot) {
      delete tabData.vleSnapshot;
      if (canContinue) GM_saveTab(tabData);
    }
  }

  function bindFormCapture(form) {
    if (!form || boundForms.has(form)) return;
    boundForms.add(form);
    const sync = () => {
      try { captureSnapshot(question(), { includeAnswer: true }); } catch {}
    };
    form.addEventListener('change', sync, true);
    form.addEventListener('submit', sync, true);
    form.addEventListener('click', event => {
      if (event.target && event.target.id === 'edit-navigation-submit') sync();
    }, true);
  }

  function settingsUrl() {
    const userLink = document.querySelector('#block-views-registered-modules-block-1 .more-link a[href^="/user/"]');
    const match = userLink?.getAttribute('href')?.match(/^\/user\/[^/?#]+/);
    return (match ? match[0] : '/user') + '#vle-evolved-settings';
  }

  function refreshModelDisplay() {
    if (!gmAvailable) {
      modelLink.textContent = '';
      modelLink.hidden = true;
      return;
    }
    modelLink.hidden = false;
    modelLink.href = settingsUrl();
    const { provider, modelId } = VLEProviders.getActiveSelection();
    if (provider && modelId && provider.apiKey) {
      modelLink.textContent = `${provider.name} / ${modelId}`;
      modelLink.title = '点击前往个人页 Settings 配置模型与 Provider';
    } else if (provider && modelId) {
      modelLink.textContent = `${provider.name} / ${modelId}（未设 Key）`;
      modelLink.title = '点击前往个人页 Settings 填写 API Key';
    } else {
      modelLink.textContent = '未配置模型';
      modelLink.title = '点击前往个人页 Settings 配置模型与 Provider';
    }
  }

  function clearHighlights() {
    for (const element of highlightedElements) element.classList.remove(highlightClass);
    for (const table of highlightedTables) table.classList.remove(highlightTableClass);
    highlightedElements.clear();
    highlightedTables.clear();
    highlightedFingerprint = '';
  }

  function highlightSuggestion(q, answer) {
    clearHighlights();
    if (q.type === 'short') {
      if (answer.text) {
        q.field.input.classList.add(highlightClass);
        highlightedElements.add(q.field.input);
      }
    }
    for (const index of answer.indices) {
      const row = q.options[index].input.closest('tr');
      row.classList.add(highlightClass);
      highlightedElements.add(row);
      const table = row.closest('table');
      table.classList.add(highlightTableClass);
      highlightedTables.add(table);
    }
    if (highlightedElements.size) highlightedFingerprint = q.fingerprint;
  }

  function mountAI() {
    const region = document.querySelector('#sidebar-first .region-sidebar-first');
    if (region && region.firstElementChild !== host) region.prepend(host);
    syncNativeStyle();
  }

  function syncNativeStyle() {
    const reference = document.querySelector('#block-views-registered-modules-block-1');
    if (!reference) return;
    const typography = ['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'color'];
    const copy = (target, source, properties) => {
      if (!source) return;
      const computed = getComputedStyle(source);
      for (const property of properties) {
        const value = computed.getPropertyValue(property);
        if (target.style.getPropertyValue(property) !== value) target.style.setProperty(property, value);
      }
    };
    copy(host, reference, typography);
    copy(find('h2'), reference.querySelector('h2'), [...typography, 'padding', 'margin', 'border-bottom']);
    copy(find('.assistant-content'), reference.querySelector('.content'), [...typography, 'padding', 'margin']);
    const link = reference.querySelector('.content a');
    if (link) {
      const computed = getComputedStyle(link);
      host.style.setProperty('--vle-link-color', computed.color);
      host.style.setProperty('--vle-link-decoration', computed.textDecorationLine);
    }
  }

  function question() {
    const form = document.querySelector('#quiz-question-answering-form');
    if (!form || !shown(form)) throw new Error('请由你打开 Quiz 并开始尝试，助手不会自动开始测验。');
    const inputs = [...form.querySelectorAll('input[type=radio],input[type=checkbox]')].filter(shown);
    const textInputs = [...form.querySelectorAll('input[type=text],textarea,select')].filter(shown);
    const short = !inputs.length && textInputs.length > 0;
    let field;
    if (short) {
      field = VLEShortAnswer.inspect(textInputs);
      if (!field.input.closest('.quiz-question-short-answer')
          || form.querySelectorAll('.quiz-question-short-answer').length !== 1) {
        throw new Error('填空题容器无法确认，请自行作答。');
      }
    } else if (textInputs.length) throw new Error('混合选择与填空控件暂不支持，请自行作答。');
    const type = short ? 'short' : VLEChoices.classify(inputs);
    const options = inputs.map(input => {
      const row = input.closest('tr');
      const text = row?.innerText.trim();
      if (!row || !text) throw new Error('选项结构不完整，未修改答案。');
      return { input, text, checked: input.checked };
    });
    const stem = [...form.querySelectorAll('p')].filter(p => !p.closest('tr') && shown(p))
      .map(p => p.innerText.trim()).filter(Boolean).join('\n');
    if (!stem || stem.length > 20000 || options.some(o => o.text.length > 6000)) {
      throw new Error('题干为空或过长，已停止。');
    }
    const images = new Set();
    const addImage = raw => {
      if (!raw) throw new Error('题图地址缺失，已停止。');
      if (/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(raw)) {
        if (raw.length > 6 * 1024 * 1024) throw new Error('题图过大，请手动查看。');
        images.add(raw); return;
      }
      const url = new URL(raw, location.href);
      if (url.origin !== location.origin || url.search || url.username || url.password || !supportedImage.test(url.pathname)) {
        throw new Error('题图为外站、带查询参数或格式不支持，请手动查看。');
      }
      url.hash = '';
      images.add(url.href);
    };
    for (const img of form.querySelectorAll('img')) {
      const raw = img.getAttribute('src');
      if (raw?.includes('/modules/file/icons/')) continue;
      if (shown(img)) addImage(raw);
    }
    for (const a of form.querySelectorAll('a[href]')) {
      const raw = a.getAttribute('href');
      const url = new URL(raw, location.href);
      if (supportedImage.test(url.pathname)) addImage(raw);
      else if (a.closest('.file') || /\.(pdf|docx?|svg|pptx?)$/i.test(url.pathname)) {
        throw new Error('本题含不支持的附件，请手动查看后作答。');
      }
    }
    if (form.querySelector('svg,canvas') || images.size > 4) throw new Error('题图数量或格式超出当前支持范围。');
    const progress = document.querySelector('#quiz-progress')?.textContent.trim() || '';
    const fingerprint = JSON.stringify({
      path: quizPath(), progress, type, stem,
      options: options.map(o => [o.input.name, o.input.value, o.text]),
      field: field ? [field.input.name, field.input.id, field.maxLength] : null,
      images: [...images]
    });
    return { form, stem, type, options, field, maxLength: field?.maxLength, images: [...images], progress, fingerprint };
  }

  function buttons() {
    let current = false;
    try { question(); current = true; } catch {}
    solveButton.disabled = busy || run.enabled || !gmAvailable || !current;
    autoButton.disabled = busy || run.enabled || !gmAvailable || !canContinue || !current;
    autoButton.textContent = run.enabled ? '自动答题中…' : '自动答题';
    stopButton.disabled = !busy && !run.enabled;
    hostedCheckbox.disabled = busy || run.enabled || !gmAvailable;
  }

  function halt(message) {
    generation++;
    controller?.abort();
    controller = null;
    busy = false;
    clearTimeout(nextCheckTimer);
    putRun({ enabled: false });
    if (message) state.textContent = message;
    buttons();
  }

  async function imageData(url, signal) {
    if (url.startsWith('data:')) return url;
    const response = await fetch(url, { method: 'GET', credentials: 'same-origin', redirect: 'error', signal });
    if (!response.ok) throw new Error('无法读取题图，未向模型发送不完整题目。');
    const blob = await response.blob();
    if (!/^image\/(png|jpeg|gif|webp)$/i.test(blob.type) || blob.size > 4 * 1024 * 1024) {
      throw new Error('题图格式不支持或超过 4MB。');
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('题图读取失败。'));
      reader.readAsDataURL(blob);
    });
  }

  function applyAnswer(item) {
    if (!item || (item.question.type === 'short' ? !item.answer.text : !item.answer.indices.length)) {
      throw new Error('没有可填写的答案。');
    }
    if (!item.hosted && (item.answer.needsReview || item.answer.confidence < confidenceFloor)) {
      throw new Error('这道题需要先人工核对。');
    }
    const current = question();
    if (current.fingerprint !== item.question.fingerprint) throw new Error('题目已变化，未填入旧答案。');
    const isCurrent = () => question().fingerprint === current.fingerprint;
    if (current.type === 'short') VLEShortAnswer.apply(current.field, item.answer.text, shown, isCurrent);
    else VLEChoices.apply(current.options, item.answer.indices, current.type, shown, isCurrent);
  }

  function hostedAnswer(q, answer) {
    if (answer.confidence < hostedRandomFloor && q.type !== 'short') {
      const index = Math.floor(Math.random() * q.options.length);
      return {
        ...answer, indices: [index], index, needsReview: false,
        reason: `托管模式：置信度低于 ${Math.round(hostedRandomFloor * 100)}%，已随机选择一个选项。`
      };
    }
    if (q.type === 'short' ? !answer.text : !answer.indices.length) return null;
    return { ...answer, needsReview: false };
  }

  async function nextQuestion(item) {
    const current = question();
    if (current.fingerprint !== item.question.fingerprint) throw new Error('题目已变化，未自动翻页。');
    const matches = current.type === 'short' ? VLEShortAnswer.matches(current.field, item.answer.text)
      : VLEChoices.matches(current.options, item.answer.indices);
    if (!matches) throw new Error('答案已变化或未填写成功，未自动翻页。');
    const next = current.form.querySelector('#edit-navigation-submit');
    if (!shown(next)) throw new Error('未识别到可见的下一题按钮。');
    const action = next.value?.trim().toLowerCase();
    if (action !== 'next') {
      if (run.hosted === true && action === 'finish') {
        putRun({ enabled: false });
        busy = false;
        state.textContent = '托管模式：已填入最后一题，正在自动提交…';
        buttons();
        next.click();
        return;
      }
      halt('已填入最后一题，请核对后由你点击 Finish 正式提交。');
      return;
    }
    const steps = (run.steps || 0) + 1;
    if (steps >= 100) { halt('已达到连续处理上限，请人工核对。'); return; }
    putRun({ ...run, enabled: true, steps, lastFingerprint: current.fingerprint, phase: 'navigating' });
    state.textContent = '已填写，正在进入下一题…';
    buttons();
    next.click();
    const started = Date.now();
    const wait = () => {
      if (!run.enabled) return;
      try {
        const fb = feedbackForm();
        if (fb) { captureFeedbackScore(fb); advanceFeedbackIfRunning(fb); return; }
        const q = question();
        if (q.fingerprint !== current.fingerprint) { void solve(true); return; }
      } catch {}
      if (Date.now() - started > 10000) { halt('页面没有进入下一题，已停止，请检查是否需要手动继续。'); return; }
      nextCheckTimer = setTimeout(wait, 400);
    };
    nextCheckTimer = setTimeout(wait, 400);
  }

  async function solve(automatic = false) {
    await ready;
    if (busy || automatic && !run.enabled) return;
    clearHighlights();
    let timer;
    const token = ++generation;
    try {
      const q = question();
      const { provider, modelId } = VLEProviders.getActiveSelection();
      if (!provider || !modelId) {
        throw new Error('请先在个人页 Settings 中配置 Provider 并选择答题模型。');
      }
      if (!provider.apiKey) {
        throw new Error(`请先在个人页 Settings 中为「${provider.name}」填写 API Key。`);
      }
      if (automatic && (run.quizPath !== quizPath() || run.lastFingerprint === q.fingerprint)) {
        throw new Error('测验或题目状态未变化，未重复自动作答。');
      }
      if (automatic) putRun({ ...run, phase: 'solving' });
      busy = true;
      suggestion = null;
      result.textContent = '';
      controller = new AbortController();
      timer = setTimeout(() => controller?.abort(), 65000);
      buttons();
      state.textContent = `${automatic ? '自动答题 · ' : ''}${q.progress || '当前题'}：正在请求 ${provider.name}…`;
      const images = [];
      for (const url of q.images) images.push(await imageData(url, controller.signal));
      if (images.reduce((sum, s) => sum + s.length, 0) > 12 * 1024 * 1024) {
        throw new Error('题图总大小超限，请手动查看。');
      }
      const response = await VLEProviders.requestAnswer(provider, modelId, q, images, controller.signal);
      if (token !== generation) return;
      const current = question();
      if (current.fingerprint !== q.fingerprint) throw new Error('题目已变化，已丢弃旧回答。');
      if (q.type === 'short' ? current.field.value !== q.field.value
        : current.options.some((o, i) => o.checked !== q.options[i].checked)) {
        throw new Error('检测到你手动修改了答案，未覆盖你的输入或选择。');
      }
      let answer = VLEProviders.parseResponse(response, provider.protocol, q.options.length, q.type, q.maxLength);
      const hosted = automatic && run.hosted === true;
      if (hosted) answer = hostedAnswer(q, answer);
      if (!answer) throw new Error('托管模式下没有可填写的答案，已暂停。');
      suggestion = { question: q, answer };
      captureSnapshot(current, {
        images: images.length ? images : undefined,
        ai: {
          model: `${provider.name} / ${modelId}`,
          indices: answer.indices || [],
          texts: (answer.indices || []).map(idx => current.options[idx]?.text || ''),
          text: answer.text || '',
          confidence: answer.confidence,
          needsReview: Boolean(answer.needsReview),
          reason: answer.reason || ''
        }
      });
      if (!automatic) highlightSuggestion(current, answer);
      const hasAnswer = q.type === 'short' ? !!answer.text : !!answer.indices.length;
      const review = answer.needsReview || answer.confidence < confidenceFloor || !hasAnswer;
      const recommendation = q.type === 'short' ? '填空建议：' + answer.text
        : (q.type === 'multiple' ? '建议（多选）：\n' : '建议：') + answer.indices.map(index => q.options[index].text).join('\n');
      result.textContent = `${hasAnswer ? recommendation : '未给出确定答案'}\n置信度：${Math.round(answer.confidence * 100)}%\n${answer.reason}`;
      state.textContent = review && !hosted ? '需要人工核对，请在题目中自行作答；未自动填写或翻页。'
        : automatic ? '正在填写托管模式答案并继续…'
        : q.type === 'short' ? '填空建议已生成，输入框已标黄，请自行填写。'
        : '建议选项已标黄，请在题目中自行选择。';
      if (automatic) {
        if (review && !hosted) { halt('已暂停：这道题需要人工核对。'); return; }
        applyAnswer({ ...suggestion, hosted });
        try { captureSnapshot(question(), { includeAnswer: true }); } catch {}
        busy = false;
        buttons();
        await nextQuestion(suggestion);
      }
    } catch (error) {
      if (token === generation) halt(error.message || '解答失败，已停止。');
    } finally {
      clearTimeout(timer);
      if (token === generation) { busy = false; controller = null; buttons(); }
    }
  }

  solveButton.addEventListener('click', () => { if (run.enabled) halt(); void solve(false); });
  autoButton.addEventListener('click', async () => {
    await ready;
    if (busy || run.enabled) return;
    if (!quizPath()) { state.textContent = '未识别到本次测验路径，不能连续解答。'; return; }
    putRun({ enabled: true, hosted: hostedCheckbox.checked, quizPath: quizPath(), steps: 0, lastFingerprint: '', phase: 'solving' });
    buttons();
    void solve(true);
  });
  stopButton.addEventListener('click', () => halt('已停止，未继续翻页或提交。'));
  hostedCheckbox.checked = getHostedMode();
  hostedCheckbox.addEventListener('change', () => {
    if (gmAvailable) GM_setValue(hostedName, hostedCheckbox.checked);
  });

  function pageChanged() {
    mountAI();
    refreshModelDisplay();
    hostedCheckbox.disabled = busy || run.enabled || !gmAvailable;
    let q;
    try { q = question(); }
    catch (error) {
      clearHighlights();
      const fb = feedbackForm();
      if (fb) {
        captureFeedbackScore(fb);
        if (run.enabled && run.quizPath === quizPath()) {
          advanceFeedbackIfRunning(fb);
          buttons();
          return;
        }
        if (busy) halt(error.message);
        else state.textContent = '当前为单题反馈页，点击 Next question 继续下一题。';
        buttons();
        return;
      }
      captureResultsIfPresent();
      if (run.enabled && run.phase === 'navigating') { buttons(); return; }
      if (run.enabled || busy) halt(error.message);
      else if (!suggestion) state.textContent = document.querySelector('#quiz-question-answering-form')
        ? error.message : '在 Quiz 答题页可解答当前题。';
      buttons(); return;
    }
    bindFormCapture(q.form);
    if (lastFingerprint !== q.fingerprint) {
      captureSnapshot(q, { includeAnswer: true });
    }
    if (highlightedFingerprint && highlightedFingerprint !== q.fingerprint) clearHighlights();
    if (lastFingerprint && lastFingerprint !== q.fingerprint && !busy) {
      suggestion = null; result.textContent = '';
      state.textContent = '题目已变化，请重新解答。';
    }
    lastFingerprint = q.fingerprint;
    if (state.textContent === '正在识别页面…' || /^已识别(?:单选|多选|填空)题/.test(state.textContent)) {
      const { provider, modelId } = VLEProviders.getActiveSelection();
      const kind = q.type === 'short' ? '填空' : q.type === 'multiple' ? '多选' : '单选';
      state.textContent = provider && modelId && provider.apiKey
        ? `已识别${kind}题，可解答。` : `已识别${kind}题，请先在个人页 Settings 配置 API。`;
    }
    buttons();
  }
  window.addEventListener('vle-ai-config-changed', () => {
    refreshModelDisplay();
    pageChanged();
  });
  const observer = new MutationObserver(pageChanged);
  observer.observe(document.body, { childList: true, subtree: true });
  mountAI(); refreshModelDisplay(); pageChanged();
  void ready.then(() => {
    if (!gmAvailable) { state.textContent = '请在油猴中安装此脚本后配置 API。'; buttons(); return; }
    if (run.enabled) {
      if (run.quizPath !== quizPath()) halt('已离开本次测验，连续解答停止。');
      else {
        const fb = feedbackForm();
        if (fb) {
          captureFeedbackScore(fb);
          advanceFeedbackIfRunning(fb);
        } else {
          void solve(true);
        }
      }
    }
  });
})();
