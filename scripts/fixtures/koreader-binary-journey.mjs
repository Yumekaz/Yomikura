import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256, waitForFixture } from './hosted-suwayomi.mjs';
import { fixtureChapter } from './library-recovery-journey.mjs';
import { selectReaderSetting } from './reader-benchmark.mjs';
import { verifyKoReader } from './reader-sync-journey.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { prepareExtensionBook } from './runtime-extension-library.mjs';

function koReaderFingerprint(bytes) {
  // KOReader v2025.10 uses partialMD5: sample 1 KiB at byte zero, 1 KiB,
  // and successive powers of four times 1 KiB up to the final offset.
  const digest = createHash('md5');
  digest.update(bytes.subarray(0, 1024));
  for (let offset = 1024; offset < bytes.length && offset <= 1024 * 4 ** 10; offset *= 4) {
    digest.update(bytes.subarray(offset, offset + 1024));
  }
  return digest.digest('hex');
}

export async function verifyBinaryKoReader(fixture) {
  const { page, appOrigin, backend } = fixture;
  await fixtureGraphql(backend, 'mutation{setSettings(input:{settings:{downloadAsCbz:true,koreaderSyncChecksumMethod:BINARY}}){settings{downloadAsCbz}}}');
  const extension = await prepareExtensionBook(fixture);
  try {
    const chapter = extension.chapters.find(({ chapterNumber }) => chapterNumber === 1);
    assert.ok(chapter);
    await fixtureGraphql(backend, 'mutation($ids:[Int!]!){enqueueChapterDownloads(input:{ids:$ids}){downloadStatus{state}}}', { ids: [chapter.id] });
    await waitForFixture('the saved chapter archive', async () => (await fixtureChapter(backend, chapter.id)).isDownloaded);
    extension.stopSource();
    const requestsBeforeReading = extension.requests();
    const cbz = await fetch(backend + '/api/v1/chapter/' + chapter.id + '/download?markAsRead=false', { signal: AbortSignal.timeout(30000) });
    assert.ok(cbz.ok, 'Suwayomi must export the actual downloaded chapter');
    const bytes = Buffer.from(await cbz.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04], 'The saved file must be a CBZ archive');
    assert.ok(bytes.length > 16 * 1024, 'The archive must cover multiple fingerprint offsets');
    const fingerprint = koReaderFingerprint(bytes);
    await page.goto(appOrigin + '/settings/reader');
    await selectReaderSetting(page, 'Reading mode', 'Left to right');
    const result = await verifyKoReader(fixture, { ...extension.book, chapters: [chapter] }, fingerprint);
    assert.equal(extension.requests(), requestsBeforeReading, 'The archived chapter must stay readable with its source stopped');
    return { ...result, archiveSha256: sha256(bytes), binaryFingerprint: fingerprint, sourceStopped: true };
  } finally {
    await fixtureGraphql(backend, 'mutation($id:Int!){updateManga(input:{id:$id,patch:{inLibrary:false}}){manga{id}}}',
      { id: extension.book.id }).catch(() => {});
    await extension.close();
  }
}
