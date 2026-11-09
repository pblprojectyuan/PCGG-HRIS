const {
  MAX_FILE_SIZE,
  ANNOUNCEMENT_FILE_TYPES,
  DTR_FILE_TYPES,
  safeFilename,
  sanitizeDisplayName,
  getFileType,
  matchesSignature,
  withExtension,
} = require('./document-file-rules');

describe('document file rules', () => {
  test('allows only PDF, DOC, DOCX, JPG/JPEG and PNG by extension', () => {
    for (const name of ['a.pdf', 'a.PDF', 'a.doc', 'a.docx', 'a.jpg', 'a.jpeg', 'a.png']) {
      expect(getFileType(name)).not.toBeNull();
    }
    for (const name of ['a.exe', 'a.svg', 'a.html', 'a.js', 'a', 'a.pdf.exe', '.pdf']) {
      expect(getFileType(name)).toBeNull();
    }
    expect(getFileType('scan.JPG')).toMatchObject({ extension: '.jpg', mime: 'image/jpeg' });
  });

  test('matches file signatures to the claimed extension', () => {
    expect(matchesSignature('.pdf', Buffer.from('%PDF-1.4'))).toBe(true);
    expect(matchesSignature('.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(matchesSignature('.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(matchesSignature('.docx', Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    expect(matchesSignature('.doc', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))).toBe(true);

    expect(matchesSignature('.pdf', Buffer.from('MZ executable'))).toBe(false);
    expect(matchesSignature('.png', Buffer.from('%PDF-1.4'))).toBe(false);
    expect(matchesSignature('.pdf', Buffer.from('%PD'))).toBe(false);
    expect(matchesSignature('.exe', Buffer.from('MZ'))).toBe(false);
    expect(matchesSignature('.pdf', null)).toBe(false);
  });

  test('safeFilename strips directories, odd characters and leading dots', () => {
    expect(safeFilename('../../etc/passwd')).toBe('passwd');
    expect(safeFilename('C:\\Windows\\win.ini')).toBe('win.ini');
    expect(safeFilename('..\\folder/report\r\n\u0000.pdf')).toBe('report___.pdf');
    expect(safeFilename('.htaccess')).toBe('_htaccess');
    expect(safeFilename('Med Cert — 2026.pdf')).toBe('Med Cert _ 2026.pdf');
    expect(safeFilename('')).toBe('file');
    expect(safeFilename(undefined)).toBe('file');
    expect(safeFilename('x'.repeat(300)).length).toBe(150);
  });

  test('sanitizeDisplayName removes control characters and collapses whitespace', () => {
    expect(sanitizeDisplayName('  Med \t Cert\u0000\u0007 ')).toBe('Med Cert');
    expect(sanitizeDisplayName('Med Cert — Sick Leave (2026)')).toBe('Med Cert — Sick Leave (2026)');
    expect(sanitizeDisplayName(null)).toBe('');
    expect(sanitizeDisplayName('x'.repeat(400)).length).toBe(255);
    expect(sanitizeDisplayName('x'.repeat(400), 50).length).toBe(50);
  });

  test('withExtension keeps the original extension exactly once', () => {
    expect(withExtension('Report', '.pdf')).toBe('Report.pdf');
    expect(withExtension('Report.pdf', '.pdf')).toBe('Report.pdf');
    expect(withExtension('Report.PDF', '.pdf')).toBe('Report.PDF');
  });

  test('the size limit is 10 MB', () => {
    expect(MAX_FILE_SIZE).toBe(10 * 1024 * 1024);
  });

  test('attachment allowlists preserve their distinct file sets', () => {
    expect(Object.keys(ANNOUNCEMENT_FILE_TYPES).sort())
      .toEqual(['.doc', '.docx', '.jpeg', '.jpg', '.pdf', '.png', '.xls', '.xlsx']);
    expect(Object.keys(DTR_FILE_TYPES).sort()).toEqual(['.jpeg', '.jpg', '.pdf', '.png']);
    expect(getFileType('a.xls')).toBeNull();
    expect(getFileType('a.xlsx')).toBeNull();
    expect(getFileType('a.docx', DTR_FILE_TYPES)).toBeNull();
    expect(getFileType('a.XLSX', ANNOUNCEMENT_FILE_TYPES).mime)
      .toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(matchesSignature('.xls', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), ANNOUNCEMENT_FILE_TYPES)).toBe(true);
    expect(matchesSignature('.xlsx', Buffer.from([0x50, 0x4b, 0x03, 0x04]), ANNOUNCEMENT_FILE_TYPES)).toBe(true);
    expect(matchesSignature('.xlsx', Buffer.from('%PDF-1.7'), ANNOUNCEMENT_FILE_TYPES)).toBe(false);
  });
});
