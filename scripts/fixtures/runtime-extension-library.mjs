import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { compileExtensionUpdateFixtures } from './extension-update-journey.mjs';
import { sha256, stopFixtureServer, waitForFixture } from './hosted-suwayomi.mjs';
import { fixtureGraphql } from './runtime-compatibility.mjs';

const pkgName = 'app.yomikura.fixture.alpha';
const extensionSource = 'Fixture Alpha';

export async function installFixtureExtension(backend, archive) {
  const data = new FormData();
  data.set('operations', JSON.stringify({ query: 'mutation($file:Upload!){installExternalExtension(input:{extensionFile:$file}){extension{pkgName isInstalled}}}', variables: { file: null } }));
  data.set('map', JSON.stringify({ 0: ['variables.file'] }));
  data.set('0', new File([await readFile(archive)], 'alpha-1.jar', { type: 'application/java-archive' }));
  const response = await fetch(backend + '/api/graphql', { method: 'POST', body: data, signal: AbortSignal.timeout(30000) });
  const result = await response.json();
  assert.ok(response.ok && !result.errors?.length, JSON.stringify(result.errors));
  assert.deepEqual(result.data.installExternalExtension.extension, { pkgName, isInstalled: true });
  const { sources } = await fixtureGraphql(backend, '{sources{nodes{id name}}}');
  const sourceId = sources.nodes.find(({ name }) => name === extensionSource)?.id;
  assert.ok(sourceId, 'The installed fixture source must be visible to Suwayomi');
  return sourceId;
}

export async function prepareExtensionBook({ backend, rootDir, source, stockJar }) {
  const originals = await Promise.all(['paper-garden-page.webp', 'moonlit-courier-page.webp', 'paper-garden-page.webp']
    .map((name) => readFile(path.join(source, 'public/demo', name))));
  let pageRequests = 0, available = true;
  const media = createServer((request, response) => {
    const number = /^\/page\/([1-3])\.webp$/.exec(request.url)?.[1];
    if (!number) return response.writeHead(404).end();
    pageRequests++;
    if (!available) return response.writeHead(503).end();
    const bytes = originals[Number(number) - 1];
    response.writeHead(200, { 'content-type': 'image/webp', 'content-length': bytes.length }).end(bytes);
  });
  media.listen(0, '127.0.0.1');
  await once(media, 'listening');
  const close = () => stopFixtureServer(media);
  const query = (document, variables) => fixtureGraphql(backend, document, variables);
  try {
    const artifacts = await compileExtensionUpdateFixtures({ evidenceDir: rootDir, source, jar: stockJar,
      javaHome: process.env.JAVA_HOME, mediaOrigin: `http://127.0.0.1:${media.address().port}` });
    const id = await installFixtureExtension(backend, path.join(artifacts, 'alpha-1.jar'));
    const sourceId = async () => (await query('{sources{nodes{id name}}}')).sources.nodes.find(({ name }) => name === extensionSource)?.id;
    const catalog = async (source) => (await query('mutation($input:FetchSourceMangaInput!){fetchSourceManga(input:$input){mangas{id title}}}',
      { input: { source, type: 'POPULAR', page: 1 } })).fetchSourceManga.mangas;
    const book = (await catalog(id)).find(({ title }) => title === 'Migration Story');
    assert.ok(book);
    await query('mutation($id:Int!){updateManga(input:{id:$id,patch:{inLibrary:true}}){manga{id}}}', { id: book.id });
    const { fetchChapters } = await query('mutation($id:Int!){fetchChapters(input:{mangaId:$id}){chapters{id chapterNumber}}}', { id: book.id });
    return {
      book, chapters: fetchChapters.chapters, query, sourceId, catalog, id, close, originals,
      stopSource: () => { available = false; }, requests: () => pageRequests,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function prepareRuntimeExtensionLibrary(fixture) {
  const { backend } = fixture;
  const { book, chapters, query, sourceId, catalog, id, close, originals, stopSource, requests } = await prepareExtensionBook(fixture);
  try {
    const chapter = chapters.find(({ chapterNumber }) => chapterNumber === 1);
    assert.ok(chapter);
    await query('mutation($ids:[Int!]!){enqueueChapterDownloads(input:{ids:$ids}){downloadStatus{state}}}', { ids: [chapter.id] });
    const chapterState = async () => (await query('query($id:Int!){chapter(id:$id){isDownloaded lastPageRead isBookmarked sourceOrder manga{id inLibrary}}}', { id: chapter.id })).chapter;
    await waitForFixture('the extension chapter is downloaded from loopback', async () => (await chapterState()).isDownloaded, 60000);
    assert.ok(requests() >= originals.length);
    await query('mutation($id:Int!){updateChapter(input:{id:$id,patch:{isBookmarked:true,lastPageRead:1}}){chapter{id}}}', { id: chapter.id });
    const originalState = await chapterState();
    const hashes = originals.map(sha256);
    stopSource();
    const requestsBeforeSwitch = requests();

    async function verify() {
      const { extension } = await query('query($pkg:String!){extension(pkgName:$pkg){pkgName versionName isInstalled}}', { pkg: pkgName });
      assert.deepEqual(extension, { pkgName, versionName: '1.6.1', isInstalled: true });
      assert.equal(await sourceId(), id);
      assert.deepEqual((await catalog(id)).find((entry) => entry.id === book.id), book);
      assert.deepEqual(await chapterState(), originalState);
      const { fetchChapterPages } = await query('mutation($id:Int!){fetchChapterPages(input:{chapterId:$id}){pages}}', { id: chapter.id });
      assert.equal(fetchChapterPages.pages.length, hashes.length);
      for (const [index, expected] of hashes.entries()) {
        const image = await fetch(`${backend}/api/v1/manga/${book.id}/chapter/${originalState.sourceOrder}/page/${index}`, { signal: AbortSignal.timeout(15000) });
        assert.ok(image.ok, `The saved extension page returned ${image.status}`);
        assert.equal(sha256(Buffer.from(await image.arrayBuffer())), expected);
      }
      assert.equal(requests(), requestsBeforeSwitch, 'The reader must be able to use the server download with its source unavailable');
      return { extensionVersion: extension.versionName, chapterId: chapter.id, bookmark: true, page: 2, hashes };
    }
    const baseline = await verify();
    return { baseline, verify, close };
  } catch (error) {
    await close();
    throw error;
  }
}
