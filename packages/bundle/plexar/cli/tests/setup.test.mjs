// A saved plexar-web default model that the bundle no longer serves resets to the primary model.
// Usage: node --test packages/bundle/plexar/cli/tests/setup.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { repairDefaultModel, servedModels } from '../setup.mjs';

const ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const saved = model => `- id: other\n  disabled: true\n- id: agent-default-model\n  name: "@deepseek-ai/dsh-agent-default-model"\n  config:\n    provider: plexar\n    model: ${model}\n    reasoningEffort: high\n`;

test('servedModels reads the bundle table, primary first', () => {
  const served = servedModels(ROOT);
  assert.equal(served[0], 'Qwen/Qwen4-35B-A3B');
  assert.ok(served.includes('prism-ml/Ternary-Bonsai-2-27B'));
});

test('a retired saved model resets to the primary model', () => {
  const served = servedModels(ROOT);
  assert.equal(repairDefaultModel(saved('Qwen/Qwen3.6-35B-A3B'), served), saved('Qwen/Qwen4-35B-A3B'));
  assert.equal(repairDefaultModel(saved("'Qwen/Qwen3.6-35B-A3B'"), served), saved('Qwen/Qwen4-35B-A3B'));
});

test('a served model, a BYO model and a missing row stay unchanged', () => {
  const served = servedModels(ROOT);
  const bonsai = saved('prism-ml/Ternary-Bonsai-2-27B');
  assert.equal(repairDefaultModel(bonsai, served), bonsai);
  const byo = saved('my-model').replace('provider: plexar', 'provider: byo');
  assert.equal(repairDefaultModel(byo, served), byo);
  assert.equal(repairDefaultModel('- id: other\n  disabled: true\n', served), '- id: other\n  disabled: true\n');
});
