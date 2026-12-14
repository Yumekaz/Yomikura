import {expect, it} from "vitest";
import {defaultNavigation, destinations, normalizeNavigation, placeTab, startRoutes} from "./navigationPreferences";
import {normalizeExperience} from "./experiencePreferences";

it("restores a safe destination and complete tab list even for malformed previous settings",()=>{
  expect(normalizeExperience({navigation:{start:"/reader/88",compact:["history","library","history","updates"],right:"true",labels:0}}).navigation).toEqual(defaultNavigation);
  expect(normalizeNavigation()).toEqual(defaultNavigation);
  expect(normalizeNavigation({start:"constructor" as never}).start).toBe("library");
});

it("all four-slot arrangements preserve a unique way to reach every main screen",()=>{
  const seen=new Set<string>();
  const visit=(tabs: typeof defaultNavigation.compact)=>{
    const key=tabs.join();
    if(seen.has(key))return;
    seen.add(key);
    expect(new Set(tabs).size).toBe(4);
    expect(normalizeNavigation({compact:tabs}).compact).toEqual(tabs);
    expect(destinations.filter(dest=>!tabs.includes(dest))).toHaveLength(1);
    for(let slot=0;slot<4;slot++) for(const dest of destinations){
      const next=placeTab(tabs,slot,dest);
      expect(next[slot]).toBe(dest);
      expect(startRoutes[dest]).toMatch(/^\//);
      visit(next);
    }
  };
  visit(defaultNavigation.compact);
  expect(seen.size).toBe(120);
});
