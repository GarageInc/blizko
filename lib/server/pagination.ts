import {ApiError,hash,numberField} from './core.ts';
export type PageOrder={column:string;key:string;direction:'ASC'|'DESC';type:'string'|'number'}[];
type Value=string|number;
export async function pagination(url:URL,viewer:string|null,order:PageOrder,maximum:number,scope='',cursorKey='cursor',limitKey='limit'){
 const raw=url.searchParams.get(limitKey)??url.searchParams.get('limit');
 const limit=raw===null?maximum:numberField(Number(raw),1,maximum);if(!Number.isInteger(limit))throw new ApiError('INVALID_INPUT');
 const filters=[...url.searchParams.entries()].filter(([key])=>!['cursor','reviewsCursor','worksCursor'].includes(key)).sort(([a,av],[b,bv])=>a.localeCompare(b)||av.localeCompare(bv));
 const context=await hash(JSON.stringify([url.pathname,scope,viewer,filters]));
 let values:Value[]=[];const token=url.searchParams.get(cursorKey);
 if(token!==null){try{
  if(token.length>4096||!token)throw new Error();
  const parsed=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(token.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))));
  if(parsed.context!==context||!Array.isArray(parsed.values)||parsed.values.length!==order.length||parsed.values.some((v:unknown,i:number)=>typeof v!==order[i].type||(typeof v==='number'&&!Number.isFinite(v))||(typeof v==='string'&&v.length>256)))throw new Error();
  values=parsed.values;
 }catch{throw new ApiError('INVALID_CURSOR',409);}}
 const bindings:Value[]=[];
 const predicate=values.length?'('+order.map((field,index)=>{const parts=order.slice(0,index).map((prior,j)=>{bindings.push(values[j]);return `${prior.column}=?`;});bindings.push(values[index]);parts.push(`${field.column}${field.direction==='ASC'?'>':'<'}?`);return '('+parts.join(' AND ')+')';}).join(' OR ')+')':'';
 return {limit,predicate,bindings,orderBy:order.map(field=>`${field.column} ${field.direction}`).join(','),finish<T>(rows:T[]){
  const items=rows.slice(0,limit),hasMore=rows.length>limit;let nextCursor:string|null=null;
  if(hasMore){const last=items[items.length-1] as Record<string,unknown>;const payload=JSON.stringify({context,values:order.map(field=>last[field.key])});nextCursor=btoa(String.fromCharCode(...new TextEncoder().encode(payload))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');}
  return {items,hasMore,nextCursor};
 }};
}
export function viewport(url:URL,alias:'p'|'t'){
 const keys=['west','south','east','north'];const present=keys.filter(key=>url.searchParams.has(key));if(!present.length)return {predicate:'',bindings:[] as number[]};if(present.length!==4)throw new ApiError('INVALID_INPUT');
 const [west,south,east,north]=keys.map((key,i)=>{const raw=url.searchParams.get(key)!;if(!raw.trim())throw new ApiError('INVALID_INPUT');return numberField(Number(raw),i%2===0?-180:-90,i%2===0?180:90);});
 if(south>north)throw new ApiError('INVALID_INPUT');
 return {predicate:`${alias}.lat BETWEEN ? AND ? AND (${alias}.lng>=? ${west>east?'OR':'AND'} ${alias}.lng<=?)`,bindings:[south,north,west,east]};
}
