import {ApiError} from './core.ts';
export interface LegalConfig {operatorName:string;operatorAddress:string;contactEmail:string;operatorTaxId:string;policyVersion:string;origin:string}
export function legalReadiness(env:Cloudflare.Env){
    const value=env as unknown as Record<string,string|undefined>;
    const config:LegalConfig={operatorName:value.LEGAL_OPERATOR_NAME?.trim()||'',operatorAddress:value.LEGAL_OPERATOR_ADDRESS?.trim()||'',contactEmail:value.LEGAL_CONTACT_EMAIL?.trim()||'',operatorTaxId:value.LEGAL_OPERATOR_TAX_ID?.trim()||'',policyVersion:value.LEGAL_POLICY_VERSION?.trim()||'',origin:value.APP_ORIGIN?.replace(/\/$/,'')||''};
    let secure=false;try{const url=new URL(config.origin);secure=url.protocol==='https:'&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash;}catch{}
    const ready=value.LEGAL_READY==='true'&&value.DATA_REGION==='RU'&&secure&&Boolean(config.operatorName&&config.operatorAddress&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.contactEmail)&&/^[\w.-]{1,64}$/.test(config.policyVersion));
    return {...config,ready};
}
export function requireLegalReady(env:Cloudflare.Env):LegalConfig {const value=legalReadiness(env);if(!value.ready)throw new ApiError('LEGAL_SETUP_REQUIRED',503);return value;}
export function consentText(config:LegalConfig,purpose:'processing'|'publication'|'import'){
    const intro=`Оператор: ${config.operatorName}. Адрес: ${config.operatorAddress}. Контакт: ${config.contactEmail}. Версия: ${config.policyVersion}.`;
    if(purpose==='processing')return `${intro} Отдельно соглашаюсь на обработку указанных мной данных анкеты и заданий для их подготовки, хранения, редактирования и предоставления функций сервиса. Не даёт согласия на рекламу или общедоступную публикацию. Отзыв доступен через настройки и контакт оператора. Срок обработки до отзыва или достижения цели, с учётом законных оснований дальнейшего хранения.`;
    if(purpose==='import')return `${intro} Прошу подготовить приватный черновик моей профессиональной анкеты из предоставленного мной файла. Подтверждаю, что данные относятся ко мне и я имею необходимые права на предоставленный текст. Импорт не включает чужие фотографии, контакты, отзывы и оценки. Черновик хранится до 30 дней и не публикуется автоматически.`;
    return `${intro} Отдельно разрешаю распространение через публичные страницы Близко, sitemap и поисковые фиды следующих данных: выбранные публичное имя, описание, город, фото, отдельно выбранные фотографии портфолио, опыт, идентификатор анкеты; категория, начальная цена и актуальность приёма заказов; агрегированные оценки, число отзывов и завершённых заказов. Точный адрес, переписка и приватные тексты отзывов не разрешены к публикации. Не устанавливаю дополнительных условий и запретов в отношении перечисленных разрешённых полей. При необходимости ограничений могу отказаться от публикации и обратиться к оператору. Разрешение действует один год либо до отзыва. Отзыв прекращает доступ на сайте, однако обновление копий в поисковиках зависит от их повторного обхода.`;
}
export function requireConsent(input:Record<string,unknown>,config:LegalConfig,purpose:'processing'|'publication'|'import'){
    if(input[`${purpose}Consent`]!==true||input[`${purpose}Version`]!==config.policyVersion)throw new ApiError('CONSENT_REQUIRED',400);
}
export function consentStatement(db:D1Database,userId:string,config:LegalConfig,purpose:'processing'|'publication'|'import',scope:unknown){
    const id=crypto.randomUUID(),createdAt=new Date().toISOString(),expiresAt=new Date(Date.now()+365*86400_000).toISOString();
    return {id,statement:db.prepare('INSERT INTO consent_receipts(id,user_id,purpose,version,consent_text,scope,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)').bind(id,userId,purpose,config.policyVersion,consentText(config,purpose),JSON.stringify(scope),createdAt,expiresAt)};
}

export const processingGate="EXISTS(SELECT 1 FROM consent_receipts WHERE user_id=? AND purpose='processing' AND version=? AND revoked_at IS NULL AND expires_at>?)";
export async function processingReceipt(db:D1Database,env:Cloudflare.Env,userId:string,input:Record<string,unknown>){
    const config=requireLegalReady(env),now=new Date().toISOString();
    const current=await db.prepare(`SELECT 1 WHERE ${processingGate}`).bind(userId,config.policyVersion,now).first();
    const accepted=input.processingConsent===true&&input.processingVersion===config.policyVersion;
    if(!current&&!accepted)throw new ApiError('CONSENT_REQUIRED');
    return {version:config.policyVersion,now,statement:db.prepare(`INSERT INTO consent_receipts(id,user_id,purpose,version,consent_text,scope,created_at,expires_at) SELECT ?,?,'processing',?,?,?,?,? WHERE ?=1 AND NOT ${processingGate}`).bind(crypto.randomUUID(),userId,config.policyVersion,consentText(config,'processing'),JSON.stringify({accountService:true}),now,new Date(Date.now()+365*86400_000).toISOString(),accepted?1:0,userId,config.policyVersion,now)};
}
