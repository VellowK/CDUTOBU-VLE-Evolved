const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = fs.readFileSync('src/snapshots.js', 'utf8');
const samplePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function createSnapshots() {
  const store = {};
  const context = {
    GM_getValue: (k, fb) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : fb),
    GM_setValue: (k, v) => { store[k] = v; },
    Buffer,
    Uint8Array,
    Uint32Array,
    DataView,
    TextEncoder,
    Date,
    Math,
    Number,
    String,
    Array,
    Set
  };
  vm.runInNewContext(source + '\n;globalThis.VLESnapshots = VLESnapshots;', context);
  return { api: context.VLESnapshots, store };
}

test('captures questions with images, AI reference, user answer and results score', () => {
  const { api } = createSnapshots();
  const id = api.upsertQuestion({
    quizPath: '/node/301/take',
    title: 'Weekly Quiz 2',
    progress: 'Page 1 of 2',
    question: {
      fingerprint: 'fp-1',
      progress: 'Page 1 of 2',
      type: 'single',
      stem: 'How many bits in IPv4?',
      options: [{ text: '16' }, { text: '32' }]
    },
    images: [samplePng],
    userAnswer: { indices: [1], texts: ['32'], text: '' },
    ai: { model: 'Anthropic / claude-sonnet-4-5', indices: [1], texts: ['32'], confidence: 0.98, reason: 'IPv4 uses 32 bits.' }
  });
  api.upsertQuestion({
    snapshotId: id,
    quizPath: '/node/301/take',
    title: 'Weekly Quiz 2',
    progress: 'Page 2 of 2',
    question: {
      fingerprint: 'fp-2',
      progress: 'Page 2 of 2',
      type: 'short',
      stem: '6 x 7 = ____',
      options: []
    },
    userAnswer: { indices: [], texts: [], text: '42' }
  });
  api.recordResults({
    snapshotId: id,
    nodeId: '301',
    title: 'Weekly Quiz 2',
    scoreText: '2/2',
    items: [
      { stem: 'How many bits in IPv4?', scoreText: 'Score: 1 of 1' },
      { stem: '6 x 7 = ____', scoreText: 'Score: 1 of 1' }
    ]
  });

  const all = api.loadAll();
  assert.equal(all.length, 1);
  assert.equal(all[0].scoreText, '2/2');
  assert.equal(all[0].questions.length, 2);
  assert.equal(all[0].questions[0].images.length, 1);
  assert.equal(all[0].questions[0].scoreText, 'Score: 1 of 1');
});

test('exports embedded-image Markdown, single ZIP and batch ZIP with valid ZIP structure', () => {
  const { api } = createSnapshots();
  const id1 = api.upsertQuestion({
    quizPath: '/node/301/take',
    title: 'Quiz Alpha',
    progress: 'Page 1 of 1',
    question: { fingerprint: 'a1', progress: 'Page 1 of 1', type: 'single', stem: 'Identify device.', options: [{ text: 'Router' }, { text: 'Hub' }] },
    images: [samplePng],
    userAnswer: { indices: [0], texts: ['Router'], text: '' },
    ai: { model: 'DeepSeek / deepseek-flash', indices: [0], texts: ['Router'], confidence: 0.95, reason: 'Router connects networks.' }
  });
  const id2 = api.upsertQuestion({
    quizPath: '/node/302/take',
    title: 'Quiz Beta',
    progress: 'Page 1 of 1',
    question: { fingerprint: 'b1', progress: 'Page 1 of 1', type: 'short', stem: '2 + 2 = ?', options: [] },
    userAnswer: { indices: [], texts: [], text: '4' }
  });
  const snaps = api.loadAll();
  const alpha = snaps.find(s => s.id === id1);

  const { markdown: embeddedMd } = api.buildMarkdown(alpha, { embedImages: true });
  assert.match(embeddedMd, /!\[第1题附图1\]\(data:image\/png;base64,/);
  assert.match(embeddedMd, /\*\*我的作答\*\*：Router/);
  assert.match(embeddedMd, /\*\*AI 参考\*\*：Router（置信度：95%/);

  const singleZip = api.exportZipBytes(alpha);
  // ZIP local file header magic PK\x03\x04
  assert.equal(singleZip[0], 0x50);
  assert.equal(singleZip[1], 0x4b);
  assert.equal(singleZip[2], 0x03);
  assert.equal(singleZip[3], 0x04);
  const singleText = Buffer.from(singleZip).toString('latin1');
  assert.ok(singleText.includes('quiz.md'));
  assert.ok(singleText.includes('images/q1-1.png'));

  const batchMd = api.exportBatchMarkdown(snaps);
  assert.ok(batchMd.includes('# Quiz Alpha'));
  assert.ok(batchMd.includes('# Quiz Beta'));

  const batchZip = api.exportBatchZipBytes(snaps);
  const batchText = Buffer.from(batchZip).toString('latin1');
  assert.ok(batchText.includes('Quiz_Alpha/quiz.md'));
  assert.ok(batchText.includes('Quiz_Alpha/images/q1-1.png'));
  assert.ok(batchText.includes('Quiz_Beta/quiz.md'));
  assert.ok(id2);
});
