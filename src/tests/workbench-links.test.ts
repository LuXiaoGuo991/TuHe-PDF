import { describe, expect, it } from 'vitest';
import { resolveWorkbenchToolLink } from '../js/workbench-links';

const known = new Set(['split-pdf', 'merge-pdf', 'compress-pdf']);

describe('resolveWorkbenchToolLink', () => {
  it('resolves relative, root-relative and locale-prefixed tool links', () => {
    expect(
      resolveWorkbenchToolLink(
        'split-pdf.html',
        'https://tuhe.test/merge-pdf.html',
        'https://tuhe.test',
        known
      )
    ).toBe('split-pdf');
    expect(
      resolveWorkbenchToolLink(
        '/zh/compress-pdf.html',
        'https://tuhe.test/merge-pdf.html',
        'https://tuhe.test',
        known
      )
    ).toBe('compress-pdf');
    expect(
      resolveWorkbenchToolLink(
        '/en/merge-pdf',
        'https://tuhe.test/en/split-pdf.html',
        'https://tuhe.test',
        known
      )
    ).toBe('merge-pdf');
  });

  it('rejects external origins, non-tool pages, hashes and invalid URLs safely', () => {
    expect(
      resolveWorkbenchToolLink(
        'https://evil.example/split-pdf.html',
        'https://tuhe.test/merge-pdf.html',
        'https://tuhe.test',
        known
      )
    ).toBeNull();
    expect(
      resolveWorkbenchToolLink(
        '/zh/about.html',
        'https://tuhe.test/merge-pdf.html',
        'https://tuhe.test',
        known
      )
    ).toBeNull();
    expect(
      resolveWorkbenchToolLink(
        '#faq',
        'https://tuhe.test/merge-pdf.html',
        'https://tuhe.test',
        known
      )
    ).toBeNull();
    expect(
      resolveWorkbenchToolLink(
        'javascript:alert(1)',
        'not a base',
        'https://tuhe.test',
        known
      )
    ).toBeNull();
  });
});
