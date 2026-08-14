import { describe, it, expect } from 'vitest';
import { isPublicHttpsUrl, isAllowedTargetUrl } from '../../src/util/url-guard.js';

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

describe('isAllowedTargetUrl', () => {
  it('defaults to the strict public-https policy', () => {
    expect(isAllowedTargetUrl('https://agent.example.com')).toBe(true);
    expect(isAllowedTargetUrl('http://127.0.0.1:8080')).toBe(false);
  });
  it('permits http/localhost only when allowLocal is set', () => {
    expect(isAllowedTargetUrl('http://127.0.0.1:8080', { allowLocal: true })).toBe(true);
    expect(isAllowedTargetUrl('http://localhost/x', { allowLocal: true })).toBe(true);
    expect(isAllowedTargetUrl('ftp://x', { allowLocal: true })).toBe(false);
  });
});
