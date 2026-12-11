(() => {
  const form=document.getElementById('portalSmsForm'), check=document.getElementById('portalSmsCheck');
  const links=[...document.querySelectorAll('.portalSmsEntry')];
  const mode=new URLSearchParams(location.search).get('text');
  const pilot=mode==='pilot';
  const active=!!form&&(mode==='1'||pilot)&&!location.hash;
  if(!active&&!links.length)return;
  const notice=document.getElementById('portalSmsNotice');
  const unavailable='Text-message sign-in is not available right now. Use your booking email or call the workshop.';
  const api=async(action,body={})=>{
    const response=await fetch('/api/job-progress',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000),body:JSON.stringify({action,...body})});
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Please try again.');
    return data;
  };
  if(active){
    document.getElementById('portalSmsPanel').hidden=false;
    document.body.classList.add('portal-locked');
  }
  if(active&&pilot){
    form.hidden=false;
    document.getElementById('portalSmsPilotRow').hidden=false;
    const key=document.getElementById('portalSmsPilotKey');
    key.disabled=false;key.required=true;
  }
  if(!pilot)api('portal-sms-config').then(({enabled})=>{
    for(const link of links)link.hidden=!enabled;
    if(active){form.hidden=!enabled;if(!enabled)notice.textContent=unavailable;}
  }).catch(()=>{if(active)notice.textContent=unavailable;});
  if(!active)return;
  let challenge='',pilotKey='';
  const code=document.getElementById('portalSmsCode');
  function onSubmit(node,run){
    node.addEventListener('submit',async event=>{
      event.preventDefault();
      if(node.hidden)return;
      const submit=node.querySelector('[type=submit]');
      if(submit.disabled)return;
      submit.disabled=true;
      try{await run(new FormData(node));}
      catch(error){notice.textContent=error.name==='TimeoutError'?'The request timed out. Check your messages before trying again.':error.message;}
      finally{submit.disabled=false;}
    });
  }
  onSubmit(form,async values=>{
    pilotKey=pilot?String(values.get('pilotKey')||''):'';
    const result=await api('portal-sms-start',{registration:values.get('registration'),phone:values.get('phone'),consent:'booking-sms-v1',...(pilot?{pilot:true,pilotKey}:{})});
    challenge=result.challenge;
    form.hidden=true;check.hidden=false;code.value='';
    notice.textContent='If those details match a current booking, we’ll text you a six-digit code.';
    code.focus();
  });
  onSubmit(check,async values=>{
    const result=await api('portal-sms-check',{challenge,code:values.get('code'),...(pilot?{pilot:true,pilotKey}:{})});
    location.replace('/app/home?browser=1#'+result.token);
  });
  document.getElementById('portalSmsRestart').addEventListener('click',()=>{
    challenge='';check.hidden=true;form.hidden=false;notice.textContent='';form.querySelector('[name=registration]').focus();
  });
})();
