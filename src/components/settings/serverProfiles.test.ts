import { expect, it } from "vitest";
import { importProfiles, profileList } from "./serverProfiles";
import { managedProfileId } from "../../stores/useSettingsStore";

const local = {id:"default", name:"Managed", url:"http://127.0.0.1:4567"};
const remote = {id:"remote",name:"External",url:"https://reader.example/books"};

it("keeps legacy managed storage when a remote profile is active during overwrite", () => {
  const profiles = [local, remote];
  const managed = managedProfileId({profiles,managedLibraryProfileId:null,serverDataPath:"C:/fixture"});
  const changed = {...remote,url:"https://reader.example/moved"};
  const plan = importProfiles(profiles,[{...local,url:"https://different.example"},changed],false,remote.id,managed);
  expect(plan).toEqual({profiles:[local,changed],skipped:1,activeProfileId:remote.id,serverBaseUrl:changed.url});
});

it("normalizes a profile export and never serializes unrelated properties", () => {
  expect(profileList([{...remote, name:" External ",url:"https://READER.example:443/books/",session:"fixture",retryProbe:true}])).toEqual([remote]);
  expect(() => profileList([remote,{...remote,id:"another",url:remote.url+"/"}])).toThrow("duplicate");
  expect(() => profileList([remote,{...remote,id:"other",url:"https://example.test/?data=fixture"}])).toThrow();
  expect(() => profileList([{...remote,url:"https://reader:fixture@example.test"}])).toThrow();
});

it("merges a valid address past a blank recovery slot and skips existing URLs", () => {
  const blank = {...local,url:""};
  const plan=importProfiles([blank,remote],[{...remote,id:"duplicate"},{id:"second",name:"Second",url:"https://two.example"}],true,remote.id,null);
  expect(plan.skipped).toBe(1);
  expect(plan.profiles.map(p=>p.id)).toEqual(["default","remote","second"]);
});
