import assert from 'node:assert/strict';
import test from 'node:test';
import {componentHarness,elements,textOf,type TestElement} from './component-harness.ts';

const legal={policyVersion:'test-v1',texts:{processing:'Processing consent',import:'Import consent'}};
const draft={id:'saved-draft',payload:{name:'Saved professional',bio:'Previously prepared description',city:'Kazan',yearsExperience:3}};
const find=(tree:TestElement,type:string,label?:string)=>elements(tree).find(node=>node.type===type&&(!label||textOf(node)===label))!;

test('import remount restores resumable drafts, edits are dirty and deletion frees the list',async()=>{
    let saved=[draft];const dirty:boolean[]=[],calls:string[]=[];
    const api=async(path:string,options?:RequestInit)=>{calls.push(`${options?.method||'GET'} ${path}`);if(options?.method==='DELETE'){saved=[];return {ok:true};}return {imports:saved};};
    const props={legal,onApplied(){},onDirty:(value:boolean)=>dirty.push(value)};
    let view=componentHarness('../components/ProfileImport.tsx',{'../lib/client/api':{api}});
    view.render(props);await new Promise(setImmediate);
    let tree=view.render(props);assert.ok(textOf(tree).includes('Saved professional'));
    (find(tree,'button','Продолжить').props.onClick as ()=>void)();
    tree=view.render(props);assert.ok(textOf(tree).includes('Проверьте черновик'));assert.equal(dirty.at(-1),false);
    (find(tree,'textarea').props.onChange as (event:unknown)=>void)({target:{value:'An edited description'}});assert.equal(dirty.at(-1),true);
    view.unmount();view=componentHarness('../components/ProfileImport.tsx',{'../lib/client/api':{api}});view.render(props);await new Promise(setImmediate);
    tree=view.render(props);assert.ok(textOf(tree).includes('Saved professional'));
    await (find(tree,'button','Удалить').props.onClick as ()=>Promise<void>)();await new Promise(setImmediate);
    tree=view.render(props);assert.ok(!textOf(tree).includes('Saved professional'));assert.ok(calls.includes('DELETE /profile/imports/saved-draft'));
    view.unmount();
});

test('failure to delete an import keeps the draft and exposes a retryable error',async()=>{
    const api=async(_path:string,options?:RequestInit)=>{if(options?.method==='DELETE')throw new Error('offline');return {imports:[draft]};};
    const view=componentHarness('../components/ProfileImport.tsx',{'../lib/client/api':{api}}),props={legal,onApplied(){}};
    try{view.render(props);await new Promise(setImmediate);let tree=view.render(props);(find(tree,'button','Удалить').props.onClick as ()=>void)();await new Promise(setImmediate);tree=view.render(props);assert.ok(textOf(tree).includes('Saved professional'));assert.ok(textOf(tree).includes('Не удалось удалить'));}finally{view.unmount();}
});
