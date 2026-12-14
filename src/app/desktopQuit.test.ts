// @vitest-environment happy-dom
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import { createQuitHandler } from "./desktopQuit";
import { useSettingsStore } from "../stores/useSettingsStore";
import { closingOrResetting, tryBeginDesktopMaintenance } from "../api/suwayomi/restoreIdentity";
import { commitReset, runSettingsReset } from "../components/settings/settingsReset";

const jobs=vi.hoisted(()=>({pauseForShutdown:vi.fn(),restoreDownloadJobs:vi.fn()}));
vi.mock("../stores/useDownloadStore",()=>({useDownloadStore:{getState:()=>jobs}}));
const local="http://127.0.0.1:4567";
const remote="https://fixture.example";
beforeEach(()=>{
  vi.resetAllMocks();
  jobs.pauseForShutdown.mockResolvedValue(undefined);
  jobs.restoreDownloadJobs.mockResolvedValue(undefined);
  useSettingsStore.setState({...useSettingsStore.getInitialState(),hasHydrated:true,serverDataPath:"fixture",
    serverBaseUrl:remote,activeProfileId:"other",profiles:[{id:"default",name:"Local",url:local},{id:"other",name:"Remote",url:remote}]});
});
afterEach(()=>{localStorage.clear();});

it("waits for device progress once and ignores an old cancellation",async()=>{
  const report=vi.fn(async()=>{});
  const handle=createQuitHandler(report);
  let done!:()=>void;
  jobs.pauseForShutdown.mockImplementationOnce(()=>new Promise<void>(resolve=>{done=resolve;}));
  const wait=handle("a");
  await handle("other");
  expect(report).toHaveBeenCalledExactlyOnceWith("other","busy");
  report.mockClear();
  expect(jobs.pauseForShutdown).toHaveBeenCalledExactlyOnceWith({requireCheckpoint:true});
  done();
  await wait;
  expect(report).toHaveBeenCalledExactlyOnceWith("a","ready");
  await handle("cancel:old");
  expect(closingOrResetting()).toBe(true);
  await handle("cancel:a");
  expect(closingOrResetting()).toBe(false);
  expect(jobs.restoreDownloadJobs).toHaveBeenCalledOnce();
});
it("does not acknowledge a late checkpoint after a cancelled timeout",async()=>{
  const report=vi.fn();
  const handle=createQuitHandler(report);
  let done!:()=>void;
  jobs.pauseForShutdown.mockImplementationOnce(()=>new Promise<void>(resolve=>{done=resolve;}));
  const wait=handle("late");
  await Promise.resolve();
  const cancel=handle("cancel:late");
  expect(tryBeginDesktopMaintenance("reset")).toBeNull();
  await handle("new-quit");
  expect(report).toHaveBeenCalledWith("new-quit","failed");
  report.mockClear();
  expect(jobs.restoreDownloadJobs).not.toHaveBeenCalled();
  done();
  await Promise.all([wait,cancel]);
  expect(report).not.toHaveBeenCalled();
  expect(jobs.restoreDownloadJobs).toHaveBeenCalledOnce();
});
it("never reports a failed checkpoint as ready to close",async()=>{
  jobs.pauseForShutdown.mockRejectedValueOnce(Error("failed"));
  const report=vi.fn();
  const handle=createQuitHandler(report);
  await handle("attempt");
  expect(report).toHaveBeenCalledExactlyOnceWith("attempt","failed");
  await handle("cancel:attempt");
});
it("does not take over a running desktop update",async()=>{
  const release=tryBeginDesktopMaintenance("update")!;
  try {
    const report=vi.fn();
    await createQuitHandler(report)("overlap");
    expect(report).toHaveBeenCalledExactlyOnceWith("overlap","busy");
    expect(jobs.pauseForShutdown).not.toHaveBeenCalled();
  } finally { release(); }
});
it.each(["write","stop","switch"])("reset keeps preferences and restores paused work after %s failure",async failure=>{
  const original=useSettingsStore.getState(), reset=vi.fn();
  const stop=vi.fn(async()=>{if(failure==="stop")throw Error("stop");});
  jobs.pauseForShutdown.mockImplementationOnce(async()=>{
    if(failure==="write")throw Error("checkpoint");
    if(failure==="switch")useSettingsStore.getState().setActiveProfileId("default");
  });
  await expect(runSettingsReset(original,stop,reset)).rejects.toThrow();
  expect(stop).toHaveBeenCalledTimes(failure==="stop"?1:0);
  expect(reset).not.toHaveBeenCalled();
  expect(jobs.restoreDownloadJobs).toHaveBeenCalledOnce();
  expect(closingOrResetting()).toBe(false);
});
it("checks a legacy managed restore even while a remote address is selected",async()=>{
  localStorage.setItem("yomikura-library-restores-v1",JSON.stringify({[local]:{token:"11111111-1111-4111-8111-111111111111"}}));
  const stop=vi.fn(),reset=vi.fn();
  await expect(runSettingsReset(useSettingsStore.getState(),stop,reset)).rejects.toThrow("restore");
  expect(stop).not.toHaveBeenCalled();
  expect(jobs.pauseForShutdown).not.toHaveBeenCalled();
  const report=vi.fn(),handle=createQuitHandler(report,async()=>4567);
  const blocked=vi.fn();
  window.addEventListener("yomikura:quit-blocked",blocked,{once:true});
  await handle("blocked");
  expect(blocked).toHaveBeenCalledOnce();
  expect(report).toHaveBeenCalledWith("blocked","busy");
  await handle("cancel:blocked");
});
it("orders checkpoint, owned stop and reset",async()=>{
  const stop=vi.fn(),reset=vi.fn();
  await runSettingsReset(useSettingsStore.getState(),stop,reset);
  expect(jobs.pauseForShutdown).toHaveBeenCalledBefore(stop);
  expect(stop).toHaveBeenCalledBefore(reset);
  expect(jobs.restoreDownloadJobs).not.toHaveBeenCalled();
});

