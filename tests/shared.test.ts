import { describe, expect, it } from 'vitest';
import { baseNameFromTitle, pageFileName, sanitizeFilename, sanitizeFolder } from '../src/shared/filename';
import { layoutPage } from '../src/shared/pageSize';
import { normalizeDriveUrl, parseUrlList } from '../src/shared/urls';

describe('normalizeDriveUrl', () => {
  it('normalizes file links to the preview URL', () => {
    expect(normalizeDriveUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMn/edit?usp=sharing')).toBe(
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view',
    );
    expect(normalizeDriveUrl('https://drive.google.com/file/u/1/d/1AbCdEfGhIjKlMn/view')).toBe(
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view',
    );
  });

  it('converts open?id= and uc?id= links', () => {
    expect(normalizeDriveUrl('https://drive.google.com/open?id=1AbCdEfGhIjKlMn')).toBe(
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view',
    );
    expect(normalizeDriveUrl('https://drive.google.com/uc?id=1AbCdEfGhIjKlMn&export=download')).toBe(
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view',
    );
  });

  it('preserves the resource key of shared links', () => {
    expect(normalizeDriveUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view?usp=sharing&resourcekey=0-abc')).toBe(
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view?resourcekey=0-abc',
    );
  });

  it('rejects other hosts and protocols', () => {
    expect(normalizeDriveUrl('https://example.com/file/d/1AbCdEfGhIjKlMn/view')).toBeNull();
    expect(normalizeDriveUrl('http://drive.google.com/file/d/1AbCdEfGhIjKlMn/view')).toBeNull();
    expect(normalizeDriveUrl('not a url')).toBeNull();
  });
});

describe('parseUrlList', () => {
  it('splits, dedupes and reports invalid entries', () => {
    const result = parseUrlList(`
      https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view
      https://drive.google.com/open?id=1AbCdEfGhIjKlMn
      https://example.com/x, https://drive.google.com/file/d/2ZyXwVuTsRqPoN/view
    `);
    expect(result.urls).toEqual([
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view',
      'https://drive.google.com/file/d/2ZyXwVuTsRqPoN/view',
    ]);
    expect(result.invalid).toEqual(['https://example.com/x']);
  });
});

describe('filenames', () => {
  it('strips document extensions and unsafe characters', () => {
    expect(baseNameFromTitle('Informe: Q3/2026.pdf')).toBe('Informe_ Q3_2026');
    expect(baseNameFromTitle('Presentación final.pptx')).toBe('Presentación final');
    expect(sanitizeFilename('  ...  ')).toBe('documento');
  });

  it('builds zero-padded page names', () => {
    expect(pageFileName('doc', 0, 12)).toBe('doc_001.png');
    expect(pageFileName('doc', 1233, 1234)).toBe('doc_1234.png');
  });

  it('keeps folder paths inside the downloads directory', () => {
    expect(sanitizeFolder('../Drive Exports//2026')).toBe('Drive Exports/2026');
    expect(sanitizeFolder('')).toBe('');
  });
});

describe('layoutPage', () => {
  it('uses the image size when fitting', () => {
    const layout = layoutPage(960, 1200, 'fit', 'auto');
    expect(layout.pageWidth).toBeCloseTo(254);
    expect(layout.x).toBe(0);
  });

  it('centers the image on a fixed page size', () => {
    const layout = layoutPage(1000, 1000, 'a4', 'portrait');
    expect(layout.pageWidth).toBe(210);
    expect(layout.pageHeight).toBe(297);
    expect(layout.width).toBeCloseTo(210);
    expect(layout.y).toBeCloseTo((297 - 210) / 2);
  });

  it('picks landscape automatically for wide images', () => {
    const layout = layoutPage(1600, 900, 'a4', 'auto');
    expect(layout.pageWidth).toBe(297);
    expect(layout.pageHeight).toBe(210);
  });
});
