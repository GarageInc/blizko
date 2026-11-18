import assert from 'node:assert/strict';
import {test} from 'node:test';
import {componentHarness,elements,type TestElement} from './component-harness.ts';
const config={ready:true,policyVersion:'policy-v2',texts:{processing:'Separate processing terms'}};
const field=(tree:TestElement,name:string)=>elements(tree).find(node=>node.type==='input'&&node.props.name===name)?.props;
test('processing consent starts unchecked and stale/revoked receipts never replace explicit acceptance',async()=>{
    for(const receipt of [null,{version:'policy-v1',revokedAt:null,expiresAt:'2999-01-01'},{version:'policy-v2',revokedAt:'2026-01-01',expiresAt:'2999-01-01'},{version:'policy-v2',revokedAt:null,expiresAt:'2000-01-01'}]){
        const api=async(path:string)=>path==='/legal/config'?config:{consents:receipt?[{purpose:'processing',...receipt}]:[]};
        const view=componentHarness('../components/ProcessingConsent.tsx',{'../lib/client/api':{api}});
        try{
            assert.equal(field(view.render({lang:'ru'}),'processingGate')?.value,'unavailable');
            await new Promise(setImmediate);
            const tree=view.render({lang:'ru'}),checkbox=field(tree,'processingConsent');
            assert.equal(field(tree,'processingGate')?.value,'ready');
            assert.equal(checkbox?.required,true);assert.equal(checkbox?.checked,undefined);assert.equal(checkbox?.defaultChecked,undefined);
        }finally{view.unmount();}
    }
});
test('valid processing receipt avoids repeat consent; unavailable configuration blocks preparation',async()=>{
    for(const ready of [true,false]){
        const api=async(path:string)=>path==='/legal/config'?{...config,ready}:{consents:[{purpose:'processing',version:'policy-v2',revokedAt:null,expiresAt:'2999-01-01'}]};
        const view=componentHarness('../components/ProcessingConsent.tsx',{'../lib/client/api':{api}});
        try{view.render({lang:'en'});await new Promise(setImmediate);const tree=view.render({lang:'en'});assert.equal(field(tree,'processingConsent'),undefined);assert.equal(field(tree,'processingGate')?.value,ready?'ready':'unavailable');}finally{view.unmount();}
    }
});
