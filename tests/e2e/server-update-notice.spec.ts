import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir } from "node:fs/promises";
import { mockSdk } from "../../src/api/graphql/mockSdk";

for (const palette of ["ember", "sakura", "forest", "moonstone"]) {
  test(`server update guidance stays readable and still in light ${palette}`, async ({ page }) => {
    await page.addInitScript((palette) => localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: {
      mockMode: false, serverBaseUrl: "http://127.0.0.1:45679", connectionStatus: "connected", themeMode: "light", colorPalette: palette,
    } })), palette);
    await page.route("**/api/graphql", async (route) => {
      const { query, operationName, variables = {} } = route.request().postDataJSON();
      const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
      const method = (mockSdk as unknown as Record<string, (input: unknown) => Promise<unknown>>)[name];
      const data = name==="RuntimeInfo" ? { aboutServer: { version: "v2.3.2243" } } : method ? await method(variables) : { __typename: "Query" };
      await route.fulfill({ json: { data } });
    });
    await page.route("https://api.github.com/repos/Suwayomi/Suwayomi-Server/releases/latest", (route) => route.fulfill({ json: { tag_name: "v2.4.2366" } }));
    await page.goto("/settings/about");
    const notice = page.getByRole("status", { name: "Server update", exact: true });
    await expect(notice).toContainText("New Suwayomi release: v2.4.2366");
    await expect(notice).toContainText("Yomikura’s local engine updates through app releases.");
    await notice.scrollIntoViewIfNeeded();
    await expect(notice).toHaveCSS("animation-name", "none");
    await expect(notice.getByRole("link", { name: "View release", exact: true })).toHaveAttribute("href", "https://github.com/Suwayomi/Suwayomi-Server/releases/latest");
    const audit = await new AxeBuilder({ page }).include('[aria-label="Server update"]').withRules(["color-contrast"]).analyze();
    expect(audit.violations).toEqual([]);
    await mkdir(".cache/reader-release-review", { recursive: true });
    await notice.screenshot({ path: `.cache/reader-release-review/server-update-light-${palette}.png` });
  });
}

for (const [running,latest] of [["v2.4.2373","2.4.2373"],["2.5.1","v2.4.2373"],["2.3.1-dev","v2.4.2373"],["2.3.1","v2.4.2373-beta"]]) {
  test("no upgrade for "+running+" against "+latest,async({page})=>{
    await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      serverBaseUrl:"http://127.0.0.1:45679",mockMode:false,connectionStatus:"connected",
    }})));
    await page.route("**/api/graphql",async route=>{
      const {operationName:name,variables}=route.request().postDataJSON();
      const data=name==="RuntimeInfo"?{aboutServer:{version:running}}:await (mockSdk as any)[name]?.(variables)??{};
      await route.fulfill({json:{data}});
    });
    await page.route("https://api.github.com/repos/Suwayomi/Suwayomi-Server/releases/latest",route=>route.fulfill({json:{tag_name:latest}}));
    await page.goto("/settings/about");
    await expect(page.getByText("Running: "+running,{exact:false})).toBeVisible();
    await expect(page.getByRole("button",{name:"Check",exact:true})).toBeEnabled();
    await expect(page.getByRole("status",{name:"Server update"})).toHaveCount(0);
    await expect(page.getByLabel("Dismiss server release")).toHaveCount(0);
    await expect(page.getByText(/close all Yomikura tabs/i)).toBeVisible();
  });
}

test("shell dismissal belongs to one release and a failed recheck clears both offers",async({page})=>{
  let tag="v2.4.2373",fail=false;
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
    serverBaseUrl:"http://127.0.0.1:45679",mockMode:false,connectionStatus:"connected",
  }})));
  await page.route("**/api/graphql",async route=>{
    const {operationName:name,variables}=route.request().postDataJSON();
    if(fail && name==="RuntimeInfo")return route.fulfill({status:503,body:"Unavailable"});
    const data=name==="RuntimeInfo"?{aboutServer:{version:"2.3.2243"}}:await (mockSdk as any)[name]?.(variables)??{};
    await route.fulfill({json:{data}});
  });
  await page.route("https://api.github.com/repos/Suwayomi/Suwayomi-Server/releases/latest",route=>route.fulfill({json:{tag_name:tag}}));
  await page.goto("/settings/about");
  const dismiss=page.getByLabel("Dismiss server release");
  const notice=page.getByRole("status",{name:"Server update"});
  const check=page.getByRole("button",{name:"Check",exact:true});
  await dismiss.click();
  await expect(notice).toContainText(tag);
  await check.click();
  await expect(check).toBeEnabled();
  await expect(dismiss).toHaveCount(0);
  tag="v2.5.3000";
  await check.click();
  await expect(notice).toContainText(tag);
  await expect(dismiss).toBeVisible();
  fail=true;
  await check.click();
  await expect(page.getByText(/running server details couldn’t be checked/)).toBeVisible();
  await expect(dismiss).toHaveCount(0);
  await expect(notice).toHaveCount(0);
});

test("Demo never probes an external runtime or release",async({page})=>{
  const probes:string[]=[];
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true,connectionStatus:"connected"}})));
  await page.route(url=>url.hostname==="api.github.com" || url.pathname==="/api/graphql" || url.pathname==="/api/v1/info",route=>{probes.push(route.request().url());return route.abort();});
  await page.goto("/settings/about");
  await expect(page.getByText("No live server is contacted in Demo Sandbox.")).toBeVisible();
  expect(probes).toEqual([]);
});
