export function notificationPath(value:unknown,origin:string):string|null{
    if(typeof value!=='string')return null;
    try{const url=new URL(value,origin);if(url.origin!==origin||url.pathname!=='/')return null;
        const tab=url.searchParams.get('tab'),task=url.searchParams.get('task');
        if(tab==='chats'&&!task&&url.searchParams.size===1)return '/?tab=chats';
        if(tab==='mine'&&task&&/^[\w-]{1,128}$/.test(task)&&url.searchParams.size===2)return `/?tab=mine&task=${encodeURIComponent(task)}`;
    }catch{}return null;
}
