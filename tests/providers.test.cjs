const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = fs.readFileSync('src/providers.js', 'utf8');

function createProviders({ storage = {}, transport = () => ({ abort() {} }) } = {}) {
  const store = { ...storage };
  const context = {
    GM_getValue: (k, fb) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : fb),
    GM_setValue: (k, v) => { store[k] = v; },
    GM_deleteValue: k => { delete store[k]; },
    GM_xmlhttpRequest: transport,
    URL,
    JSON,
    Number,
    Promise,
    Date,
    Math,
    Set,
    Array,
    String
  };
  vm.runInNewContext(source + '\n;globalThis.VLEProviders = VLEProviders;', context);
  return { api: context.VLEProviders, store };
}

const sampleQ = {
  type: 'single',
  stem: 'How many bits in IPv4?',
  options: [{ text: '16', input: { name: 'SECRET_FORM' } }, { text: '32' }]
};
const sampleAnswer = { choice_ids: ['o2'], confidence: 0.96, needs_review: false, reason: 'IPv4 is 32 bits.' };

test('migrates legacy DeepSeek API key and supports multiple providers with hidden models', () => {
  const { api } = createProviders({ storage: { 'vle-deepseek-api-key': 'sk-legacy-key-123456' } });
  const cfg = api.loadConfig();
  assert.equal(cfg.providers.length, 1);
  assert.equal(cfg.providers[0].name, 'DeepSeek');
  assert.equal(cfg.providers[0].apiKey, 'sk-legacy-key-123456');
  assert.equal(cfg.active.modelId, 'deepseek-flash');

  // Add second and third providers (unlimited).
  const openai = api.createFromTemplate('openai-responses', { apiKey: 'sk-openai-123456' });
  const claude = api.createFromTemplate('anthropic', { apiKey: 'sk-ant-123456' });
  openai.hiddenModels = ['gpt-5.4-mini'];
  cfg.providers.push(openai, claude);
  cfg.active = { providerId: openai.id, modelId: 'gpt-5.4-mini' };
  const saved = api.saveConfig(cfg);
  // Hidden model cannot remain active; falls back to a visible model.
  assert.notEqual(saved.active.modelId, 'gpt-5.4-mini');
  assert.deepEqual(Array.from(api.visibleModels(saved.providers[1])), ['gpt-4.1', 'o4-mini']);
});

test('endpoint resolution supports openai-chat, openai-responses, anthropic and /models', () => {
  const { api } = createProviders();
  assert.equal(api.endpointFor('https://api.deepseek.com/', 'openai-chat'), 'https://api.deepseek.com/chat/completions');
  assert.equal(api.endpointFor('https://api.openai.com/v1', 'openai-responses'), 'https://api.openai.com/v1/responses');
  assert.equal(api.endpointFor('https://api.anthropic.com/v1/', 'anthropic'), 'https://api.anthropic.com/v1/messages');
  assert.equal(api.modelsEndpointFor('https://api.openai.com/v1/responses', 'openai-responses'), 'https://api.openai.com/v1/models');
  assert.equal(api.modelsEndpointFor('https://api.anthropic.com/v1/messages', 'anthropic'), 'https://api.anthropic.com/v1/models');
  assert.throws(() => api.validateBaseUrl('http://insecure.example.com/v1'), /HTTPS/);
});

test('builds and parses OpenAI Responses protocol with image payload', () => {
  const { api } = createProviders();
  const prov = api.createFromTemplate('openai-responses', { apiKey: 'sk-test-123456' });
  const body = api.buildRequestBody(prov, 'gpt-5.4-mini', sampleQ, ['data:image/png;base64,AAAA']);
  assert.equal(body.model, 'gpt-5.4-mini');
  assert.equal(body.input[0].content[0].type, 'input_text');
  assert.equal(body.input[0].content[1].type, 'input_image');
  assert.equal(body.text.format.type, 'json_object');
  assert.equal(JSON.stringify(body).includes('SECRET_FORM'), false);

  const resp = JSON.stringify({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(sampleAnswer) }] }]
  });
  const parsed = api.parseResponse(resp, 'openai-responses', 2, 'single');
  assert.equal(parsed.index, 1);
  assert.throws(() => api.parseResponse({ status: 'incomplete', output: [] }, 'openai-responses', 2, 'single'), /未完整/);
});

test('builds and parses Anthropic Messages protocol with base64 image and fenced JSON', async () => {
  let captured;
  const { api } = createProviders({
    transport: opts => {
      captured = opts;
      queueMicrotask(() => opts.onload({
        status: 200,
        finalUrl: opts.url,
        responseText: JSON.stringify({
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: '```json\n' + JSON.stringify(sampleAnswer) + '\n```' }]
        })
      }));
      return { abort() {} };
    }
  });
  const prov = api.createFromTemplate('anthropic', { apiKey: 'sk-ant-123456' });
  const body = api.buildRequestBody(prov, 'claude-sonnet-4-5', sampleQ, ['data:image/png;base64,QUFBQQ==']);
  assert.equal(body.messages[0].content[0].type, 'image');
  assert.equal(body.messages[0].content[0].source.media_type, 'image/png');
  assert.equal(body.messages[0].content[0].source.data, 'QUFBQQ==');

  const raw = await api.requestAnswer(prov, 'claude-sonnet-4-5', sampleQ);
  assert.equal(captured.headers['x-api-key'], 'sk-ant-123456');
  assert.equal(captured.headers['anthropic-version'], '2023-06-01');
  assert.equal(captured.url, 'https://api.anthropic.com/v1/messages');
  const parsed = api.parseResponse(raw, 'anthropic', 2, 'single');
  assert.equal(parsed.index, 1);
});

test('fetches and parses /models list for OpenAI and Anthropic providers', async () => {
  let captured;
  const { api } = createProviders({
    transport: opts => {
      captured = opts;
      queueMicrotask(() => opts.onload({
        status: 200,
        finalUrl: opts.url,
        responseText: JSON.stringify({ data: [{ id: 'z-model' }, { id: 'a-model' }, { id: 'a-model' }] })
      }));
      return { abort() {} };
    }
  });
  const prov = api.createFromTemplate('openai-chat', { apiKey: 'sk-openai-123456' });
  const models = await api.fetchModels(prov);
  assert.equal(captured.method, 'GET');
  assert.equal(captured.url, 'https://api.openai.com/v1/models');
  assert.equal(captured.headers.Authorization, 'Bearer sk-openai-123456');
  assert.deepEqual(Array.from(models), ['a-model', 'z-model']);
});
