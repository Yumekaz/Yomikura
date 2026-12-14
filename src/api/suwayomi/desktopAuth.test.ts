// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearDesktopAuth, hasDesktopAuth, libraryFetch, protectedImage, signInToDesktop } from "./desktopAuth";

const fixture = vi.hoisted(() => {
  const state = { activeProfileId: "home", serverBaseUrl: "https://reader.example/library", mockMode: false, testConnection: vi.fn(async () => true) };
  const listeners = new Set<(next: typeof state, previous: typeof state) => void>();
  return { state, listeners, native: true, invoke: vi.fn(), setState: vi.fn() };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: fixture.invoke }));
vi.mock("../../stores/useSettingsStore", () => ({
  isTauri: () => fixture.native,
  useSettingsStore: {
    getState: () => fixture.state,
    subscribe: (listener: (next: typeof fixture.state, previous: typeof fixture.state) => void) => fixture.listeners.add(listener),
    setState: fixture.setState,
  },
}));

const base = "https://reader.example/library", endpoint = base + "/api/graphql";
const signIn = () => signInToDesktop("home", base, "fixture-reader", "fixture-password");
const moveTo = (id: string, address = base) => {
  const previous = { ...fixture.state };
  Object.assign(fixture.state, { activeProfileId: id, serverBaseUrl: address });
  fixture.listeners.forEach((listener) => listener(fixture.state, previous));
};

beforeEach(() => {
  Object.assign(fixture.state, { activeProfileId: "home", serverBaseUrl: base });
  fixture.native = true;
  fixture.setState.mockClear();
  fixture.invoke.mockReset().mockImplementation(async (command) => command === "sign_in_suwayomi" ? { sessionId: "session" }
    : command === "request_suwayomi" ? { status: 200, contentType: "image/webp", bytes: [1, 2] } : undefined);
  vi.stubGlobal("fetch", vi.fn(async () => new Response()));
});
afterEach(() => { clearDesktopAuth(); vi.unstubAllGlobals(); });

it("uses native transport only inside the selected HTTPS API and revokes on a profile switch", async () => {
  expect(await signIn()).toBe(true);
  const json = '{"query":"{ __typename }"}';
  await libraryFetch(endpoint, { method: "POST", body: json });
  expect(fixture.invoke).toHaveBeenCalledWith("request_suwayomi", { sessionId: "session", serverBaseUrl: base, url: endpoint, body: json });
  const image = await protectedImage(base + "/api/v1/manga/10/thumbnail", base);
  expect(image?.size).toBe(2);
  const other = "https://reader.example/library-other/api/graphql";
  await libraryFetch(other, { method: "POST", body: json });
  expect(fetch).toHaveBeenCalledWith(other, { method: "POST", body: json });
  moveTo("different-profile");
  await libraryFetch(endpoint);
  expect(fetch).toHaveBeenCalledWith(endpoint, undefined);
  await vi.waitFor(() => expect(fixture.invoke).toHaveBeenCalledWith("clear_suwayomi_session", { sessionId: "session" }));
});

it("discards a pending sign-in after the selected server changes", async () => {
  let finish!: (response: { sessionId: string }) => void;
  fixture.invoke.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const signingIn = signIn();
  await vi.waitFor(() => expect(finish).toBeDefined());
  moveTo("remote", "https://another.example");
  finish({ sessionId: "obsolete" });
  expect(await signingIn).toBe(false);
  expect(fixture.invoke).toHaveBeenCalledWith("clear_suwayomi_session", { sessionId: "obsolete" });
});

it("keeps browser requests on ordinary fetch and prevents credentials over HTTP", async () => {
  fixture.native = false;
  await expect(signIn()).rejects.toThrow("HTTPS");
  await libraryFetch(endpoint);
  expect(fetch).toHaveBeenCalledWith(endpoint, undefined);
  expect(fixture.invoke).not.toHaveBeenCalled();
});

