const test=require('node:test'),assert=require('node:assert/strict');
const ledgers=[require('../dist/ledger.js'),require('../../../workbuddysite/ledger.js')];
const usage={tokens:1100000,inputTokens:1000000,cachedInputTokens:400000,cacheWriteInputTokens:100000,outputTokens:100000};

test('both ledgers price GPT-6.3 Astra short and long requests at official Standard rates',()=>{
  for(const L of ledgers){
    assert.equal(L.cost(usage,'gpt-6.3-astra'),9.16);
    assert.equal(L.cost({priceBuckets:{short:{},long:usage}},'gpt-6.3-astra'),16.32);
  }
});

test('both ledgers use the current GPT-5.6 Sol Standard price',()=>{
  for(const L of ledgers)assert.equal(L.cost(usage,'gpt-5.6-sol'),6.325);
});
