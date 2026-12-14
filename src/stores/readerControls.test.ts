import {expect, it} from "vitest";
import {normalizeReaderExperience} from "./readerExperience";
it("retains existing gestures on older installs and bounds timer and flash settings",()=>{
  expect(normalizeReaderExperience({})).toMatchObject({swipePages:false,swipeAcrossChapters:true,swipeLeft:"bookmark",
    swipeRight:"read",startHidden:false,turnSeconds:10,flashEvery:1,eInkFlash:false});
  expect(normalizeReaderExperience({swipeRight:"delete",swipeLeft:"off",turnSeconds:-2,flashEvery:200,flashDuration:2}))
    .toMatchObject({swipeRight:"read",swipeLeft:"off",turnSeconds:2,flashEvery:20,flashDuration:50});
});
