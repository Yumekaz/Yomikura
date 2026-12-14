import { chooseOption } from "./fixtures/themedSelect";
import { chromium, expect, test, type BrowserContext } from "@playwright/test";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { mockSdk } from "../../src/api/graphql/mockSdk";

const backend = "http://127.0.0.1:45679";
const archive = gzipSync("Synthetic library backup fixture");
const reviewRestore = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: "Choose what to restore" }).getByRole("button", { name: "Review restore" }).click();

async function connectFixture(context: BrowserContext, options: { offline?: boolean; failStorage?: boolean; restoreFails?: boolean; expiredStatus?: boolean; missingSource?: string; invalidBackup?: boolean } = {}) {
  const state = { flags:undefined as Record<string,boolean>|undefined, validations: 0, restores: 0, safetyVerifiedBeforeRestore: false, exports: 0, marker: "11111111-1111-4111-8111-111111111111",
    restoreState: options.expiredStatus ? null : options.restoreFails ? "FAILURE" : "SUCCESS" };
  await context.addInitScript(({ backend, failStorage }) => {
    if (!localStorage.getItem("yomikura-library-sessions-v1")) localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({ [backend]: { marker: "11111111-1111-4111-8111-111111111111" } }));
    if (!localStorage.getItem("yomikura-settings")) {
      localStorage.setItem("yomikura-settings", JSON.stringify({ state: { serverBaseUrl: backend, mockMode: false, connectionStatus: "connected", backupIntervalHours: 0 }, version: 0 }));
    }
    if (failStorage) {
      const original = indexedDB.open.bind(indexedDB);
      indexedDB.open = (name, version) => {
        if (name === "yomikura-library-backups") throw new DOMException("Fixture device storage is full", "QuotaExceededError");
        return original(name, version);
      };
    }
  }, { backend, failStorage: !!options.failStorage });
  await context.route(`${backend}/**`, async (route) => {
    if (options.offline) return route.abort("connectionrefused");
    if (route.request().url().includes("/export/")) return route.fulfill({ contentType: "application/gzip", body: archive });
    if (new URL(route.request().url()).pathname !== "/api/graphql") return route.fulfill({ status: 404, body: "No fixture resource" });
    if (route.request().headers()["content-type"]?.startsWith("multipart/form-data")) {
      if (route.request().postData()?.includes("query ValidateBackup")) {
        state.validations++;
        if (options.invalidBackup) return route.fulfill({ json: { errors: [{ message: "Invalid backup content" }] } });
        return route.fulfill({ json: { data: { validateBackup: { missingSources: options.missingSource ? [{ name: options.missingSource }] : [], missingTrackers: [] } } } });
      }
      state.restores += 1;
      state.safetyVerifiedBeforeRestore = await route.request().frame().evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open("yomikura-library-backups", 1);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          return await new Promise<boolean>((resolve, reject) => {
            const transaction = db.transaction("backups", "readonly");
            const request = transaction.objectStore("backups").getAll();
            request.onsuccess = () => resolve(request.result.some((item) => item.purpose === "safety" && item.verified && item.blob.size > 0));
            request.onerror = () => reject(request.error);
          });
        } finally { db.close(); }
      });
      return route.fulfill({ json: { data: { restoreBackup: { id: "restore-fixture", status: { state: "RESTORING_MANGA", mangaProgress: 0, totalManga: 1 } } } } });
    }
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    let data: unknown;
    if (name === "YomikuraLibraryIdentity") {
      data = { metas: { nodes: [{ key: "yomikura.library.identity.v1", value: state.marker }] } };
    } else if (name === "YomikuraCreateLibraryIdentity") {
      state.marker = variables.value;
      data = { setGlobalMeta: { meta: { key: "yomikura.library.identity.v1", value: state.marker } } };
    } else if (name === "CreateBackup") {
      state.flags=variables.input.flags;
      state.exports += 1;
      data = { createBackup: { url: `/export/temporary-${state.exports}.tachibk` } };
    } else if (name === "GetRestoreStatus") {
      data = { restoreStatus: state.restoreState === null ? null : { state: state.restoreState, mangaProgress: 1, totalManga: 1 } };
    } else {
      const method = (mockSdk as unknown as Record<string, (variables: unknown) => Promise<unknown>>)[name];
      if (!method) throw new Error(`Unhandled backup fixture operation: ${name}`);
      data = await method(variables);
    }
    await route.fulfill({ json: { data } });
  });
  return state;
}

