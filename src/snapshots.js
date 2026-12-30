// Local Quiz Snapshot storage, Markdown (embedded Base64 / external images) and zero-dependency ZIP exporter.
const VLESnapshots = (() => {
  'use strict';
  const storageKey = 'vle-quiz-snapshots-v1';
  const maxSnapshots = 80;

  function gmAvailable() {
    return typeof GM_getValue === 'function' && typeof GM_setValue === 'function';
  }

  function makeId() {
    return 'snap_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function loadAll() {
    if (!gmAvailable()) return [];
    try {
      const raw = GM_getValue(storageKey, []);
      if (!Array.isArray(raw)) return [];
      return raw.filter(item => item && typeof item === 'object' && typeof item.id === 'string' && Array.isArray(item.questions));
    } catch { return []; }
  }

  function saveAll(list) {
    if (!gmAvailable()) return;
    const trimmed = Array.isArray(list) ? list.slice(0, maxSnapshots) : [];
    try { GM_setValue(storageKey, trimmed); } catch {}
  }

  function parsePageOrder(progress) {
    const m = /(\d+)\s+of\s+\d+/i.exec(progress || '');
    return m ? Number(m[1]) : null;
  }

  function nodeIdFromPath(path) {
    const m = /^\/node\/(\d+)/.exec(path || '');
    return m ? m[1] : '';
  }

  function findOrCreateSnapshot(list, { snapshotId, quizPath, title, progress }) {
    const now = Date.now();
    const nodeId = nodeIdFromPath(quizPath);
    let snap = snapshotId ? list.find(s => s.id === snapshotId) : null;
    if (!snap && quizPath) {
      const pageNum = parsePageOrder(progress);
      const recent = list.find(s => s.quizPath === quizPath && !s.scoreText && (now - (s.updatedAt || 0) < 3 * 60 * 60 * 1000));
      if (recent && !(pageNum === 1 && recent.questions.length > 1)) snap = recent;
    }
    if (!snap) {
      snap = {
        id: makeId(),
        quizPath: quizPath || '',
        nodeId,
        title: (title || 'Untitled Quiz').trim(),
        startedAt: now,
        updatedAt: now,
        scoreText: '',
        questions: []
      };
      list.unshift(snap);
    } else {
      snap.updatedAt = now;
      if (title && title.trim()) snap.title = title.trim();
      if (!snap.nodeId && nodeId) snap.nodeId = nodeId;
    }
    return snap;
  }

  function upsertQuestion(params) {
    if (!gmAvailable() || !params?.question?.fingerprint) return params?.snapshotId || '';
    const list = loadAll();
    const snap = findOrCreateSnapshot(list, params);
    const q = params.question;
    const order = parsePageOrder(q.progress);
    let entry = snap.questions.find(item => item.fingerprint === q.fingerprint);
    if (!entry) {
      entry = {
        fingerprint: q.fingerprint,
        order: order || (snap.questions.length + 1),
        progress: q.progress || '',
        type: q.type || 'single',
        stem: q.stem || '',
        options: Array.isArray(q.options) ? q.options.map(o => typeof o === 'string' ? o : String(o.text || '')) : [],
        images: [],
        userAnswer: null,
        ai: null,
        scoreText: '',
        updatedAt: Date.now()
      };
      snap.questions.push(entry);
    } else {
      entry.updatedAt = Date.now();
      if (order) entry.order = order;
      if (q.progress) entry.progress = q.progress;
      if (q.stem) entry.stem = q.stem;
      if (Array.isArray(q.options) && q.options.length) {
        entry.options = q.options.map(o => typeof o === 'string' ? o : String(o.text || ''));
      }
    }
    if (Array.isArray(params.images) && params.images.length) {
      const valid = params.images.filter(s => typeof s === 'string' && /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(s));
      if (valid.length) entry.images = valid.slice(0, 4);
    }
    if (params.userAnswer !== undefined) {
      entry.userAnswer = params.userAnswer;
    }
    if (params.ai !== undefined) {
      entry.ai = params.ai;
    }
    snap.questions.sort((a, b) => (a.order || 0) - (b.order || 0));
    snap.updatedAt = Date.now();
    saveAll(list);
    return snap.id;
  }

  function recordResults({ snapshotId, nodeId, title, scoreText, items = [] }) {
    if (!gmAvailable()) return '';
    const list = loadAll();
    let snap = snapshotId ? list.find(s => s.id === snapshotId) : null;
    if (!snap && nodeId) {
      snap = list.find(s => s.nodeId === String(nodeId));
    }
    if (!snap && title) {
      snap = list.find(s => s.title === title.trim());
    }
    if (!snap) return '';
    if (scoreText) snap.scoreText = scoreText.trim();
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const matched = snap.questions.find(q => item.stem && q.stem.trim() === item.stem.trim())
        || snap.questions[i];
      if (matched && item.scoreText) matched.scoreText = item.scoreText.trim();
    }
    snap.updatedAt = Date.now();
    saveAll(list);
    return snap.id;
  }

  function deleteSnapshot(id) {
    const list = loadAll().filter(s => s.id !== id);
    saveAll(list);
    return list;
  }

  function clearAll() {
    saveAll([]);
  }

  function formatTime(ts) {
    if (!Number.isFinite(ts)) return '';
    const d = new Date(ts);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function typeLabel(type) {
    return type === 'short' ? '填空题' : type === 'multiple' ? '多选题' : '单选题';
  }

  function formatUserAnswer(q) {
    const ans = q.userAnswer;
    if (!ans) return '未记录作答';
    if (q.type === 'short') return ans.text ? ans.text : '（空）';
    if (Array.isArray(ans.texts) && ans.texts.length) return ans.texts.join('；');
    if (Array.isArray(ans.indices) && ans.indices.length) {
      return ans.indices.map(i => q.options?.[i] ?? `选项 ${i + 1}`).join('；');
    }
    return '未选择';
  }

  function formatAiAnswer(q) {
    const ai = q.ai;
    if (!ai) return '';
    if (q.type === 'short') return ai.text || '（无确定答案）';
    if (Array.isArray(ai.texts) && ai.texts.length) return ai.texts.join('；');
    if (Array.isArray(ai.indices) && ai.indices.length) {
      return ai.indices.map(i => q.options?.[i] ?? `选项 ${i + 1}`).join('；');
    }
    return '（无确定答案）';
  }

  function parseDataUrl(dataUrl) {
    const m = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl || '');
    if (!m) return null;
    const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
    const b64 = m[2].replace(/\s+/g, '');
    return { ext, b64 };
  }

  function base64ToBytes(b64) {
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return Uint8Array.from(Buffer.from(b64, 'base64'));
  }

  function utf8Bytes(text) {
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(text);
    return Uint8Array.from(Buffer.from(text, 'utf8'));
  }

  function buildMarkdown(snapshot, { embedImages = true } = {}) {
    const lines = [];
    const imageFiles = [];
    lines.push(`# ${snapshot.title || 'Quiz Snapshot'}`);
    lines.push('');
    lines.push(`- 记录时间：${formatTime(snapshot.updatedAt || snapshot.startedAt)}`);
    lines.push(`- 题目数量：${snapshot.questions.length}`);
    if (snapshot.scoreText) lines.push(`- 成绩：${snapshot.scoreText}`);
    lines.push('');

    snapshot.questions.forEach((q, idx) => {
      const num = q.order || (idx + 1);
      lines.push(`## 第 ${num} 题（${typeLabel(q.type)}）`);
      lines.push('');
      lines.push(q.stem || '（无题干）');
      lines.push('');
      if (Array.isArray(q.images) && q.images.length) {
        q.images.forEach((imgUrl, imgIdx) => {
          if (embedImages) {
            lines.push(`![第${num}题附图${imgIdx + 1}](${imgUrl})`);
          } else {
            const parsed = parseDataUrl(imgUrl);
            if (parsed) {
              const relPath = `images/q${num}-${imgIdx + 1}.${parsed.ext}`;
              imageFiles.push({ name: relPath, data: base64ToBytes(parsed.b64) });
              lines.push(`![第${num}题附图${imgIdx + 1}](${relPath})`);
            }
          }
        });
        lines.push('');
      }
      if (q.type !== 'short' && Array.isArray(q.options) && q.options.length) {
        const picked = new Set(q.userAnswer?.indices || []);
        q.options.forEach((opt, optIdx) => {
          lines.push(`- [${picked.has(optIdx) ? 'x' : ' '}] ${opt}`);
        });
        lines.push('');
      }
      // Reference block placed below each question.
      lines.push(`> **我的作答**：${formatUserAnswer(q)}`);
      if (q.ai) {
        const conf = typeof q.ai.confidence === 'number' ? `${Math.round(q.ai.confidence * 100)}%` : '未知';
        const modelTag = q.ai.model ? ` · 模型：${q.ai.model}` : '';
        lines.push(`> **AI 参考**：${formatAiAnswer(q)}（置信度：${conf}${modelTag}）`);
        if (q.ai.reason) lines.push(`> **解析**：${q.ai.reason.replace(/\r?\n/g, ' ')}`);
      }
      if (q.scoreText) lines.push(`> **得分**：${q.scoreText}`);
      lines.push('');
      lines.push('---');
      lines.push('');
    });

    return { markdown: lines.join('\n'), imageFiles };
  }

  // Zero-dependency ZIP (Store method) for exporting quiz.md + images/ folder.
  const crcTable = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZip(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const entry of entries) {
      const nameBytes = utf8Bytes(entry.name);
      const data = entry.data instanceof Uint8Array ? entry.data : utf8Bytes(String(entry.data || ''));
      const crc = crc32(data);
      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
      lv.setUint16(8, 0, true); // Store
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      local.set(nameBytes, 30);
      locals.push(local, data);

      const central = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      central.set(nameBytes, 46);
      centrals.push(central);

      offset += local.length + data.length;
    }
    const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    const total = offset + centralSize + eocd.length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const part of [...locals, ...centrals, eocd]) {
      out.set(part, pos);
      pos += part.length;
    }
    return out;
  }

  function safeFilename(title) {
    return (title || 'quiz-snapshot')
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, '_')
      .slice(0, 60) || 'quiz-snapshot';
  }

  function exportZipBytes(snapshot) {
    const { markdown, imageFiles } = buildMarkdown(snapshot, { embedImages: false });
    const entries = [{ name: 'quiz.md', data: utf8Bytes(markdown) }, ...imageFiles];
    return buildZip(entries);
  }

  function exportBatchMarkdown(snapshots) {
    return snapshots.map(snap => buildMarkdown(snap, { embedImages: true }).markdown).join('\n\n---\n\n');
  }

  function exportBatchZipBytes(snapshots) {
    const entries = [];
    const usedFolders = new Set();
    snapshots.forEach((snap, idx) => {
      const prefix = String(idx + 1).padStart(2, '0') + '_' + safeFilename(snap.title);
      let folder = prefix;
      let suffix = 2;
      while (usedFolders.has(folder)) folder = `${prefix}_${suffix++}`;
      usedFolders.add(folder);
      const { markdown, imageFiles } = buildMarkdown(snap, { embedImages: false });
      entries.push({ name: `${folder}/quiz.md`, data: utf8Bytes(markdown) });
      for (const file of imageFiles) {
        entries.push({ name: `${folder}/${file.name}`, data: file.data });
      }
    });
    return buildZip(entries);
  }

  return {
    storageKey,
    gmAvailable,
    loadAll,
    saveAll,
    upsertQuestion,
    recordResults,
    deleteSnapshot,
    clearAll,
    formatTime,
    typeLabel,
    formatUserAnswer,
    formatAiAnswer,
    buildMarkdown,
    buildZip,
    exportZipBytes,
    exportBatchMarkdown,
    exportBatchZipBytes,
    safeFilename
  };
})();
