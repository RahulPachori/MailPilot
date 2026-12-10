/* global document,Option */
const el=id=>document.getElementById(id);
async function api(path,options){
 const r=await fetch(path,options);const data=await r.json();
 if(!r.ok)throw Error(data.error||'Request failed');return data;
}
async function init(){
 const health=await api('/api/ai/health');
 if(health.provider!=='gemini'||!health.available||!health.worker)throw Error(health.error||'Check Gemini configuration and worker at /api/ai/health, then reload.');
 const {rows}=await api('/api/mail?folder=ALL&limit=100');
 for(const m of rows)el('mail').add(new Option(m.subject||'(no subject)',m.id));
 el('analyze').disabled=!rows.length;
 el('status').textContent=rows.length?'Choose a message.':'No cached messages yet. Check /api/status, then reload.';
}
el('analyze').onclick=async()=>{
 const id=el('mail').value;
 el('analyze').disabled=true;el('result').textContent='';
 try{
 const j=await api('/api/ai/analyze',{method:'POST',headers:{'Content-Type':'application/json','X-MailPilot':'1'},body:JSON.stringify({id,cloudConsent:'gemini'})});
 el('status').textContent='Processing. Job '+j.jobId;
 for(;;){await new Promise(r=>setTimeout(r,1500));const state=await api('/api/jobs/'+j.jobId);if(state.state==='completed')break;if(state.state==='failed')throw Error(state.error || 'Analysis failed');}
 const m=await api('/api/mail/'+encodeURIComponent(id));el('status').textContent='Completed';el('result').textContent=[m.analysis?.summary,...m.items.map(i=>i.title+' — '+i.sourceQuote)].join('\n');
 }catch(e){el('status').textContent=e.message;}finally{el('analyze').disabled=false;}
};
init().catch(e=>{el('status').textContent=e.message;});
