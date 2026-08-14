import { describe, it, expect } from 'vitest';
import { isPublicHttpsUrl } from '../../src/util/url-guard.js';

describe('isPublicHttpsUrl', () => {
  it('accepts a public https URL', () => {
    expect(isPublicHttpsUrl('https://agent.example.com/mcp')).toBe(true);
  });
  it('rejects http (non-TLS)', () => {
    expect(isPublicHttpsUrl('http://agent.example.com')).toBe(false);
  });
  it('rejects localhost and loopback', () => {
    expect(isPublicHttpsUrl('https://localhost/x')).toBe(false);
    expect(isPublicHttpsUrl('https://127.0.0.1/x')).toBe(false);
  });
  it('rejects private ranges (SSRF)', () => {
    expect(isPublicHttpsUrl('https://10.0.0.5')).toBe(false);
    expect(isPublicHttpsUrl('https://192.168.1.1')).toBe(false);
    expect(isPublicHttpsUrl('https://172.16.0.1')).toBe(false);
    expect(isPublicHttpsUrl('https://169.254.169.254/latest/meta-data')).toBe(false);
  });
  it('rejects garbage', () => {
    expect(isPublicHttpsUrl('not a url')).toBe(false);
  });
});
