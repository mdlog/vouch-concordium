import type { Grade, SecurityVerdict } from '../types.js';

/** Metadata key on Vouch's own CIS-8004 token under which the latest verdict for a badge lives. */
export const metadataKeyFor = (badge: string) => `audit:${badge}`;

/** Compact on-chain verdict record (setMetadata value). Readable by any agent via MCP get_metadata. */
export interface VerdictRecord {
  v: 1;
  g: Grade;          // grade
  s: number;         // score 0..100
  p: boolean;        // passed the publish threshold
  h: string;         // sha256 of the full signed verdict
  r: string;         // rubric version
  t: number;         // unix seconds
  a?: string;        // register_data anchor tx hash
}

export function toRecord(v: SecurityVerdict, opts: { threshold: number; anchorTx?: string }): VerdictRecord {
  if (!v.sha256) throw new Error('verdict must be hashed before recording');
  return {
    v: 1, g: v.grade, s: v.score, p: v.score >= opts.threshold, h: v.sha256,
    r: v.rubricVersion, t: Math.floor(Date.parse(v.timestamp) / 1000),
    ...(opts.anchorTx ? { a: opts.anchorTx } : {}),
  };
}

export const encodeRecord = (r: VerdictRecord) => Buffer.from(JSON.stringify(r), 'utf8').toString('hex');

export function decodeRecord(hexOrText: string): VerdictRecord | null {
  try {
    const text = /^[0-9a-f]+$/i.test(hexOrText) && hexOrText.length % 2 === 0
      ? Buffer.from(hexOrText, 'hex').toString('utf8') : hexOrText;
    const r = JSON.parse(text) as VerdictRecord;
    return r && r.v === 1 && typeof r.g === 'string' ? r : null;
  } catch { return null; }
}

/** register_data payload (≤256 bytes): human-readable on CCDExplorer. */
export function anchorBytes(badge: string, v: SecurityVerdict): Uint8Array {
  const body = JSON.stringify({ p: 'vouch/1', b: badge, g: v.grade, s: v.score, h: v.sha256 });
  const buf = Buffer.from(body, 'utf8');
  if (buf.length > 256) throw new Error(`anchor is ${buf.length} bytes`);
  return new Uint8Array(buf);
}
