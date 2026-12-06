import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect } from '@playwright/test';
import { fixtureGraphql } from './runtime-compatibility.mjs';
import { stopFixtureServer } from './hosted-suwayomi.mjs';

const run = promisify(execFile);
const packages = [
  { tag: 'alpha', pkg: 'app.yomikura.fixture.alpha', name: 'Fixture Alpha', sourceId: 18001 },
  { tag: 'beta', pkg: 'app.yomikura.fixture.beta', name: 'Fixture Beta', sourceId: 18002 },
];

export async function compileExtensionUpdateFixtures({ evidenceDir, source, jar, javaHome, mediaOrigin }) {
  assert.ok(javaHome && path.isAbsolute(javaHome));
  const tool = (name) => path.join(javaHome, 'bin', process.platform === 'win32' ? name + '.exe' : name);
  const output = await mkdtemp(path.join(evidenceDir, 'extension-packages-'));
  const directory = path.join(source, 'scripts/fixtures/suwayomi-extension');
  let classSource = await readFile(path.join(directory, 'MigrationSource.java'), 'utf8');
  if (mediaOrigin) {
    assert.match(mediaOrigin, /^http:\/\/127\.0\.0\.1:\d+$/);
    classSource = classSource.replace('System.getProperty("yomikura.fixture.origin", "")',
      `System.getProperty("yomikura.fixture.origin", "${mediaOrigin}")`);
  }
  const manifest = await readFile(path.join(directory, 'AndroidManifest.xml'), 'utf8');
  for (const { tag, pkg, name } of packages) {
    const folder = path.join(output, tag), classes = path.join(folder, 'classes');
    await mkdir(classes, { recursive: true });
    const javaFile = path.join(folder, 'MigrationSource.java');
    await writeFile(javaFile, classSource.replace('package app.yomikura.fixture;', 'package ' + pkg + ';').replace('Yomikura migration source', name));
    await run(tool('javac'), ['--release', '21', '-cp', jar, '-d', classes, javaFile], { windowsHide: true, timeout: 60000 });
    for (const code of [1, 2]) {
      const descriptor = manifest.replace('package="app.yomikura.fixture"', 'package="' + pkg + '"')
        .replace('android:versionCode="1"', 'android:versionCode="' + code + '"').replace('1.6.1', '1.6.' + code)
        .replace('Yomikura migration source', name);
      await writeFile(path.join(folder, 'AndroidManifest.xml'), descriptor);
      await run(tool('jar'), ['--create', '--file', path.join(output, `${tag}-${code}.jar`),
        '-C', classes, '.', '-C', folder, 'AndroidManifest.xml'], { windowsHide: true, timeout: 60000 });
    }
  }
  return output;
}

async function startStore(artifacts) {
  const bytes = new Map();
  for (const { tag } of packages) for (const code of [1, 2]) bytes.set(`/${tag}-${code}.jar`, await readFile(path.join(artifacts, `${tag}-${code}.jar`)));
  const state = { version: 1, betaAvailable: true };
  let origin;
  const server = createServer((incoming, response) => {
    if (incoming.url === '/repo.json') {
      response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({
        name: 'Local update fixture', badgeLabel: 'Fixture',
        signingKey: createHash('sha256').update('Yomikura disposable fixture publisher').digest('hex'),
        contact: { website: origin, discord: null }, extensionListUrl: null,
        extensionList: { extensions: packages.map(({ tag, pkg, name, sourceId }) => {
          const jarUrl = `${origin}/${tag}-${state.version}.jar`;
          return { name, packageName: pkg, extensionLib: '1.6', versionName: '1.6.' + state.version, versionCode: state.version,
            contentWarning: 'SAFE', resources: { apkUrl: jarUrl, jarUrl, iconUrl: origin + '/icon.png' },
            sources: [{ id: sourceId, name, language: 'en', homeUrl: origin }] };
        }) },
      }));
      return;
    }
    if (incoming.url === '/beta-2.jar' && !state.betaAvailable) { response.writeHead(503).end(); return; }
    const jar = bytes.get(incoming.url);
    if (!jar) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'content-type': 'application/java-archive', 'content-length': jar.length }).end(jar);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  return { server, state, url: origin + '/repo.json' };
}

export async function startFixtureExtensionStore({ fixtureArtifacts, ...build }) {
  return startStore(fixtureArtifacts ?? await compileExtensionUpdateFixtures(build));
}

