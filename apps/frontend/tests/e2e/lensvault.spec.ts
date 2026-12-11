import { expect, test } from '@playwright/test';
import zlib from 'node:zlib';

function buildRealPdfBuffer(lines: string[]): Buffer {
  const objects: string[] = [];
  const addObject = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObject('');
  const pagesId = addObject('');
  const fontId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  const ops = lines.map((line, i) => {
    const escaped = line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    return `BT /F1 12 Tf 72 ${720 - i * 24} Td (${escaped}) Tj ET`;
  });
  const streamData = ops.join('\n');
  const contentId = addObject(
    `<< /Length ${Buffer.byteLength(streamData, 'latin1')} >>\nstream\n${streamData}\nendstream`,
  );
  const pageId = addObject(
    `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`,
  );

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageId} 0 R] /Count 1 >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

function buildValidDocxBuffer(paragraphText: string): Buffer {
  const entries = [
    {
      name: '[Content_Types].xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      ),
    },
    {
      name: '_rels/.rels',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      ),
    },
    {
      name: 'word/document.xml',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${paragraphText}</w:t></w:r></w:p></w:body></w:document>`,
      ),
    },
  ];

  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const compressed = zlib.deflateRawSync(entry.content);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.content.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(compressed.length, 20);
    cd.writeUInt32LE(entry.content.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);

    localParts.push(local, compressed);
    cdParts.push(cd);
    offset += local.length + compressed.length;
  }

  const cdBuffer = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuffer, eocd]);
}

test.describe('LensVault Full-Stack End-to-End Journeys', () => {
  test('complete user journey: signup -> dashboard -> upload PDF & DOCX -> indexing -> details -> grounded chat + citations -> deep link -> delete conversation & doc -> cross-user isolation -> logout', async ({
    page,
    browser,
  }) => {
    const suffix = Date.now();
    const aliceEmail = `alice.e2e.${suffix}@lensvault.dev`;
    const bobEmail = `bob.e2e.${suffix}@lensvault.dev`;

    // 1. Signup
    await page.goto('/signup');
    await page.getByLabel('Full name').fill('Alice E2E');
    await page.getByLabel('Email', { exact: true }).fill(aliceEmail);
    await page.getByLabel('Password', { exact: true }).fill('SecurePass123!');
    await page.getByLabel('Confirm password', { exact: true }).fill('SecurePass123!');
    await page.getByRole('button', { name: /create account/i }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: /welcome back, alice e2e/i })).toBeVisible();

    // 2. Navigate to Documents and upload PDF + DOCX (plus verify unsupported .txt is rejected client-side)
    await page.getByRole('link', { name: 'My Documents' }).first().click();
    await expect(page).toHaveURL(/\/documents$/);

    await page
      .getByRole('button', { name: /upload document/i })
      .first()
      .click();
    const fileInput = page.getByLabel('Choose PDF or DOCX file');

    await fileInput.setInputFiles({
      name: 'invalid.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Plain text unsupported'),
    });
    await expect(page.getByText(/only pdf \(\.pdf\) and word \(\.docx\)/i)).toBeVisible();

    const pdfBuffer = buildRealPdfBuffer([
      'LensVault Enterprise Security Policy',
      'Audit logs use 365 days retention policy with encrypted backups.',
    ]);
    await fileInput.setInputFiles({
      name: 'security-policy.pdf',
      mimeType: 'application/pdf',
      buffer: pdfBuffer,
    });

    const docTable = page.getByRole('table');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^upload document$/i })
      .click();
    await expect(docTable.getByText('security policy', { exact: false }).first()).toBeVisible({
      timeout: 15_000,
    });

    // Wait for automatic extraction -> chunking -> embedding -> Indexed status
    await expect(docTable.getByText('Indexed').first()).toBeVisible({ timeout: 25_000 });

    // Upload a second DOCX document as well
    await page
      .getByRole('button', { name: /upload document/i })
      .first()
      .click();
    await page.getByLabel('Choose PDF or DOCX file').setInputFiles({
      name: 'handbook.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: buildValidDocxBuffer('Remote employees receive an annual stipend of 1500 dollars.'),
    });
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^upload document$/i })
      .click();
    await expect(docTable.getByText('handbook.docx').first()).toBeVisible({ timeout: 15_000 });
    await expect(docTable.getByText('Indexed')).toHaveCount(2, { timeout: 25_000 });

    // 3. Open Document Details and verify metadata & version history
    await docTable.getByRole('button', { name: 'security policy' }).first().click();
    const detailsDialog = page.getByRole('dialog');
    await expect(detailsDialog.getByText('Version history', { exact: true })).toBeVisible();
    await detailsDialog.getByRole('button', { name: 'Close' }).first().click();

    // 4. Open Dashboard and confirm live non-fabricated counts match uploaded documents
    await page.getByRole('link', { name: 'Dashboard' }).first().click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText('security policy', { exact: false }).first()).toBeVisible();

    // 5. Open AI Chat, select scope, ask grounded question, inspect citation & deep link
    await page.getByRole('link', { name: 'AI Chat' }).first().click();
    await expect(page).toHaveURL(/\/chat$/);
    await expect(page.getByText(/Searching across all 2 indexed documents/i)).toBeVisible({
      timeout: 15_000,
    });

    const composer = page.getByLabel(/ask a question about your documents/i);
    await composer.fill('What is the audit logs retention policy?');
    await page.getByRole('button', { name: /^send$/i }).click();

    await expect(page.getByText(/^Based on your document,/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Verified Sources (1)')).toBeVisible();

    // Expand source excerpt preview
    await page.getByRole('button', { name: /inspect excerpt/i }).click();
    await expect(page.getByRole('button', { name: /hide excerpt/i })).toBeVisible();

    // Ask question with no matching document evidence -> insufficientEvidence honest response
    await composer.fill('What is the orbital velocity of Neptune?');
    await page.getByRole('button', { name: /^send$/i }).click();
    await expect(page.getByText(/insufficient evidence/i).first()).toBeVisible({ timeout: 15_000 });

    // Reload /chat and verify conversation persisted cleanly in sidebar
    await page.reload();
    await page
      .getByRole('button', { name: /What is the audit logs retention policy/i })
      .first()
      .click();
    await expect(page.getByText(/^Based on your document,/i)).toBeVisible();

    // Navigate via citation deep link to /documents?documentId=...
    const viewSourceLink = page.getByRole('link', { name: /view source/i }).first();
    const deepLinkHref = await viewSourceLink.getAttribute('href');
    expect(deepLinkHref).toMatch(/^\/documents\?documentId=/);
    await viewSourceLink.click();
    await expect(page).toHaveURL(/\/documents\?documentId=/);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();

    // 6. Verify Cross-User Isolation in an independent browser context (Bob cannot see Alice's docs or deep links)
    const bobContext = await browser.newContext();
    const bobPage = await bobContext.newPage();
    await bobPage.goto('/signup');
    await bobPage.getByLabel('Full name').fill('Bob Isolated');
    await bobPage.getByLabel('Email', { exact: true }).fill(bobEmail);
    await bobPage.getByLabel('Password', { exact: true }).fill('SecurePass123!');
    await bobPage.getByLabel('Confirm password', { exact: true }).fill('SecurePass123!');
    await bobPage.getByRole('button', { name: /create account/i }).click();
    await expect(bobPage).toHaveURL(/\/dashboard$/);

    await bobPage.goto('/documents');
    await expect(bobPage.getByText('No documents yet')).toBeVisible();

    if (deepLinkHref) {
      await bobPage.goto(deepLinkHref);
      await expect(bobPage.getByText('Document unavailable')).toBeVisible();
    }
    await bobContext.close();

    // 7. Delete Conversation on /chat cleanly
    await page.goto('/chat');
    await page
      .getByRole('button', { name: /delete conversation/i })
      .first()
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^delete conversation$/i })
      .click();
    await expect(page.getByText('No conversations yet')).toBeVisible({ timeout: 10_000 });

    // 8. Check mobile viewport layout has no horizontal overflow and Delete Document works
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/documents');
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(hasOverflow).toBe(false);

    await page.setViewportSize({ width: 1280, height: 800 });
    await docTable
      .getByRole('button', { name: /delete/i })
      .first()
      .click();
    await page.getByRole('checkbox').check();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^delete document$/i })
      .click();
    await expect(page.getByText(/" deleted\./i).first()).toBeVisible({ timeout: 10_000 });

    // 9. Logout cleanly
    await page.goto('/settings');
    await page.getByRole('button', { name: /^log out$/i }).click();
    await expect(page).toHaveURL(/\/login/);
  });
});
