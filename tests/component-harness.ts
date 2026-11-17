import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Executes component event handlers/effects without a browser. Layout and native
// browser behavior still require device QA; this harness covers state and requests.
export interface TestElement {type:unknown;props:Record<string,unknown>}
export function componentHarness(path:string,modules:Record<string,unknown>,globals:Record<string,unknown>={}){
    const states:unknown[]=[],refs:{current:unknown}[]=[],effects:{deps:unknown[];cleanup?:()=>void}[]=[];
    let stateIndex=0,refIndex=0,effectIndex=0;const pending:(()=>void)[]=[],layouts:(()=>void)[]=[];
    const react={
        useState(initial:unknown){const index=stateIndex++;if(!(index in states))states[index]=typeof initial==='function'?initial():initial;return [states[index],(value:unknown)=>{states[index]=typeof value==='function'?value(states[index]):value;}];},
        useRef(initial:unknown){return refs[refIndex++]??=( {current:initial});},
        useLayoutEffect(fn:()=>void|(()=>void),deps:unknown[]){const index=effectIndex++,old=effects[index];if(!old||deps.some((value,i)=>!Object.is(value,old.deps[i])))layouts.push(()=>{old?.cleanup?.();effects[index]={deps,cleanup:fn()||undefined};});},
        useEffect(fn:()=>void|(()=>void),deps:unknown[]){const index=effectIndex++,old=effects[index];if(!old||deps.some((value,i)=>!Object.is(value,old.deps[i])))pending.push(()=>{old?.cleanup?.();effects[index]={deps,cleanup:fn()||undefined};});},
    };
    const jsx=(type:unknown,props:Record<string,unknown>)=>({type,props});
    const exports:Record<string,unknown>={};const code=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
    vm.runInNewContext(code,{exports,require:(name:string)=>name==='react'?react:name==='react/jsx-runtime'?{jsx,jsxs:jsx}:modules[name],setTimeout,clearTimeout,...globals});
    return {
        render<T>(props:T){stateIndex=refIndex=effectIndex=0;const tree=(exports.default as (props:T)=>TestElement)(props);layouts.splice(0).forEach(run=>run());pending.splice(0).forEach(run=>run());return tree;},
        call(name:string,...args:unknown[]){stateIndex=refIndex=effectIndex=0;const value=(exports[name] as (...args:unknown[])=>unknown)(...args);layouts.splice(0).forEach(run=>run());pending.splice(0).forEach(run=>run());return value;},
        unmount(){effects.forEach(effect=>effect.cleanup?.());},
    };
}
export function elements(tree:unknown):TestElement[]{
    if(Array.isArray(tree))return tree.flatMap(elements);
    if(!tree||typeof tree!=='object'||!('props' in tree))return [];
    const node=tree as TestElement;return [node,...elements(node.props.children)];
}
export function textOf(tree:unknown):string{
    if(Array.isArray(tree))return tree.map(textOf).join('');
    if(tree&&typeof tree==='object'&&'props' in tree)return textOf((tree as TestElement).props.children);
    return typeof tree==='string'||typeof tree==='number'?String(tree):'';
}
