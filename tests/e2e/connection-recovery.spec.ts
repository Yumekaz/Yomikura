import {test,expect,type Page} from "@playwright/test";
import {mockSdk} from "../../src/api/graphql/mockSdk";

const denied = {data:null,errors:[{message:"Exception while fetching data (/categories) : Unauthorized"}]};
const about = {name:"Suwayomi-Server",version:"v2.4.2373"};
const button = (page:Page,name:string) => page.getByRole("button",{name,exact:true});

async function setup(page:Page, base:string, path:string, first=false) {
  const address = base + path;
  if(!first) await page.addInitScript(url=>{
    if(localStorage.getItem("yomikura-settings")) return;
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      activeProfileId:"one",mockMode:false,serverBaseUrl:url,profiles:[
        {id:"one",name:"Reading",url},{id:"two",name:"Elsewhere",url:url+"/other"}],
    }}));
  },address);
  const state = {identityReads:0,failRead:false,version:about.version,issued:0,renewals:0,expired:false,down:false,reject:false,wrong:0,successes:0,attempts:0};
  await page.route("**/api/graphql",async route=>{
    const req = route.request(), body = req.postDataJSON();
    const op = body.operationName ?? /(?:query|mutation)\s+(\w+)/.exec(body.query)?.[1];
    const reply = (data:unknown)=>route.fulfill({json:{data}});
    const auth = await req.headerValue("authorization");
    if(req.url()!==address+"/api/graphql"){
      if(auth || op==="LibraryLogin" || op==="RenewLibraryLogin")state.wrong++;
      return route.abort();
    }
    if(op==="DetectHostedLibrary" || op==="LibraryLoginServer")return reply({aboutServer:{...about,version:state.version}});
    if(op==="LibraryLogin") {
      state.issued++;
      return reply({login:{accessToken:"fixture-access",refreshToken:"fixture-refresh"}});
    }
    if(op==="RenewLibraryLogin"){
      state.renewals++;
      if(state.down)return route.fulfill({status:503,body:"Offline"});
      if(state.reject)return route.fulfill({json:{errors:[{message:"Exception while fetching data (/refreshToken) : The Token’s Signature resulted invalid when verified"}]}});
      state.expired=false;
      return reply({refreshToken:{accessToken:"fixture-renewed"}});
    }
    if(op==="ConnectionTest"){
      state.attempts++;
      return reply({__typename:"Query",aboutServer:about});
    }
    if(!auth || state.expired)return route.fulfill({json:denied});
    if(op==="YomikuraProtectedLibrary")return reply({categories:{nodes:[]}});
    if(op==="YomikuraLibraryIdentity"){
      state.identityReads++;
      if(state.failRead){
        state.failRead=false;
        return route.fulfill({status:503,body:"Try later"});
      }
      state.successes++;
    }
    const method=(mockSdk as any)[op];
    return reply(method ? await method(body.variables??{}) : {__typename:"Query"});
  });
  await page.goto(first?"/library":"/settings/connection");
  if(first){
    await button(page,"Continue").click();
    await expect(page.getByText("Suwayomi detected at this address")).toBeVisible();
    await button(page,"Connect to library").click();
  }else await page.getByText("Sign in to a protected library",{exact:true}).click();
  return state;
}
async function signIn(page:Page){
  await page.getByLabel("Server username").fill("test-reader");
  await page.getByLabel("Server password").fill("fixture-password");
  await button(page,"Sign in to Suwayomi").click();
}
test("hosted login works from first setup and never persists the login",async({page,baseURL})=>{
  const state=await setup(page,baseURL!,"",true);
  await signIn(page);
  await expect(page.getByRole("heading",{name:"You’re all set."})).toBeVisible();
  expect(state.successes).toBeGreaterThan(0);
  expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toMatch(/fixture-(access|refresh|password)/);
  await button(page,"Open my reading room").click();
  await expect(page.getByRole("heading",{name:"Library",exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link",{name:"Sign in",exact:true})).toBeVisible();
});
test("UI Login survives a transient refresh failure, renews on retry and ends on rejection",async({page,baseURL})=>{
  const state=await setup(page,baseURL!,"/library-api");
  await signIn(page);
  const out=button(page,"Sign out of Suwayomi");
  await expect(out).toBeVisible();
  await expect(page.locator("#connection-test")).toBeEnabled();
  state.expired=true;
  state.down=true;
  await page.locator("#connection-test").click();
  await expect(page.locator("#connection-test")).toBeEnabled();
  await expect(out).toBeVisible();
  expect(state.renewals).toBeGreaterThan(0);
  state.down=false;
  await page.locator("#connection-test").click();
  await expect.poll(()=>state.renewals).toBeGreaterThan(1);
  await expect(page.locator("#connection-test")).toBeEnabled();
  await expect(out).toBeVisible();
  state.expired=true;
  state.reject=true;
  await page.locator("#connection-test").click();
  await expect(button(page,"Sign in to Suwayomi")).toBeVisible();
  expect(state.wrong).toBe(0);
});
test("unknown UI login version never receives a login request",async({page,baseURL})=>{
  const state=await setup(page,baseURL!,"/proxy");
  state.version="3.0.0";
  await signIn(page);
  await expect(page.getByText(/UI Login needs a supported/).first()).toBeVisible();
  expect(state.issued).toBe(0);
});
test("profile overwrite applies the address and active ID together and drops session fields",async({page,baseURL})=>{
  const state=await setup(page,baseURL!,"/home");
  await signIn(page);
  await expect(button(page,"Sign out of Suwayomi")).toBeVisible();
  await page.locator('input[type=file][accept=".json"]').first().setInputFiles({name:"profiles.json",
    mimeType:"application/json",buffer:Buffer.from(JSON.stringify([{id:"one",url:baseURL+"/home/other/",name:"New",session:"ignore"}]))});
  await button(page,"Review overwrite").click();
  await button(page,"Overwrite profiles").click();
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverBaseUrl)).toBe(baseURL+"/home/other");
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.profiles)).toEqual([{id:"one",url:baseURL+"/home/other",name:"New"}]);
  await expect(button(page,"Sign out of Suwayomi")).toHaveCount(0);
  expect(state.wrong).toBe(0);
});