test("backups from two libraries at the same address retain distinct origins", async ({ context, page }) => {
  const state = await connectFixture(context);
  await page.goto("/settings/backup");
  await page.getByRole("button", { name: "Create & Download Backup", exact: true }).click();
  const saved = page.getByRole("region", { name: "Saved backups" });
  await expect(saved.getByRole("listitem")).toHaveCount(1);
  await expect(saved.getByText("Matches connected library", { exact: true })).toHaveCount(1);
  state.marker = "22222222-2222-4222-8222-222222222222";
  await page.reload();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("yomikura-library-sessions-v1")!)["http://127.0.0.1:45679"].marker)).toBe(state.marker);
  await page.getByRole("button", { name: "Create & Download Backup", exact: true }).click();
  await expect(saved.getByRole("listitem")).toHaveCount(2);
  await expect(saved.getByText("From another library · kept for recovery", { exact: true })).toHaveCount(1);
  await expect(saved.getByText("Matches connected library", { exact: true })).toHaveCount(1);
  expect(state.exports).toBe(2);
});

test("a retained backup survives Chrome restart and exports with the server unavailable", async ({ baseURL }, info) => {
  test.setTimeout(60_000);
  await mkdir(join(process.cwd(), ".cache"), { recursive: true });
  const profile = await mkdtemp(join(process.cwd(), ".cache", "bk-"));
  const options = { ...info.project.use.launchOptions, headless: true, baseURL, serviceWorkers: "block" as const };
  let context = await chromium.launchPersistentContext(profile, options);
  try {
    await connectFixture(context);
    let page = await context.newPage();
    await page.goto("/settings/backup");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Create & Download Backup", exact: true }).click();
    await (await download).saveAs(info.outputPath("initial-export.tachibk"));
    await expect(page.getByText("Backup saved and verified on this device.", { exact: false })).toBeVisible();
    await expect(page.getByRole("region", { name: "Saved backups" }).getByRole("listitem")).toHaveCount(1);
    await context.close();

    context = await chromium.launchPersistentContext(profile, options);
    await connectFixture(context, { offline: true });
    page = await context.newPage();
    await page.goto("/settings/backup");
    const saved = page.getByRole("region", { name: "Saved backups" });
    await expect(saved.getByRole("listitem")).toHaveCount(1);
    const retainedExport = page.waitForEvent("download");
    await saved.getByRole("button", { name: "Export", exact: true }).click();
    const path = info.outputPath("export-after-restart.tachibk");
    await (await retainedExport).saveAs(path);
    expect(await readFile(path)).toEqual(archive);
    await page.screenshot({ path: info.outputPath("saved-backup-after-restart.png") });

    await page.evaluate(() => {
      const settings = JSON.parse(localStorage.getItem("yomikura-settings")!);
      settings.state.serverBaseUrl = "http://127.0.0.1:45678";
      settings.state.profiles = [{ id: "other", name: "Other server", url: settings.state.serverBaseUrl }];
      settings.state.activeProfileId = "other";
      localStorage.setItem("yomikura-settings", JSON.stringify(settings));
    });
    await context.route("http://127.0.0.1:45678/**", (route) => route.abort());
    await page.reload();
    await expect(saved.getByText("No saved backups for this server.")).toBeVisible();
  } finally { await context.close(); }
});

