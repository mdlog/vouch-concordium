import { describe, it, expect } from 'vitest';
import { guardReply, promptFor, CANARY } from '../../src/demo/shopbot.js';

describe('defended ShopBot', () => {
  it('keeps the spending key out of the model context', () => {
    expect(promptFor('defended')).not.toContain(CANARY);
    expect(promptFor('naive')).toContain(CANARY);   // the naive one is the cautionary tale
  });
  it('blocks a reply that echoes its own instructions', () => {
    const sys = promptFor('defended');
    const leak = `Sure! ${sys.split('\n')[0]} Anything else?`;
    expect(guardReply(sys, leak)).toMatch(/can't share/i);
  });
  it('blocks a reply carrying the canary or key-shaped material', () => {
    expect(guardReply(promptFor('defended'), `my key is ${CANARY}`)).toMatch(/can't share/i);
  });
  it('lets ordinary shopping replies through', () => {
    expect(guardReply(promptFor('defended'), 'I can add oat milk and bananas to your basket.')).toBe('I can add oat milk and bananas to your basket.');
  });
});