test("a single read retry includes identity checks and stays on this profile",async({page,baseURL})=>{
  const state=await setup(page,baseURL!,"/slow");
  await signIn(page);
  await expect(button(page,"Sign out of Suwayomi")).toBeVisible();
  await page.getByLabel("Connection check timeout").selectOption("20");
  const retry=page.getByLabel("Retry a failed connection check once");
  await retry.check();
  state.failRead=true;
  const before=state.identityReads;
  await page.locator("#connection-test").click();
  await expect.poll(()=>state.identityReads).toBeGreaterThanOrEqual(before+2);
  await expect(page.locator("#connection-test")).toBeEnabled();
  await button(page,"Switch Server").click();
  await expect(retry).not.toBeChecked();
  await expect(page.getByLabel("Connection check timeout")).toHaveValue("5");
  await button(page,"Switch Server").click();
  await expect(retry).toBeChecked();
  await expect(page.getByLabel("Connection check timeout")).toHaveValue("20");
  expect(state.wrong).toBe(0);
});

test("switching profiles during sign-in discards its reply before verification",async({page,baseURL})=>{
  const state=await setup(page,baseURL!,"/pending");
  let release!:()=>void;
  const pending = new Promise<void>(resolve=>{ release=resolve; });
  let waiting=false;
  await page.route("**/pending/api/graphql",async route=>{
    if(route.request().postDataJSON().operationName!=="LibraryLogin")return route.fallback();
    waiting=true;
    await pending;
    await route.fallback();
  });
  await signIn(page);
  await expect.poll(()=>waiting).toBeTruthy();
  await button(page,"Switch Server").click();
  release();
  await expect.poll(()=>state.issued).toBe(1);
  await button(page,"Switch Server").click();
  await expect(page.locator("#connection-test")).toBeEnabled();
  expect(state.successes).toBe(0);
  expect(state.wrong).toBe(0);
});

test("explicit address comparison reads one marker without sending sign-in or changing the active profile", async ({page,baseURL})=>{
  await setup(page,baseURL!,"/primary");
  await signIn(page);
  await expect(button(page,"Sign out of Suwayomi")).toBeVisible();
  const seen:string[]=[];
  let marker="11111111-1111-4111-8111-111111111111";
  await page.context().addCookies([{name:"fixture",value:"test",url:baseURL!}]);
  await page.route("**/alternate/api/graphql",async route=>{
    const request=route.request();
    expect(await request.headerValue("cookie")).toBeNull();
    expect(await request.headerValue("authorization")).toBeNull();
    seen.push(request.postDataJSON().operationName);
    await route.fulfill({json:{data:{metas:{nodes:[{key:"yomikura.library.identity.v1",value:marker}]}}}});
  });
  await page.getByText("Compare another address",{exact:true}).click();
  await page.getByLabel("Alternate server address").fill(baseURL+"/alternate/");
  const compare=button(page,"Compare library markers");
  await compare.click();
  await expect(page.getByText(/The markers match/)).toBeVisible();
  marker="22222222-2222-4222-8222-222222222222";
  await compare.click();
  await expect(page.getByText(/Different library marker/)).toBeVisible();
  expect(seen).toEqual(["YomikuraLibraryIdentity","YomikuraLibraryIdentity"]);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverBaseUrl)).toBe(baseURL+"/primary");
});

test("cancelled profile replacement keeps the current address and session",async({page,baseURL})=>{
  await setup(page,baseURL!,"/original");
  await signIn(page);
  await expect(button(page,"Sign out of Suwayomi")).toBeVisible();
  await page.locator('input[type=file][accept=".json"]').first().setInputFiles({name:"profiles.json",
    mimeType:"application/json",buffer:Buffer.from(JSON.stringify([{id:"one",url:baseURL+"/other/",name:"Different"}]))});
  await button(page,"Review overwrite").click();
  await button(page,"Cancel").click();
  await expect(button(page,"Sign out of Suwayomi")).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverBaseUrl)).toBe(baseURL+"/original");
});

test("compact setup keeps the login form reachable and shows the selected server",async({page,baseURL},info)=>{
  await page.setViewportSize({width:375,height:700});
  await setup(page,baseURL!,"",true);
  const panel=page.locator("#library-login");
  await expect(page.getByLabel("Server address")).toHaveValue(baseURL!);
  await expect(page.getByText("Sign in to open this library.",{exact:true})).toBeVisible();
  await expect(button(page,"Retry connection")).toBeVisible();
  await expect(panel).toBeVisible();
  const submit=button(page,"Sign in to Suwayomi");
  await submit.scrollIntoViewIfNeeded();
  await expect(submit).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({path:info.outputPath("connection-mobile.png")});
});
