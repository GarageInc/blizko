import assert from 'node:assert/strict';
import {test} from 'node:test';
import {componentHarness,elements,textOf} from './component-harness.ts';
import {dictionaries} from '../lib/client/i18n.ts';
import {experienceWords} from '../lib/client/experience-text.ts';
test('guest preparation copies locally and never sends draft content or starts authentication',async()=>{
    const calls:string[]=[],copied:string[]=[];let auth=0;
    const api=async(path:string)=>{calls.push(path);return {ready:false};};
    const props={lang:'ru',draft:{title:'Private task title',description:'Private work details',preferredTime:'Tomorrow'},onChange(){},onSignIn(){auth++;},signInAvailable:true};
    const view=componentHarness('../components/TaskPreparation.tsx',{'../lib/client/api':{api},'../lib/client/i18n':{dictionaries},'../lib/client/experience-text':{experienceWords}},{navigator:{clipboard:{writeText:async(text:string)=>{copied.push(text);}}}});
    try{
        view.render(props);await new Promise(setImmediate);let tree=view.render(props);
        assert.equal(auth,0);assert.ok(textOf(tree).includes(experienceWords.ru.launch));
        const button=elements(tree).find(node=>node.type==='button'&&textOf(node)===experienceWords.ru.copy)!;
        (button.props.onClick as ()=>void)();await new Promise(setImmediate);tree=view.render(props);
        assert.equal(copied.length,1);assert.ok(copied[0].includes(props.draft.description));assert.ok(textOf(tree).includes(experienceWords.ru.copied));
        assert.deepEqual(calls,['/legal/config']);assert.equal(auth,0);
    }finally{view.unmount();}
});
test('unavailable clipboard leaves selectable text and sign-in remains an explicit action',async()=>{
    let auth=0;const api=async()=>({ready:true}),props={lang:'en',draft:{title:'Work title'},onChange(){},onSignIn(){auth++;},signInAvailable:true};
    const view=componentHarness('../components/TaskPreparation.tsx',{'../lib/client/api':{api},'../lib/client/i18n':{dictionaries},'../lib/client/experience-text':{experienceWords}},{navigator:{}});
    try{
        view.render(props);await new Promise(setImmediate);let tree=view.render(props);
        (elements(tree).find(node=>node.type==='button'&&textOf(node)===experienceWords.en.copy)!.props.onClick as ()=>void)();tree=view.render(props);
        assert.ok(textOf(tree).includes(experienceWords.en.copyFailed));assert.equal(auth,0);
        assert.ok(elements(tree).some(node=>node.type==='textarea'&&node.props.readOnly&&node.props.value==='Work title'));
        (elements(tree).find(node=>node.type==='button'&&textOf(node)===experienceWords.en.continue)!.props.onClick as ()=>void)();assert.equal(auth,1);
    }finally{view.unmount();}
});