it("does not reset the in-memory profile on storage denial",async()=>{
  const prior = useSettingsStore.getState();
  const stop = vi.fn();
  vi.stubGlobal("localStorage",{getItem:()=>null,setItem:()=>{throw Error("denied");}});
  try {
    await expect(runSettingsReset(prior,stop,()=>commitReset(true))).rejects.toThrow("Device storage");
    expect(stop).not.toHaveBeenCalled();
    await expect(commitReset(true)).rejects.toThrow("device storage");
    expect(useSettingsStore.getState()).toBe(prior);
  } finally { vi.unstubAllGlobals(); }
});
it.each([true,false])("verifies a durable setup snapshot (all=%s)",async all=>{
  await commitReset(all);
  const saved=JSON.parse(localStorage.getItem("yomikura-settings")!).state;
  expect(saved.activeProfileId).toBe("");
  expect(saved.serverBaseUrl).toBe("");
  expect(saved.profiles).toHaveLength(all?1:2);
  expect(useSettingsStore.getState().profiles).toEqual(saved.profiles);
});

it("asks the active managed owner to reopen when a post-stop write fails",async()=>{
  useSettingsStore.getState().setActiveProfileId("default");
  const reopen=vi.fn();
  window.addEventListener("yomikura:restart-after-reset",reopen,{once:true});
  const stop=vi.fn(async()=>{});
  await expect(runSettingsReset(useSettingsStore.getState(),stop,async()=>{throw Error("quota");})).rejects.toThrow("quota");
  expect(reopen).toHaveBeenCalledOnce();
  expect(stop).toHaveBeenCalledOnce();
});
it("does not block desktop exit on an unconfirmed remote-only restore",async()=>{
  localStorage.setItem("yomikura-library-restores-v1",JSON.stringify({[remote]:{token:"11111111-1111-4111-8111-111111111111"}}));
  const report=vi.fn(), handle=createQuitHandler(report);
  await handle("remote");
  expect(report).toHaveBeenCalledWith("remote","ready");
  await handle("cancel:remote");
  expect(localStorage.getItem("yomikura-library-restores-v1")).toContain(remote);
});

it.each([null,4568])("keeps a stale managed recovery journal without trapping Quit (owned port %s)",async port=>{
  localStorage.setItem("yomikura-library-restores-v1",JSON.stringify({[local]:{token:"11111111-1111-4111-8111-111111111111"}}));
  const report=vi.fn(),handle=createQuitHandler(report,async()=>port);
  await handle("offline");
  expect(report).toHaveBeenCalledWith("offline",port===null?"ready":"failed");
  expect(jobs.pauseForShutdown).toHaveBeenCalledExactlyOnceWith({requireCheckpoint:true});
  expect(localStorage.getItem("yomikura-library-restores-v1")).toContain(local);
  await handle("cancel:offline");
});
