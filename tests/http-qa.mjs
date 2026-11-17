// Only synthetic local data. Never enables readiness or changes server configuration.
export async function localQaConsent(origin){
 const url=new URL(origin);if(url.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw new Error('HTTP loopback development origin required');
 const [providersResponse,configResponse]=await Promise.all([fetch(`${origin}/api/auth/providers`,{redirect:'error'}),fetch(`${origin}/api/legal/config`,{redirect:'error'})]);
 const providers=await providersResponse.json(),config=await configResponse.json();
 if(!providersResponse.ok||!providers.demoAvailable)throw new Error('Local HTTP QA requires development-only test login; do not enable production test authentication. See tests/README-http.md.');
 if(!configResponse.ok||!config.ready||!config.policyVersion)throw new Error('Local HTTP QA legal config is unavailable. Use an isolated BLIZKO_PREVIEW_STATE_DIR and disposable .dev.vars described in tests/README-http.md; do not alter production readiness.');
 return {processingConsent:true,processingVersion:config.policyVersion,publicationConsent:true,publicationVersion:config.policyVersion};
}