export async function verifyExtensionUpdates({ page, appOrigin, backend, ...build }) {
  const { server, state, url } = await startFixtureExtensionStore(build);
  const api = backend + '/api/graphql';
  const query = (document, variables) => fixtureGraphql(backend, document, variables);
  const stores = async () => (await query('{extensionStores{nodes{indexUrl}}}')).extensionStores.nodes.map((store) => store.indexUrl);
  const installed = async (pkg) => (await query('query($pkg:String!){extension(pkgName:$pkg){isInstalled hasUpdate versionName versionCodeLong}}', { pkg })).extension;
  const [alpha, beta] = packages;
  let lostResponse = false;
  const loseOneResponse = async (route) => {
    const payload = route.request().postDataJSON();
    if (!lostResponse && payload?.operationName === 'ToggleExtensionInstall' && payload.variables?.input?.id === alpha.pkg && payload.variables.input.patch.update) {
      const response = await route.fetch({ timeout: 30000 });
      const { data } = await response.json();
      assert.equal(data?.updateExtension?.extension?.isInstalled, true);
      lostResponse = true;
      await route.abort('connectionrefused');
    } else await route.fallback();
  };
  try {
    await page.goto(appOrigin + '/extensions/repos');
    const field = page.getByLabel('Extension Store descriptor URL', { exact: true });
    await field.fill(url);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Trust and add', exact: true }).click();
    await expect(page.getByText('Local update fixture', { exact: true })).toBeVisible({ timeout: 30000 });
    assert.ok((await stores()).includes(url));
    await page.goto(appOrigin + '/extensions');
    for (const extension of packages) {
      await page.getByRole('button', { name: 'Install ' + extension.name, exact: true }).click();
      await expect.poll(async () => (await installed(extension.pkg)).isInstalled).toBe(true);
      await expect(page.getByRole('status').filter({ hasText: 'Extension installed' })).toBeVisible({ timeout: 30000 });
    }

    state.version = 2;
    state.betaAvailable = false;
    const refresh = page.getByRole('button', { name: 'Refresh catalog', exact: true });
    await refresh.click();
    await expect(page.getByRole('button', { name: 'Update all (2)', exact: true })).toBeVisible({ timeout: 30000 });
    await page.route(api, loseOneResponse);
    await page.getByRole('button', { name: 'Update all (2)', exact: true }).click();
    const outcomes = page.getByRole('alert').filter({ hasText: 'Extension updates need attention' });
    await expect(outcomes.getByText('Fixture Alpha · Updated to 1.6.2', { exact: true })).toBeVisible({ timeout: 55000 });
    await expect(outcomes).toContainText('Fixture Beta · Update could not be verified. Installed version 1.6.1 is still available.');
    await expect(outcomes).toContainText('1 updated · 0 unchanged · 0 recovered · 1 unverified');
    assert.equal(lostResponse, true);
    assert.deepEqual(await Promise.all([alpha, beta].map(({ pkg }) => installed(pkg).then((item) => item.versionName))), ['1.6.2', '1.6.1']);
    await page.unroute(api, loseOneResponse);

    state.betaAvailable = true;
    await page.getByRole('button', { name: 'Update Fixture Beta', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Extension updated' })).toContainText('Fixture Beta · Updated to 1.6.2', { timeout: 30000 });
    assert.equal((await installed(beta.pkg)).versionName, '1.6.2');
    await page.getByRole('button', { name: 'Uninstall Fixture Beta', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Uninstall', exact: true }).click();
    await expect.poll(async () => (await installed(beta.pkg)).isInstalled).toBe(false);

    const removeStore = () => query('mutation($url:String!){removeExtensionStore(input:{indexUrl:$url}){extensionStore{indexUrl}}}', { url });
    await removeStore();
    await page.goto(appOrigin + '/extensions/repos');
    const review = page.getByRole('button', { name: 'Review saved stores' });
    await review.click();
    await expect(page.getByRole('alertdialog')).toContainText(url);
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.ok(!(await stores()).includes(url));
    await review.click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Trust and restore stores', exact: true }).click();
    await expect(page.getByText('Local update fixture', { exact: true })).toBeVisible({ timeout: 30000 });
    assert.ok((await stores()).includes(url));
    await removeStore();
    await query('mutation($value:String!){setGlobalMeta(input:{meta:{key:"yomikura.library.identity.v1",value:$value}}){meta{value}}}', { value: randomUUID() });
    await page.goto(appOrigin + '/settings/connection');
    await page.getByRole('button', { name: 'Test Connection', exact: true }).click();
    await expect(page.getByText('Connected Successfully', { exact: true })).toBeVisible();
    await page.goto(appOrigin + '/extensions/repos');
    const earlier = page.getByText('Earlier store addresses', { exact: true });
    await expect(earlier).toBeVisible();
    await expect(review).toHaveCount(0);
    assert.ok(!(await stores()).includes(url));
    return { installedTwo: true, reconciledDroppedReply: true, verifiedUpdateVersion: '1.6.2',
      failedUpdateKeptVersion: '1.6.1', retryVerified: true, uninstalled: true,
      restoreRequiredConsent: true, differentLibraryHeldForManualReview: true };
  } finally {
    await page.unroute(api, loseOneResponse);
    await stopFixtureServer(server);
  }
}
