import assert from 'node:assert/strict';
import test from 'node:test';

const GATE = '0x00000000000000000000000000000000000000aa';

function fakeHoldings({ already = false, failFirst = false } = {}) {
  const calls = [];
  let operator = already;
  let fails = failFirst ? 1 : 0;
  return {
    calls,
    async isOperator(kind, who) { calls.push(['is', kind, who]); return operator; },
    async allowOperator(kind, who, until) {
      calls.push(['allow', kind, who, until]);
      if (fails-- > 0) throw new Error('relay down');
      operator = true;
      return { hash: '0x01' };
    },
  };
}

test('the gate is made a coin operator once, however many times it is asked', async () => {
  const { operatorKeeper, NEVER_EXPIRES } = await import('../src/zama/operators.ts');
  const h = fakeHoldings();
  const ensure = operatorKeeper(h);
  await Promise.all([ensure('chroma', GATE), ensure('chroma', GATE)]);
  await ensure('chroma', GATE);
  assert.deepEqual(h.calls.filter((c) => c[0] === 'allow'), [['allow', 'chroma', GATE, NEVER_EXPIRES]]);
  assert.equal(h.calls.filter((c) => c[0] === 'is').length, 1);
});

test('a player who already allowed the gate sends nothing', async () => {
  const { operatorKeeper } = await import('../src/zama/operators.ts');
  const h = fakeHoldings({ already: true });
  await operatorKeeper(h)('chroma', GATE);
  assert.equal(h.calls.some((c) => c[0] === 'allow'), false);
});

test('a failed allowance is tried again on the next ask', async () => {
  const { operatorKeeper } = await import('../src/zama/operators.ts');
  const h = fakeHoldings({ failFirst: true });
  const ensure = operatorKeeper(h);
  await assert.rejects(ensure('chroma', GATE), /relay down/);
  await ensure('chroma', GATE);
  assert.equal(h.calls.filter((c) => c[0] === 'allow').length, 2);
});
