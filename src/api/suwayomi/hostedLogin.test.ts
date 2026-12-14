// @vitest-environment happy-dom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {hostedSignIn} from "./hostedLogin";

const base="https://books.example/shelf";
const unauthenticated={errors:[{message:"Exception while fetching data (/categories) : Unauthorized"}]};
let online=true, renewals=0, writes=0;
const fixture=async (url:string,init:RequestInit) => {
  expect(new URL(url).href.startsWith(base+"/api/")).toBe(true);
  expect(init.redirect).toBe("error");
  expect(init.credentials).toBe("omit");
  const body=JSON.parse(String(init.body));
  const result=(data:object)=>Response.json({data});
  if(body.operationName==="LibraryLoginServer")return result({aboutServer:{name:"Suwayomi-Server",version:"v2.4.2373"}});
  if(body.operationName==="LibraryLogin")return result({login:{accessToken:"initial",refreshToken:"renew"}});
  if(body.operationName==="RenewLibraryLogin"){
    renewals++;
    await new Promise(r=>setTimeout(r,20));
    return online ? result({refreshToken:{accessToken:"replacement"}}) : new Response(null,{status:503});
  }
  const header=new Headers(init.headers).get("Authorization");
  if(body.operationName==="YomikuraProtectedLibrary" && header==="Bearer initial")return result({categories:{nodes:[]}});
  if(body.query.includes("mutation"))writes++;
  return header==="Bearer replacement"?result({success:true}):Response.json(unauthenticated);
};
beforeEach(()=>{
  renewals=0;writes=0;online=true;
  vi.stubGlobal("location",new URL(base));
  vi.stubGlobal("isSecureContext",true);
  vi.stubGlobal("fetch",vi.fn(fixture));
});
afterEach(()=>{vi.unstubAllGlobals();});
const signIn=()=>hostedSignIn(base,"test","fixture",()=>true);
const query={method:"POST",body:JSON.stringify({query:"query Test { __typename }"})};
it("shares concurrent renewal failures and retries a later read with fresh access",async()=>{
  const fetchLibrary=await signIn();
  online=false;
  const read=()=>fetchLibrary("https://BOOKS.example:443/shelf/api/graphql",query);
  const failed=await Promise.allSettled([read(),read()]);
  expect(failed.map(r=>r.status)).toEqual(["rejected","rejected"]);
  expect(renewals).toBe(1);
  online=true;
  const results=await Promise.all([read(),read()]);
  for(const response of results)expect(await response?.json()).toEqual({data:{success:true}});
  expect(renewals).toBe(2);
});
it("never replays a write on renewal",async()=>{
  const fetchLibrary=await signIn();
  await expect(fetchLibrary(base+"/api/graphql",{method:"POST",body:JSON.stringify({query:"mutation Example { update }"})})).rejects.toThrow("Review the change");
  expect(writes).toBe(1);
});
it("rejects another hosted origin before requesting login",async()=>{
  await expect(hostedSignIn("https://another.example","test","fixture",()=>true)).rejects.toThrow("HTTPS");
  expect(fetch).not.toHaveBeenCalled();
});
