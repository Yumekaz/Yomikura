import { expect,it } from "vitest";
import { duplicateGroups, queryVariants, rankCandidates } from "./migrationSearch";

it("keeps tracker and title evidence separate across nontransitive groups",()=>{
  const link={trackerId:2,remoteId:"9007199254740993"};
  const books=[
    {id:1,title:"Ａ 星"},
    {id:2,title:"A-星",trackRecords:{nodes:[link,{trackerId:9,remoteId:"1"}]}},
    {id:3,title:"Star",trackRecords:{nodes:[link]}},
    {id:4,title:"Star 2",trackRecords:{nodes:[{...link,trackerId:4}]}},
  ];
  expect(duplicateGroups(books,true).map(g=>[...g.reasons,...g.books.map(b=>b.id)])).toEqual([["Title",1,2],["Tracker",2,3]]);
  expect(duplicateGroups(books)).toHaveLength(1);
});

it("description matches require explicit comparison and substantial evidence",()=>{
  const pair=["Sky","Day"].map((title,id)=>({id,title,description:"A long description. ".repeat(12)}));
  expect(duplicateGroups(pair)).toEqual([]);
  expect(duplicateGroups(pair,true)[0].reasons.has("Description")).toBe(true);
  expect(duplicateGroups(pair.map(x=>({...x,description:"TBA"})),true)).toEqual([]);
});
it("ranks exact Unicode title matches before sequels and deduplicates IDs",()=>{
  expect(queryVariants("Sky-World (Vol 2)")).toEqual(["Sky-World (Vol 2)","Sky-World","Sky World"]);
  expect(rankCandidates([{id:1,title:"星 2"},{id:2,title:"星"},{id:2,title:"星"}],"星").map(x=>x.id)).toEqual([2,1]);
});
