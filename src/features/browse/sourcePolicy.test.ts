import { it, expect } from "vitest";
import { sourceScope, sourceVisible, suggestedCategories, collectionKey, directoryKey } from "./sourcePolicy";
import { normalizeExperience } from "../../stores/experiencePreferences";
import { groupReadingSources } from "./sourceGroups";

const live = {key:"live",isDemo:false,serverBaseUrl:"http://localhost", libraryId:"first"};
it("separates profile visibility and defaults with exact LongString source IDs", () => {
  const scope = sourceScope(live, "one");
  expect(scope).not.toBe(sourceScope({...live,libraryId:"other"},"one"));
  expect(directoryKey(live,"one")).not.toBe(directoryKey(live,"two"));
  expect(collectionKey(scope, "9007199254740992")).not.toBe(collectionKey(scope, "9007199254740993"));
  expect(collectionKey(scope, 0)).not.toBe(collectionKey(sourceScope(live,"two"),0));
});

it("distinguishes inherited, empty and stale source preferences", () => {
  const cats = [{id:4,name:"First",default:true},{id:5,name:"Second"}];
  expect(suggestedCategories(cats)).toEqual([4]);
  expect(suggestedCategories(cats,{id:0,name:""})).toEqual([]);
  expect(suggestedCategories(cats,{id:5,name:"Old"})).toBeNull();
  expect(suggestedCategories(cats,{id:2,name:"Second"})).toBeNull();
  expect(suggestedCategories(cats,{id:5,name:"Second"})).toEqual([5]);
  const prefs = normalizeExperience({sourceCollections:{one:{id:"5",name:"Second"}},searchConcurrency:80});
  expect(prefs.searchConcurrency).toBe(6);
  expect(prefs.sourceCollections).toEqual({});
});

it("keeps Local discoverable across language filters unless deliberately hidden", () => {
  const local = {id:0, name:"Local",lang:"localsourcelang"};
  expect(sourceVisible(local,["lang:fr"])).toBe(true);
  expect(sourceVisible(local,["lang:fr","hide:0"])).toBe(false);
  const sources = Array.from({length:10000},(_,i)=>({id:i,name:"Source " + i,lang:"en"}));
  expect(groupReadingSources(sources,["5"],["9"]).languages[0].items).toHaveLength(9999);
});