it("ends only the selected expired library session and requires a new sign-in", async () => {
  expect(await signIn()).toBe(true);
  fixture.invoke.mockImplementationOnce(async () => ({ status: 401, sessionExpired: true }));
  await expect(libraryFetch(endpoint)).rejects.toThrow("Sign in again");
  expect(hasDesktopAuth(base)).toBeFalsy();
  expect(fixture.setState).toHaveBeenLastCalledWith({ connectionStatus: "error", errorMessage: expect.stringContaining("Sign in again") });
  await vi.waitFor(() => expect(fixture.invoke).toHaveBeenCalledWith("clear_suwayomi_session", { sessionId: "session" }));
  expect(await signIn()).toBe(true);
  expect(hasDesktopAuth(base)).toBe(true);
});

it.each([true,false])("handles expiry after cancellation only for the same session (replaced=%s)",async replaced=>{
  expect(await signInToDesktop("home",base,"fixture","fixture",true)).toBe(true);
  expect(fixture.invoke).toHaveBeenCalledWith("sign_in_suwayomi",expect.objectContaining({uiLoginMode:true}));
  const controller=new AbortController();
  let finish!:()=>void;
  fixture.invoke.mockImplementationOnce(()=>new Promise(resolve=>{
    finish=()=>resolve({status:401,sessionExpired:true});
  }));
  const result=libraryFetch(endpoint,{signal:controller.signal});
  await vi.waitFor(()=>expect(finish).toBeDefined());
  controller.abort();
  if(replaced) expect(await signIn()).toBe(true);
  finish();
  await expect(result).rejects.toMatchObject({name:"AbortError"});
  expect(hasDesktopAuth(base)).toBe(replaced);
  if(!replaced)expect(fixture.setState).toHaveBeenLastCalledWith({connectionStatus:"error",errorMessage:expect.stringContaining("Sign in again")});
});

it("sends native backup bytes only to the selected protected library and never retries a restore",async()=>{
  const {restoreBackupUpload,validateBackupUpload}=await import("./backupUpload");
  const {libraryFlags}=await import("./backupFlags");
  await signIn();
  const file=new File([new Uint8Array([31,139,8,...Array(20).fill(0)])],"sample.tachibk");
  const uploads:unknown[]=[];
  fixture.invoke.mockImplementation(async(command,body,options)=>{
    if(command!=="upload_library_backup")throw Error("unexpected transport");
    expect(new Uint8Array(body)).toEqual(new Uint8Array(await file.arrayBuffer()));
    const descriptor=JSON.parse(options.headers["x-yomikura-backup"]);
    expect(descriptor.serverBaseUrl).toBe(base);
    expect(descriptor.sessionId).toBe("session");
    uploads.push(descriptor.flags);
    if(descriptor.flags)throw Error("Unconfirmed request");
    return {status:200,contentType:"application/json",bytes:Array.from(new TextEncoder().encode(JSON.stringify({
      data:{validateBackup:{missingTrackers:[],missingSources:[]}}
    })))};
  });
  await expect(validateBackupUpload(endpoint,file)).resolves.toMatchObject({missingSources:[]});
  await expect(restoreBackupUpload(endpoint,file,undefined,libraryFlags)).rejects.toThrow("Unconfirmed request");
  expect(uploads).toEqual([null,libraryFlags]);
  expect(fetch).not.toHaveBeenCalled();
});

it("aborts an archive read after switching away and back, before native dispatch",async()=>{
  const {sendNativeArchive}=await import("./backupUpload");
  const {ValidateBackupDocument}=await import("../graphql/generated/graphql");
  const form=new FormData();
  form.append("operations",JSON.stringify({query:ValidateBackupDocument,variables:{backup:null}}));
  form.append("0",new File([new Uint8Array(24)],"fixture.tachibk"));
  const file=form.get("0") as File;
  vi.spyOn(file,"arrayBuffer").mockImplementation(async()=>{
    moveTo("different");
    moveTo("home");
    return new ArrayBuffer(24);
  });
  await expect(sendNativeArchive(form,base,"fixture",()=>{})).rejects.toThrow("profile or sign-in changed");
  expect(fixture.invoke).not.toHaveBeenCalledWith("upload_library_backup",expect.anything(),expect.anything());
});
