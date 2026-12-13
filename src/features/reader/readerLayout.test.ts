import { expect, it } from "vitest";
import { layoutDefaults, normalizeReaderExperience } from "../../stores/readerExperience";
import { pageLayout, spreadAt, stripTags } from "./readerLayout";

it("strip hints never infer a format from missing, conflicting or unrelated metadata",()=>{
  for(const tags of [undefined,null,[],["slice of life"],["Manhwa","MANGA"],["Comic","Long strip"]])
    expect(stripTags(tags)).toBe(false);
  for(const tag of ["Webtoon","Long Strip","manhua","Manhwa"," WEB-TOON "])
    expect(stripTags([tag])).toBe(true);
  expect(normalizeReaderExperience({})).toMatchObject({...layoutDefaults,autoWebtoon:false,disableStripZoomOut:null});
});

it("bounds old and malformed layout settings without changing their owner",()=>{
  const original = {...layoutDefaults,stripWidth:640,continuous:true};
  expect(pageLayout(original,{stripWidth:0,gutter:-2})).toMatchObject({stripWidth:0,gutter:0,continuous:true});
  expect(pageLayout(original,{stripWidth:NaN,gutter:500})).toMatchObject({stripWidth:896,gutter:48});
  expect(pageLayout(original)).toEqual(original);
});

it("every mixed spread can be visited forwards and backwards exactly once with either cover rule",()=>{
  for(const mode of ["DOUBLE","DOUBLE_COVER"] as const) {
    for(let mask=0;mask<128;mask++) {
      const wide = (i:number)=>!!((1<<i)&mask);
      let page=0, previous=-1;
      while(page<7){
        const pair=spreadAt(page,7,mode,wide);
        if(pair.idxA!==page || pair.previous!==previous) throw Error("Non-reversible pair "+mask);
        if(pair.idxB!==null){
          if(pair.idxB!==page+1 || wide(page) || wide(page+1) || page===0 && mode==="DOUBLE_COVER")
            throw Error("Invalid wide or cover pair "+mask);
          expect(spreadAt(page+1,7,mode,wide)).toEqual(pair);
        }
        previous=page;
        page=(pair.idxB??pair.idxA)+1;
      }
      expect(page).toBe(7);
    }
  }
});
