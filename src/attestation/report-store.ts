import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SecurityVerdict } from '../types.js';

export interface ReportStore {
  /** Persist the full verdict report; return a publicly-retrievable reportURI. */
  save(verdict: SecurityVerdict): Promise<string>;
}

/**
 * Stores each report as `${dir}/${feedbackHash}.json` and returns a URL under
 * `${publicBaseUrl}/reports/${feedbackHash}.json`. The gateway serves that path.
 */
export class FileReportStore implements ReportStore {
  constructor(private dir: string, private publicBaseUrl: string) {}

  async save(verdict: SecurityVerdict): Promise<string> {
    if (!verdict.feedbackHash) throw new Error('cannot store report: verdict has no feedbackHash');
    await mkdir(this.dir, { recursive: true });
    const name = `${verdict.feedbackHash}.json`;
    await writeFile(join(this.dir, name), JSON.stringify(verdict, null, 2), 'utf8');
    return `${this.publicBaseUrl.replace(/\/$/, '')}/reports/${name}`;
  }

  async read(feedbackHash: string): Promise<SecurityVerdict> {
    const raw = await readFile(join(this.dir, `${feedbackHash}.json`), 'utf8');
    return JSON.parse(raw) as SecurityVerdict;
  }
}
