export const titleKey=(title:string)=>title.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
export function queryVariants(text:string) {
  const base=text.trim().normalize("NFKC");
  const stripped=base.replace(/\([^()]*\)|\[[^\[\]]*\]|【[^】]*】/gu," ").trim();
  return [...new Set([text.trim(),stripped,stripped.replace(/[^\p{L}\p{N}]+/gu," ").trim()])].filter(q=>q.length>0).slice(0,3);
}
export function rankCandidates<T extends {id:number; title:string}>(items:T[],query:string) {
  const key=titleKey(query);
  return [...new Map(items.map(item=>[item.id,item])).values()].sort((a,b)=>
    Number(titleKey(b.title)===key)-Number(titleKey(a.title)===key));
}
type Candidate = {id:number;title:string;description?:string|null;trackRecords?:{nodes:{trackerId:number;remoteId:unknown}[]}};
export function duplicateGroups<T extends Candidate>(books:T[], detailed=false) {
  // Group on a single concrete reason. A↔B and B↔C do not imply A↔C.
  const groups=new Map<string,Map<number,T>>();
  for(const book of books) {
    const add=(key:string)=>{
      if(!groups.has(key))groups.set(key,new Map());
      groups.get(key)!.set(book.id,book);
    };
    const title=titleKey(book.title);
    if(title)add("Title:"+title);
    if(!detailed)continue;
    const description=titleKey(book.description??"");
    if(description.length>=100)add("Description:"+description);
    for(const row of book.trackRecords?.nodes??[]) {
      if(/^([1-9]\d*)$/.test(String(row.remoteId)))add("Tracker:"+row.trackerId+":"+row.remoteId);
    }
  }
  const output=new Map<string,{books:T[]; reasons:Set<string>}>();
  for(const [key,values] of groups){
    if(values.size<2)continue;
    const ids=[...values.keys()].join(",");
    if(!output.has(ids))output.set(ids,{books:[...values.values()],reasons:new Set()});
    output.get(ids)!.reasons.add(key.split(":")[0]);
  }
  return [...output.values()];
}
