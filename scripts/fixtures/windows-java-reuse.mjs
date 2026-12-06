import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fixtureGraphql } from './runtime-compatibility.mjs';

const exec = promisify(execFile);

export async function verifyWindowsJavaReuse({ rootDir, initialJava, close, open, javaInUse, basePath, libraryId }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_OS, 'Windows');

  const oldHome = process.env.JAVA_HOME;
  assert.ok(oldHome && path.isAbsolute(oldHome));
  const oldBin = path.join(oldHome, 'bin');
  const oldBinary = path.join(oldBin, 'java.exe');
  assert.match((await exec(oldBinary, ['-version'], { windowsHide: true })).stderr, /version "17\./);
  const olderBytes = await readFile(oldBinary);
  const ownedRoot = await realpath(rootDir);
  const managed = path.join(ownedRoot, 'jre-21.0.13.1');
  const recovered = managed + '-recovery';
  const javaRelative = path.relative(await realpath(managed), await realpath(initialJava));
  assert.ok(javaRelative && !path.isAbsolute(javaRelative) && !javaRelative.startsWith('..'));

  const appData = await realpath(path.join(process.env.LOCALAPPDATA, 'app.yomikura'));
  assert.equal(path.dirname(ownedRoot), appData);
  // The hosted runner's library and RUNNER_TEMP can be on separate drives.
  const fixtures = await mkdtemp(path.join(appData, 'yomikura-java-reuse-'));
  const saved = path.join(fixtures, 'already installed Java');
  const savedBinary = path.join(saved, javaRelative);
  const goodBin = path.dirname(savedBinary);
  const outsideHome = path.dirname(goodBin);
  const wrongBin = path.join(fixtures, 'different architecture');
  await mkdir(wrongBin);
  const windows32 = path.join(process.env.SystemRoot, 'SysWOW64', 'where.exe');
  const wrongBytes = await readFile(windows32);
  assert.equal(wrongBytes.readUInt16LE(wrongBytes.readUInt32LE(60) + 4), 0x014c);
  await copyFile(windows32, path.join(wrongBin, 'java.exe'));

  const joined = (...paths) => [...paths, basePath].join(path.delimiter);
  const checkJava = async (expected) => assert.equal((await realpath(await javaInUse())).toLowerCase(), (await realpath(expected)).toLowerCase());
  const checkLibrary = async (backend) => {
    const { manga } = await fixtureGraphql(backend, 'query($id:Int!){manga(id:$id){id inLibrary}}', { id: libraryId });
    assert.deepEqual(manga, { id: libraryId, inLibrary: true });
  };
  const restart = async (environment, expected) => {
    await close();
    const backend = await open(environment);
    await checkJava(expected);
    await checkLibrary(backend);
  };

  await restart({ JAVA_HOME: oldHome, PATH: joined(wrongBin, oldBin) }, initialJava);
  await close();
  assert.equal(await realpath(managed), managed);
  assert.equal(await realpath(path.dirname(saved)), fixtures);
  await rename(managed, saved);
  const homeBackend = await open({ JAVA_HOME: outsideHome, PATH: joined(oldBin, wrongBin) });
  await checkJava(savedBinary);
  await checkLibrary(homeBackend);
  await restart({ JAVA_HOME: oldHome, PATH: joined(oldBin, wrongBin, goodBin) }, savedBinary);
  await assert.rejects(stat(managed), { code: 'ENOENT' });

  await close();
  const obsoleteBinary = path.join(managed, 'bin', 'java.exe');
  await mkdir(path.dirname(obsoleteBinary), { recursive: true });
  await copyFile(windows32, obsoleteBinary);
  const fallback = { JAVA_HOME: oldHome, PATH: joined(wrongBin, oldBin) };
  const backend = await open(fallback);
  await checkJava(path.join(recovered, javaRelative));
  await checkLibrary(backend);
  assert.deepEqual(await readFile(obsoleteBinary), wrongBytes);
  assert.deepEqual(await readFile(oldBinary), olderBytes);
  assert.deepEqual(await readFile(path.join(recovered, javaRelative)), await readFile(savedBinary));

  await restart(fallback, path.join(recovered, javaRelative));
  return { managedReused: true, javaHomeReused: true, pathFallback: true,
    java17Skipped: true, wrongMachineSkipped: 'Windows x86', privateRecoveryReused: true,
    originalBinariesPreserved: true, libraryPreserved: true };
}
