// Shared web/native allowlist. Never accept arbitrary names or free-text properties.
export const eventDefinitions={
    discovery_opened:{funnel:'customer',step:'discovery',authority:'client'},
    search_submitted:{funnel:'customer',step:'search',authority:'client'},
    filter_changed:{funnel:'customer',step:'search',authority:'client'},
    results_received:{funnel:'customer',step:'search',authority:'client'},
    profile_viewed:{funnel:'customer',step:'profile',authority:'client'},
    task_preparation_opened:{funnel:'customer',step:'preparation',authority:'client'},
    task_preparation_copied:{funnel:'customer',step:'preparation',authority:'client'},
    sign_in:{funnel:'shared',step:'signin',authority:'server'},
    sign_in_prompt:{funnel:'shared',step:'signin',authority:'client'},
    task_publication:{funnel:'customer',step:'publication',authority:'server'},
    tasks_viewed:{funnel:'professional',step:'tasks',authority:'client'},
    task_viewed:{funnel:'professional',step:'task',authority:'client'},
    profile_setup:{funnel:'professional',step:'setup',authority:'server'},
    profile_setup_opened:{funnel:'professional',step:'setup',authority:'client'},
    bid_submission:{funnel:'professional',step:'bid',authority:'server'},
    conversation_opened:{funnel:'shared',step:'chat',authority:'client'},
    professional_selection:{funnel:'customer',step:'selection',authority:'server'},
    agreement:{funnel:'shared',step:'agreement',authority:'server'},
    completion_request:{funnel:'professional',step:'completion_request',authority:'server'},
    completion:{funnel:'shared',step:'completion',authority:'server'},
    navigation_back:{funnel:'shared',step:'navigation',authority:'client'},
} as const;
export type EventName=keyof typeof eventDefinitions;
export const outcomes=['started','succeeded','failed','cancelled','unavailable'] as const;
export type Outcome=typeof outcomes[number];
export const reasons=['validation','auth_required','forbidden','conflict','rate_limit','network_uncertain','server_error','not_available','user_cancel','back','permission_denied','no_results','expired','identity_change','retry','unknown'] as const;
export type Reason=typeof reasons[number];
export type ResultBucket='0'|'1-5'|'6-20'|'21+';
export interface AnalyticsConfig {enabled:boolean;policy_version:string;retention_days:number;consent_text:string|null}
export interface Journey {id:string;token:string;expires_at:string}
export interface EventInput {schema_version:1;event_id:string;journey_id:string;sequence:number;occurred_at:string;event:EventName;outcome:Outcome;reason?:Reason;duration_ms?:number;action_id?:string;category?:'plumbing'|'electrical'|'handyman';result_bucket?:ResultBucket}
export type EventProperties=Pick<EventInput,'reason'|'duration_ms'|'action_id'|'category'|'result_bucket'>;
export const bucket=(count:number):ResultBucket=>count===0?'0':count<=5?'1-5':count<=20?'6-20':'21+';
export function operation(path:string,method:string):EventName|null{
    const route=path.split('?')[0].replace(/^\/api/,'');
    if(method==='POST'&&route==='/tasks')return 'task_publication';
    if(method==='PATCH'&&route==='/profile')return 'profile_setup';
    if(method==='POST'&&/^\/tasks\/[\w-]+\/bids$/.test(route))return 'bid_submission';
    if(method==='POST'&&/^\/tasks\/[\w-]+\/select$/.test(route))return 'professional_selection';
    if(method==='POST'&&/^\/chats\/[\w-]+\/[\w-]+\/quotes\/[\w-]+\/accept$/.test(route))return 'agreement';
    if(method==='POST'&&/^\/tasks\/[\w-]+\/complete$/.test(route))return 'completion_request';
    if(method==='POST'&&/^\/tasks\/[\w-]+\/confirm$/.test(route))return 'completion';
    if(method==='POST'&&route==='/mobile/auth/exchange')return 'sign_in';
    return null;
}
export function failureReason(code:string,status:number):Reason{
    if(status===0)return 'network_uncertain';if(status===401)return 'auth_required';if(status===403)return 'forbidden';if(status===409)return 'conflict';if(status===429)return 'rate_limit';if(status===503&&/UNAVAILABLE|SETUP/.test(code))return 'not_available';if(status>=500)return 'server_error';if(status===400)return 'validation';return 'unknown';
}