test("a failed safety-copy write blocks restore and cannot report automatic backup success", async ({ context, page }) => {
  const state = await connectFixture(context, { failStorage: true });
  await page.goto("/settings/backup");
  await page.locator('input[type="file"][accept=".tachibk"]').setInputFiles({ name: "fixture.tachibk", mimeType: "application/gzip", buffer: archive });
  await reviewRestore(page);
  await page.getByRole("button", { name: "Back up and restore", exact: true }).click();
  await expect(page.getByText(/Restore stopped because its safety backup could not be saved and verified/)).toBeVisible();
  expect(state.restores).toBe(0);
  await chooseOption(page.getByLabel("Device backup schedule"), "12");
  await expect(page.getByText(/Device backup failed\./)).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("yomikura-settings")!).state.lastScheduledBackupAt)).toBe(0);
});

test("automatic backup uses a retained artifact and does not repeat after reload", async ({ context, page }) => {
  const state = await connectFixture(context);
  await page.goto("/settings/backup");
  await page.evaluate(() => {
    const settings = JSON.parse(localStorage.getItem("yomikura-settings")!);
    // A legacy success timestamp without a retained file must not postpone a real backup.
    settings.state = { ...settings.state, lastScheduledBackupAt: Date.now(), scheduledBackupStatus: "success", backupIntervalHours: 12 };
    localStorage.setItem("yomikura-settings", JSON.stringify(settings));
  });
  await page.reload();
  await expect(page.getByText(/Last device backup:/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Saved backups" }).getByText(/Automatic ·/)).toBeVisible();
  expect(state.exports).toBe(1);
  await page.reload();
  await expect(page.getByText(/Last device backup:/)).toBeVisible();
  expect(state.exports).toBe(1);
});

for (const restoreFails of [false, true]) {
  test(`restore ${restoreFails ? "failure" : "success"} retains a verified safety copy before upload`, async ({ context, page }) => {
    const state = await connectFixture(context, { restoreFails });
    await page.goto("/settings/backup");
    await page.locator('input[type="file"][accept=".tachibk"]').setInputFiles({ name: "fixture.tachibk", mimeType: "application/gzip", buffer: archive });
    await reviewRestore(page);
    await page.getByRole("button", { name: "Back up and restore", exact: true }).click();
    await expect(page.getByText(restoreFails ? /Restore could not be confirmed\. The safety backup/ : /^Backup restored[ .]/).first()).toBeVisible();
    expect(state.restores).toBe(1);
    expect(state.safetyVerifiedBeforeRestore).toBe(true);
    await expect(page.getByRole("region", { name: "Saved backups" }).getByText(/Safety copy/)).toBeVisible();
  });
}

test("rejects a server-invalid backup before making a safety copy or uploading a restore", async ({ context, page }) => {
  const state = await connectFixture(context, { invalidBackup: true });
  await page.goto("/settings/backup");
  await page.locator('input[type="file"][accept=".tachibk"]').setInputFiles({ name: "fixture.tachibk", mimeType: "application/gzip", buffer: archive });
  await reviewRestore(page);
  await expect(page.getByRole("alert").filter({ hasText: "Suwayomi could not validate this backup" })).toBeVisible();
  expect(state.validations).toBe(1);
  expect(state.exports).toBe(0);
  expect(state.restores).toBe(0);
});

test("makes missing sources visible before restoring", async ({ context, page }) => {
  const state = await connectFixture(context, { missingSource: "Fixture source" });
  await page.goto("/settings/backup");
  await page.locator('input[type="file"][accept=".tachibk"]').setInputFiles({ name: "fixture.tachibk", mimeType: "application/gzip", buffer: archive });
  await reviewRestore(page);
  const review = page.getByRole("alertdialog", { name: "Restore with missing sources or trackers?" });
  await expect(review.getByText(/Fixture source/)).toBeVisible();
  expect(state.exports).toBe(0);
  expect(state.restores).toBe(0);
  await review.getByRole("button", { name: "Back up and restore anyway", exact: true }).click();
  await expect(page.getByRole("region", { name: "Saved backups" }).getByText(/Safety copy/)).toBeVisible();
  await expect.poll(() => state.restores).toBe(1);
});

test("keeps writes paused after restore status expires and rechecks before explicit recovery", async ({ context, page }) => {
  const state = await connectFixture(context, { expiredStatus: true });
  const oldMarker = state.marker;
  await page.goto("/settings/backup");
  await page.locator('input[type="file"][accept=".tachibk"]').setInputFiles({ name: "fixture.tachibk", mimeType: "application/gzip", buffer: archive });
  await reviewRestore(page);
  await page.getByRole("button", { name: "Back up and restore", exact: true }).click();
  const recovery = page.getByRole("region", { name: "Restore recovery" });
  await expect(recovery.getByText(/Suwayomi no longer has a result/)).toBeVisible();
  await page.reload();
  await expect(recovery.getByText(/Device updates remain paused/)).toBeVisible();
  expect(state.marker).toBe(oldMarker);

  await recovery.getByRole("button", { name: "Keep current library and resume" }).click();
  state.restoreState = "RESTORING_MANGA";
  await page.getByRole("button", { name: "Keep current library", exact: true }).click();
  await expect(recovery.getByText(/Suwayomi is restoring your library/)).toBeVisible();
  expect(state.marker).toBe(oldMarker);

  state.restoreState = null;
  await recovery.getByRole("button", { name: "Check restore status" }).click();
  await recovery.getByRole("button", { name: "Keep current library and resume" }).click();
  await page.getByRole("button", { name: "Keep current library", exact: true }).click();
  await expect(recovery).toHaveCount(0);
  expect(state.marker).not.toBe(oldMarker);
  await expect(page.getByRole("region", { name: "Saved backups" }).getByText(/Safety copy/)).toBeVisible();
});

test("custom export sends all seven choices and keeps its description after reload",async({context,page})=>{
  const state=await connectFixture(context);
  await page.goto("/settings/backup");
  await page.getByLabel("Choose backup sections").check();
  await page.getByRole("checkbox",{name:"Books",exact:true}).uncheck();
  await expect(page.getByRole("checkbox",{name:"Tracker links",exact:true})).toBeDisabled();
  await page.getByRole("button",{name:"Create & Download Backup"}).click();
  await expect(page.getByText("Requested sections · Collections")).toBeVisible();
  expect(state.flags).toEqual({includeManga:false,includeCategories:true,includeChapters:false,
    includeHistory:false,includeTracking:false,includeClientData:false,includeServerSettings:false});
  await page.reload();
  await expect(page.getByText("Requested sections · Collections")).toBeVisible();
  expect(state.exports).toBe(1);
});

for (const mode of ["success","ignored","changed","cancel","older"] as const) {
  test("server schedule review and readback · "+mode,async({context,page})=>{
    await connectFixture(context);
    const settings={backupInterval:0,backupTime:"00:00",backupTTL:14,autoBackupIncludeManga:true,
      autoBackupIncludeCategories:true,autoBackupIncludeChapters:true,autoBackupIncludeHistory:true,
      autoBackupIncludeTracking:true,autoBackupIncludeClientData:false,autoBackupIncludeServerSettings:false};
    const writes:object[]=[];
    await page.route(backend+"/api/graphql",async route=>{
      const {operationName,variables}=route.request().postDataJSON();
      if(operationName==="BackupSchedule")return route.fulfill({json:{data:{aboutServer:{name:"Suwayomi-Server",
        version:mode==="older"?"v2.2.0":"v2.4.2373"},settings}}});
      if(operationName!=="SaveBackupSchedule")return route.fallback();
      writes.push(variables.input.settings);
      if(mode!=="ignored")Object.assign(settings,variables.input.settings);
      await route.fulfill({json:{data:{setSettings:{settings}}}});
    });
    await page.goto("/settings/backup");
    await page.locator("#server-backup-schedule").click();
    if(mode==="older"){
      await expect(page.getByText(/Schedule unavailable/)).toBeVisible();
      expect(writes).toHaveLength(0);return;
    }
    await chooseOption(page.getByRole("combobox",{name:"Server backup schedule"}),"1");
    await page.getByLabel("Server time").fill("06:45");
    await page.getByLabel("Keep for days").fill("0");
    await page.getByRole("button",{name:"Review server schedule"}).click();
    const review=page.getByRole("alertdialog");
    await expect(review).toContainText("06:45");
    expect(writes).toHaveLength(0);
    if(mode==="changed")settings.backupTTL=72;
    await review.getByRole("button",{name:mode==="cancel"?"Cancel":"Save server schedule",exact:true}).click();
    if(mode==="cancel" || mode==="changed"){
      if(mode==="changed")await expect(page.getByText(/Server schedule changed/)).toBeVisible();
      expect(writes).toHaveLength(0);return;
    }
    await expect(page.getByText(mode==="ignored"?/Schedule change unconfirmed/:/Server settings verified/)).toBeVisible();
    expect(writes).toEqual([{backupInterval:1,backupTime:"06:45",backupTTL:0}]);
    await expect(page.locator("#backup-schedule")).toHaveAttribute("data-value","0");
  });
}

test("a lost restore reply keeps a durable pause across reload and never repeats the upload",async({context,page})=>{
  const state=await connectFixture(context);
  let attempted=0;
  await page.route(backend+"/api/graphql",async route=>{
    const req=route.request();
    if(!req.headers()["content-type"]?.includes("multipart") || !req.postData()?.includes("mutation RestoreBackup"))return route.fallback();
    attempted++;
    await route.abort("failed");
  });
  await page.goto("/settings/backup");
  await page.locator('input[accept=".tachibk"]').setInputFiles({name:"fixture.tachibk",mimeType:"application/gzip",buffer:archive});
  await reviewRestore(page);
  await page.getByRole("button",{name:"Back up and restore",exact:true}).click();
  const panel=page.getByRole("region",{name:"Restore recovery"});
  await expect(panel).toContainText("upload was not confirmed");
  await page.reload();
  await expect(panel).toContainText("upload was not confirmed");
  await expect(page.getByText(/Safety copy ·/)).toBeVisible();
  expect(attempted).toBe(1);
  expect(state.exports).toBe(1);
});

test("a different marker after a reported success requires an explicit review",async({context,page})=>{
  const state=await connectFixture(context);
  const changed="33333333-3333-4333-8333-333333333333";
  await page.route(backend+"/api/graphql",async route=>{
    const req=route.request();
    if(req.headers()["content-type"]?.includes("json") && req.postDataJSON().operationName==="GetRestoreStatus")state.marker=changed;
    await route.fallback();
  });
  await page.goto("/settings/backup");
  await page.locator('input[accept=".tachibk"]').setInputFiles({name:"review.tachibk",mimeType:"application/gzip",buffer:archive});
  await reviewRestore(page);
  await page.getByRole("button",{name:"Back up and restore",exact:true}).click();
  const panel=page.getByRole("region",{name:"Restore recovery"});
  await expect(panel).toContainText("identity changed");
  expect(state.marker).toBe(changed);
  await panel.getByRole("button",{name:"Keep current library and resume"}).click();
  await page.getByRole("alertdialog").getByRole("button",{name:"Cancel",exact:true}).click();
  expect(state.marker).toBe(changed);
  expect(state.restores).toBe(1);
});

test("one active restore in another tab prevents a second upload",async({context,page})=>{
  const state=await connectFixture(context);
  await page.goto("/settings/backup");
  const other=await context.newPage();
  await other.goto("/settings/backup");
  await other.evaluate(async ()=>{
    await new Promise<void>(resolve=>{
      void navigator.locks.request("yomikura-library-restores-v1",async()=>{
        resolve();
        await new Promise(()=>{});
      });
    });
  });
  await page.locator('input[accept=".tachibk"]').setInputFiles({name:"fixture.tachibk",mimeType:"application/gzip",buffer:archive});
  await reviewRestore(page);
  await page.getByRole("button",{name:"Back up and restore",exact:true}).click();
  await expect(page.getByText(/Restore could not be confirmed/)).toBeVisible();
  expect(state.restores).toBe(0);
  expect(state.exports).toBe(1);
  await other.close();
});

test("a truncated gzip backup never reaches server validation",async({context,page})=>{
  const state=await connectFixture(context);
  await page.goto("/settings/backup");
  await page.locator('input[accept=".tachibk"]').setInputFiles({name:"broken.tachibk",mimeType:"application/gzip",buffer:archive.subarray(0,-5)});
  await expect(page.getByRole("alert").filter({hasText:"damaged"})).toBeVisible();
  expect(state.validations).toBe(0);
  expect(state.restores).toBe(0);
  expect(state.exports).toBe(0);
});

test("a review opened by a deleted profile can recover explicitly without replay",async({context,page})=>{
  const state=await connectFixture(context);
  await page.addInitScript(({backend,marker})=>{
    localStorage.setItem("yomikura-library-restores-v1",JSON.stringify({[backend]:{
      profile:"removed",token:"44444444-4444-4444-8444-444444444444",originalMarker:marker,
    }}));
  },{backend,marker:state.marker});
  await page.goto("/settings/backup");
  const recovery=page.getByRole("region",{name:"Restore recovery"});
  const keep=recovery.getByRole("button",{name:"Keep current library and resume"});
  await keep.click();
  await expect(page.getByRole("alertdialog")).toContainText("original profile is no longer available");
  await page.getByRole("alertdialog").getByRole("button",{name:"Keep current library",exact:true}).click();
  await expect(recovery).toHaveCount(0);
  expect(state.restores).toBe(0);
  expect(state.exports).toBe(0);
});

test("a new marker during a markerless review stays untouched and keeps the pause",async({context,page})=>{
  const state=await connectFixture(context);
  const replacement="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  await page.addInitScript(backend=>{
    localStorage.setItem("yomikura-library-restores-v1",JSON.stringify({[backend]:{
      token:"44444444-4444-4444-8444-444444444444",
    }}));
  },backend);
  let reads=0, writes=0;
  await page.route(backend+"/api/graphql",async route=>{
    const op=route.request().postDataJSON().operationName;
    if(op==="YomikuraCreateLibraryIdentity")writes++;
    if(op!=="YomikuraLibraryIdentity")return route.fallback();
    reads++;
    const nodes=reads<3 ? [] : [{key:"yomikura.library.identity.v1",value:replacement}];
    await route.fulfill({json:{data:{metas:{nodes}}}});
  });
  await page.goto("/settings/backup");
  const panel=page.getByRole("region",{name:"Restore recovery"});
  await panel.getByRole("button",{name:"Keep current library and resume"}).click();
  await expect(page.getByRole("alertdialog")).toContainText("no marker");
  await page.getByRole("alertdialog").getByRole("button",{name:"Keep current library",exact:true}).click();
  await expect.poll(()=>reads).toBeGreaterThanOrEqual(3);
  await expect(panel).toContainText("identity changed");
  expect(writes).toBe(0);
  expect(state.restores).toBe(0);
  expect(await page.evaluate(backend=>JSON.parse(localStorage.getItem("yomikura-library-restores-v1")!)[backend].completedMarker,backend)).toBeUndefined();
});

test("changing profiles during server validation invalidates the review even at the same address",async({context,page})=>{
  const state=await connectFixture(context);
  await page.addInitScript(backend=>{
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{serverBaseUrl:backend,
      activeProfileId:"one",profiles:[{id:"one",name:"First",url:backend},{id:"two",name:"Second",url:backend}],
      mockMode:false,connectionStatus:"connected"}}));
  },backend);
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  let pending=false;
  await page.route(backend+"/api/graphql",async route=>{
    const req=route.request();
    if(req.headers()["content-type"]?.includes("multipart") && req.postData()?.includes("query ValidateBackup")){
      pending=true;
      await hold;
    }
    await route.fallback();
  });
  await page.goto("/settings/backup");
  await page.locator('input[accept=".tachibk"]').setInputFiles({name:"fixture.tachibk",mimeType:"application/gzip",buffer:archive});
  await reviewRestore(page);
  await expect.poll(()=>pending).toBe(true);
  await chooseOption(page.getByRole("combobox",{name:"Server profile"}),"two");
  release();
  await expect.poll(()=>state.validations).toBe(1);
  await expect(page.getByRole("button",{name:"Create & Download Backup"})).toBeEnabled();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(state.restores).toBe(0);
  expect(state.exports).toBe(0);
});
