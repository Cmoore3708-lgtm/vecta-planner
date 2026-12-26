(function(root){
  'use strict';

  function statusKey(request){return String(request&&request.status||'awaiting_review').trim().toLowerCase()}
  function isInboxRequest(request){var status=statusKey(request);return status!=='booked'&&status!=='deleted'&&status!=='cancelled'}
  function requestIdFromJob(job){
    var direct=String(job&&job.website_request_id||'').trim();
    if(direct)return direct;
    var match=String(job&&job.customer_note||'').match(/Website request ID:\s*([^|]+?)(?:\s*\|\||$)/i);
    return match?String(match[1]||'').trim():'';
  }
  function requestMatchesJob(request,job,dependencies){
    if(!request||!job)return false;
    var deps=dependencies||{},normalise=typeof deps.normaliseRegistration==='function'?deps.normaliseRegistration:function(value){return String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'')};
    var linked=requestIdFromJob(job);
    if(linked&&String(request.id)===linked)return true;
    if(request.job_id&&String(request.job_id)===String(job.id))return true;
    if(typeof deps.isWebsiteJob==='function'&&!deps.isWebsiteJob(job))return false;
    var requestReg=normalise(request.registration||''),jobReg=normalise(job.registration||'');
    var requestName=String(request.customer_name||'').trim().toLowerCase(),jobName=String(job.customer_name||'').trim().toLowerCase();
    var requestWork=String(request.work_required||'').trim(),jobWork=String(job.work_required||'').trim();
    var sameReg=!!requestReg&&requestReg===jobReg,sameName=!!requestName&&requestName===jobName,sameWork=!!requestWork&&requestWork===jobWork;
    return (sameReg&&sameName)||(sameReg&&sameWork)||(sameName&&sameWork);
  }

  var sparkPlugChoices={
    'Customer requests replacement.':'Spark plugs: Yes please, change them.',
    'Check the manufacturer’s guidance; replace if due. If service history is unclear, contact the customer first.':'Spark plugs: Check first — replace if due. If service history is unclear, contact the customer first.'
  };
  function isSparkPlugInstruction(line){return Object.values(sparkPlugChoices).includes(line.trim())}
  // Match only the generated conditional brake-fluid line. Keep unrelated
  // work and notes (including the following line) exactly as written.
  const legacyBrakeFluidLine=/^([ \t]*Brake fluid — Test moisture; replace only if above (\d+(?:\.\d+)?)%\. Estimated £[\d,]+(?:\.\d{2})? including VAT)(?: only if replaced\.(?: If the tester cannot determine whether the reading is above \2%, contact the customer before replacing\.)?)([ \t]*)$/i;
  function customerBrakeFluidWork(work){
    return String(work||'').split(/(\r?\n)/).map(line=>line.replace(legacyBrakeFluidLine,'$1.$3')).join('');
  }
  function preserveBrakeFluidInstruction(work,savedWork){
    const originalLines=new Map(String(savedWork||'').split(/\r?\n/).filter(line=>legacyBrakeFluidLine.test(line)).map(line=>[customerBrakeFluidWork(line).trim(),line.trim()]));
    return String(work||'').split(/(\r?\n)/).map(line=>originalLines.has(line.trim())?line.replace(line.trim(),()=>originalLines.get(line.trim())):line).join('');
  }
  function bookingWorkDescription(work){
    // Retain quote details separately from the instructions, including on jobs
    // created before choices appeared in the editable job description.
    work=String(work||'').replace(/^Current mileage unknown\. Check mileage on arrival and carry out the selected (?:VECTA )?service package\. Discuss additional items separately\.(?=\s|$)/gm,'Current mileage unknown.');
    var blocks=work.split(/\r?\n[ \t]*\r?\n/),kept=[],instructions=[],insertAt=-1;
    for(var block of blocks){
      var lines=block.split(/\r?\n/),heading=lines[0].trim(),instruction='';
      if(/^Mini valet · £30 including VAT: snow-foam pressure wash, hoover inside, (?:Dashboard & Media|dash &) screens cleaned\.$/i.test(heading)){
        instruction='Mini Valet';
        lines.shift();
      }else if(/^Optional service item\s*[—–-]\s*Spark plugs$/i.test(heading)&&Object.hasOwn(sparkPlugChoices,(lines[1]||'').trim())){
        instruction=sparkPlugChoices[lines[1].trim()];
        lines.splice(0,2);
      }
      if(insertAt<0&&(instruction||/^(?:Service (?:guide price|price agreed)|Booking guide total):/i.test(heading)))insertAt=kept.length;
      if(instruction&&!instructions.includes(instruction))instructions.push(instruction);
      if(lines.length)kept.push(instruction?lines.join('\n'):block);
    }
    if(!instructions.length)return work;
    var existing=kept.join('\n').split(/\r?\n/).map(function(line){return line.trim().toLowerCase()});
    var added=instructions.filter(function(line){return !existing.includes(line.toLowerCase())});
    if(added.length)kept.splice(insertAt,0,added.join('\n'));
    return kept.join('\n\n');
  }

  // Only shorten text produced by a known service template or booking quote.
  function serviceCardDescription(raw,types,mechanic,fuel){
    var labels=String(types||'').split(/\s*(?:\|\||,)\s*/);
    var service=labels.find(function(label){return /^(?:Interim Service|Full Service|Oil & Filter Change)$/i.test(label)});
    if(!service)return null;
    service=/^Full/i.test(service)?'Full Service':'Interim Service';
    var ev=root.isBatteryElectricFuel?.(fuel)??/^(?:electric|electricity|bev)$/i.test(String(fuel||'').trim());
    var work=String(raw||''),fullPreset='Full Service - annual comprehensive service including Engine oil, oil filter, cabin filter. Full health check and detailed report. Service book stamped';
    var interimPreset='Interim Service - engine oil & filter change with basic fluid checks / top-ups. Recommended every 6 months or 6,000 miles.';
    var blocks=bookingWorkDescription(mechanic?work:customerBrakeFluidWork(work)).split(/\r?\n[ \t]*\r?\n/);
    var hasQuote=blocks.some(function(block){return /^Service (?:guide price|price agreed): £/i.test(block)});
    const oldList=ev&&work.split(/\r?\n/).some(line=>/^(?:Engine oil|Oil filter)$/i.test(line.trim()));
    if(!oldList&&!hasQuote&&!work.split(/\r?\n/).some(function(line){return line===fullPreset||line===interimPreset})&&!blocks.some(function(block){return /^Booking guide total: £/i.test(block)}))return null;
    var result=[],hasService=false;
    for(var block of blocks){
      var quote=/^Service (?:guide price|price agreed): £/i.test(block);
      for(var line of block.split(/\r?\n/)){
        if(!line.trim())continue;
        if(line===fullPreset||line===interimPreset){
          result.push(...(line===fullPreset?['Full Service','Oil Filter','Air Filter','Cabin Filter']:['Interim Service','Oil Filter']));
          hasService=true;continue;
        }
        if(line.split(/,\s*/).every(function(type){return /^(?:Full Service|Interim Service|Oil & Filter Change|MOT)$/i.test(type)})&&/service|filter/i.test(line)){
          result.push(service);
          if(/\bMOT\b/i.test(line)&&!work.includes('MOT + Service offer:'))result.push('MOT');
          hasService=true;continue;
        }
        if(/^(?:NEVOS vehicle: NO|Current mileage unknown\.)$/i.test(line)||/^Booking guide total: £[\d,.]+ (?:estimated )?including VAT\.$/i.test(line))continue;
        if(/^Booking guide total: £/i.test(block)&&line==='Guide price based on engine size.')continue;
        if(quote){
          if(!hasService){result.push(service);hasService=true}
          if(/^(?:Service (?:guide price|price agreed): £|Guide price — includes estimated parts costs\.|Quote: .* · Policy: |Oil specification: GSF vehicle-applied oil recommendation\.?$)/i.test(line))continue;
          var oil=line.match(/^(.*?)\s*\[[^\]]+\] · Required ([\d.]+)L(?:; charged [\d.]+L)?$/i);
          if(oil){
            var grade=oil[1].match(/\b\d{1,2}W\s*[-–]?\s*\d{2}\b/i);
            result.push('Engine oil: '+(grade?grade[0].replace(/W\s*[-–]?\s*/i,'W-'):oil[1]),'Required '+oil[2]+'L');continue;
          }
          var part=line.match(/^(.*?)\s*\[[^\]]+\]\s*×\s*([\d.]+)$/);
          if(part){
            var filter=part[1].match(/\b(?:Oil|Air|Cabin|Pollen|Fuel) Filter\b.*/i);
            result.push((filter?filter[0]:part[1])+(Number(part[2])===1?'':' × '+part[2]));continue;
          }
        }
        if(mechanic&&/^MOT \+ Service offer: £5 discount\./i.test(line)){result.push(line.includes('Car clean included.')?'MOT · Car clean included.':'MOT');continue}
        result.push(line);
      }
    }
    if(!hasService)result.unshift(service);
    if(!hasQuote&&blocks.some(function(block){return /^Booking guide total: £/i.test(block)})){
      var standard=service==='Full Service'?['Oil Filter','Air Filter','Cabin Filter']:['Oil Filter'];
      var missing=standard.filter(function(filter){return !result.some(function(line){return line.toLowerCase().startsWith(filter.toLowerCase())})});
      result.splice(result.indexOf(service)+1,0,...missing);
    }
    if(ev)return result.filter(line=>!/^(?:engine oil(?:: .+)?|oil filter|air filter|required [\d.]+l)$/i.test(line.trim())).map(line=>line===service?'EV '+service:line).join('\n');
    if(!result.some(function(line){return /^Engine oil(?:\b|:)/i.test(line.trim())}))result.splice(result.indexOf(service)+1,0,'Engine oil');
    return mechanic?mechanicWorkLines(result.join('\n')):result.join('\n');
  }

  // The generated quote is evidence for parts and invoicing, not workshop
  // instructions. Show a concise editable view without rewriting saved jobs
  // on open, or removing the hidden quote metadata when an instruction changes.
  function quotedServiceEditor(raw){
    const source=String(raw||''),lines=source.split(/\r?\n/),entries=[],metadata=[];
    const price=/^Service (?:guide price|price agreed): £[\d,.]+(?: estimated)? including VAT\.$/i;
    const guide=/^Guide price — includes estimated parts costs\.$/i;
    const reference=/^Quote: \S+ · Policy: \S+$/i;
    const supplier=/^Oil specification: GSF vehicle-applied oil recommendation\.?$/i;
    const start=lines.findIndex((line,i)=>price.test(line.trim())&&reference.test((lines[i+(guide.test((lines[i+1]||'').trim())?2:1)]||'').trim()));
    if(start<0)return null;
    let inQuote=false;
    for(let i=0;i<lines.length;i++){
      const original=lines[i],line=original.trim();
      if(i===start)inQuote=true;
      else if(!line)inQuote=false;
      if(inQuote&&(i===start||guide.test(line)||reference.test(line)||supplier.test(line))){metadata.push(original);continue;}
      if(/^(?:NEVOS vehicle: NO|Current mileage unknown\.(?: Check mileage on arrival and carry out the selected (?:VECTA )?service package\. Discuss additional items separately\.)?)$/i.test(line))continue;
      if(/^(?:Full Service|Interim Service|Oil & Filter Change)$/i.test(line)){
        const previous=entries.at(-1)?.text?.trim()||'';
        if(previous.toLowerCase()===line.toLowerCase()||previous.toLowerCase().startsWith(line.toLowerCase()+','))continue;
      }
      let text=original,quoteLine=false;
      if(inQuote){
        const oil=line.match(/^(.*?)\s*\[[^\]]+\] · Required ([\d.]+)L(?:; charged [\d.]+L)?$/i);
        const part=line.match(/^(.*?)\s*\[[^\]]+\]\s*×\s*([\d.]+)$/);
        quoteLine=!!(oil||part||/^Oil specification: /i.test(line)||/ · Confirm grade and fill before fitting$/i.test(line));
        if(oil){
          const grade=oil[1].match(/\b\d{1,2}W\s*[-–]?\s*\d{2}\b/i);
          text='Engine oil: '+(grade?grade[0].replace(/W\s*[-–]?\s*/i,'W-'):oil[1])+' · '+oil[2]+' L required';
        }else if(part){
          const filter=part[1].match(/\b(?:Oil|Air|Cabin|Pollen|Fuel) Filter\b.*/i);
          text=(filter?filter[0]:part[1])+(Number(part[2])===1?'':' × '+part[2]);
        }
      }
      text=customerBrakeFluidWork(text);
      if(text.trim()||entries.at(-1)?.text.trim())entries.push({text,original,quoteLine});
    }
    if(entries.at(-1)?.text.trim()==='')entries.pop();
    removeRepeatedServiceItems(entries);
    return {source,entries,metadata,text:entries.map(row=>row.text).join('\n')};
  }


  // Where fitting details already name an item, omit only the corresponding
  // bare token from a service checklist. Instructions and qualifications stay.
  function removeRepeatedServiceItems(entries){
    const itemKinds=[
      [/^(?:engine )?oil$/i,/^Engine oil:\s*\S/i],
      [/^oil filter$/i,/^Oil Filter\b/i],
      [/^air filter$/i,/^Air Filter\b/i],
      [/^(?:cabin|pollen) filter$/i,/^(?:Cabin|Pollen) Filter\b/i],
      [/^fuel filter$/i,/^Fuel Filter\b/i]
    ];
    const covered=itemKinds.map(([label,detail])=>entries.some(row=>row.quoteLine&&detail.test(row.text)));
    for(const row of entries){
      const text=row.text.trim();
      const list=text.match(/^(Full Service|Interim Service|Oil & Filter Change),\s*(.+)$/i);
      if(!list||row.quoteLine)continue;
      const tokens=list[2].split(',').map(token=>token.trim());
      const removable=token=>{
        const key=token.replace(/\.$/,'');
        if(/^(?:engine )?oil (?:&|and) (?:oil )?filter$/i.test(key))return covered[0]&&covered[1];
        return itemKinds.some(([label],i)=>covered[i]&&label.test(key));
      };
      const kept=tokens.filter(token=>!removable(token));
      if(kept.length!==tokens.length)row.text=[list[1],...kept].join(', ');
    }
  }

  function websiteRequestWorkDisplay(request){
    const raw=String(request.work_required||''),types=Array.isArray(request.job_types)?request.job_types:[];
    const quote=quotedServiceEditor(raw);
    if(!quote)return {types:types.length?types.join(', '):String(request.job_types||''),work:raw};
    const serviceTypes=types.filter(type=>/^(?:Full Service|Interim Service|Oil & Filter Change)$/i.test(type));
    if(serviceTypes.length===0)return {types:types.join(', '),work:quote.text};
    const full=serviceTypes.some(type=>/^Full Service$/i.test(type)), heading=full?'Full Service':'Interim Service';
    const matching=full?/^Full Service(?:,\s*|\.?$)/i:/^(?:Interim Service|Oil & Filter Change)(?:,\s*|\.?$)/i;
    const work=quote.text.split('\n').map(line=>{
      if(!matching.test(line.trim()))return line;
      return line.trim().replace(matching,'').replace(/^[a-z]/,letter=>letter.toUpperCase());
    }).join('\n').replace(/\n{3,}/g,'\n\n').trim();
    return {types:[heading,...types.filter(type=>!serviceTypes.includes(type)&&(!work||!/^Other$/i.test(type)))].join(', '),work};
  }

  function saveQuotedServiceEditor(editor,savedWork){
    const encoded=editor.getAttribute?.('data-service-quote-source');
    if(!encoded)return preserveBrakeFluidInstruction(editor.value,savedWork);
    const view=quotedServiceEditor(decodeURIComponent(encoded));
    if(!view)return preserveBrakeFluidInstruction(editor.value,savedWork);
    if(editor.value===view.text)return view.source;
    const available=new Map();
    for(const row of view.entries){
      if(!available.has(row.text))available.set(row.text,[]);
      available.get(row.text).push(row);
    }
    const edited=String(editor.value||'').split(/\r?\n/).map(line=>({line,match:available.get(line)?.shift()}));
    const quote=[...view.metadata,...edited.filter(row=>row.match?.quoteLine).map(row=>row.match.original)];
    const output=[];
    let restored=false;
    for(const {line,match} of edited){
      if(match?.quoteLine){
        if(!restored){output.push('',...quote,'');restored=true;}
      }else output.push(match?.original??line);
    }
    if(!restored)output.push('',...quote);
    return output.join('\n').replace(/\n{3,}/g,'\n\n').trim();
  }

  function jobDescriptionSection(j,mechanicWork,website,dashboardTitleEditorHtml,jobPartsRangeWorkHtml,esc){
    var compactServiceWork=serviceCardDescription(j.work_required,j.job_type,!!mechanicWork,j.fuel_type);
    var quotedEditor=!mechanicWork&&quotedServiceEditor(j.work_required);
    var compactOwner=!mechanicWork&&!quotedEditor&&compactServiceWork!==null;
    var ordinaryWork=compactServiceWork??(mechanicWork?mechanicWork.editor:(website?bookingWorkDescription(j.work_required||''):(j.work_required||'')));
    if(!mechanicWork)ordinaryWork=customerBrakeFluidWork(ordinaryWork);
    var editor='<textarea id="job_work_required" aria-label="Job description — Readable by customer"'+(mechanicWork?' readonly':'')+(compactOwner?' data-full-service-editor':'')+' required>'+esc(compactOwner?customerBrakeFluidWork(j.work_required):ordinaryWork)+'</textarea>';
    if(quotedEditor)editor='<textarea id="job_work_required" aria-label="Job description — Readable by customer" data-service-quote-source="'+esc(encodeURIComponent(quotedEditor.source))+'" rows="6" required>'+esc(quotedEditor.text)+'</textarea>';
    if(compactOwner)editor='<textarea data-service-description-summary aria-label="Service summary. Tap to edit the full description." rows="6" readonly>'+esc(compactServiceWork)+'</textarea><details data-full-service-description><summary>Edit full description</summary>'+editor+'</details>';
    return '<section class="jobFormSection jobWorkSection"><div class="jobFormSectionHead"><span class="jobSectionNumber">2</span><div><h3>Job description <span class="customerReadableLabel">Readable by customer</span></h3><p>'+ (mechanicWork?'Read only — use Workshop notes.':'Saved changes appear on the customer\'s progress screen.') +'</p></div></div><div class="formGrid jobFormGrid jobSectionGrid">'+(mechanicWork?'':dashboardTitleEditorHtml(j))+'<div class="field wide">'+editor+'</div></div>'+(compactServiceWork==null&&mechanicWork&&mechanicWork.details?'<div class="mechanicJobDescription">'+esc(mechanicWork.details)+'</div>':'')+jobPartsRangeWorkHtml(j)+'</section>';
  }

  function refreshServiceDescriptionSummary(editor,types){
    var summary=editor?.closest?.('.field')?.querySelector('[data-service-description-summary]');
    if(summary)summary.value=serviceCardDescription(editor.value,types,false,editor.closest('#jobModal')?.querySelector('#job_fuel_type')?.value)??editor.value;
  }

  // Keep the visual summary in step with manual and preset edits. It has no
  // save ID, so only the full description enters pricing and the job save.
  var editorDocument=root.document;
  if(editorDocument?.addEventListener){
    function openDescriptionFromSummary(event){
      var preview=event.target?.closest?.('[data-service-description-summary]');
      if(!preview)return;
      var details=preview.closest('.field')?.querySelector('[data-full-service-description]');
      var editor=details?.querySelector('[data-full-service-editor]');
      if(!editor||editor.readOnly)return;
      event.preventDefault();
      details.open=true;
      editor.focus();
    }
    editorDocument.addEventListener('keydown',function(event){
      if(event.key==='Enter'||event.key===' ')openDescriptionFromSummary(event);
    });
    editorDocument.addEventListener('click',openDescriptionFromSummary);
    editorDocument.addEventListener('input',function(event){
      if(event.target?.hasAttribute?.('data-full-service-editor'))refreshServiceDescriptionSummary(event.target,editorDocument.getElementById('job_job_type')?.value);
    });
    editorDocument.addEventListener('change',function(event){
      if(event.target?.id!=='job_fuel_type'||!root.isBatteryElectricFuel?.(root.jobEditorFuel?.()))return;
      var field=editorDocument.getElementById('job_work_required'),types=editorDocument.getElementById('job_job_type')?.value;
      if(!field||field.readOnly)return;
      // Convert only the exact generated block, not manually entered notes.
      for(const name of String(types||'').split(/\s*\|\|\s*/)){
        if(!/^(?:Full|Interim) Service$/i.test(name))continue;
        const workBlock=event.detail;
        if(typeof workBlock!=='function')continue;
        const old=workBlock(name,''),next=workBlock(name,root.jobEditorFuel());
        if(old&&next&&old!==next)field.value=field.value.split('\n'+old+'\n').join('\n'+next+'\n');
        if(old&&next&&field.value===old)field.value=next;
        else if(old&&next&&field.value.endsWith('\n'+old))field.value=field.value.slice(0,-old.length)+next;
        else if(old&&next&&field.value.startsWith(old+'\n'))field.value=next+field.value.slice(old.length);
      }
      for(const row of editorDocument.querySelectorAll('#jobPartsEditor [data-preset-part]')){
        const part=row.querySelector('[data-part-description]'),cost=row.querySelector('[data-part-cost-price]');
        if(/^(?:Engine oil|Oil filter|Air filter)$/i.test(row.dataset.presetPart)&&part?.value===row.dataset.partDisplayDescription&&!cost?.value&&!row.querySelector('[data-part-ordered-edit]')?.checked&&!row.querySelector('[data-part-arrived-edit]')?.checked)row.remove();
      }
      refreshServiceDescriptionSummary(field,types);
    });
    editorDocument.addEventListener('vecta-service-type',function(event){
      var field=editorDocument.getElementById('job_work_required');
      if(field?.hasAttribute('data-full-service-editor'))queueMicrotask(function(){refreshServiceDescriptionSummary(field,event.target.value)});
    },true);
    editorDocument.addEventListener('click',function(event){
      // If the editor was collapsed after clearing it, reveal the field before
      // the existing validation asks the office to fill it in.
      if(!event.target?.closest?.('#saveJob,#saveJobMobile,#createQuote,#convertQuote,#markReady,#markComplete,#markCompleteEmail'))return;
      var field=editorDocument.getElementById('job_work_required');
      if(field?.hasAttribute('data-full-service-editor')&&!field.value.trim())field.closest('details').open=true;
    },true);
  }

  function bookingCustomerNotes(work){
    // The booking app appends its supplier snapshot after the customer's work.
    // Older job cards cached the same snapshot with every newline flattened.
    var notes=String(work||'').split(/(?:^|\s)(?:Service (?:guide price|price agreed)|Booking guide total):\s*£[\d,.]+ (?:estimated )?including VAT\./i,1)[0];
    return notes.replace(/^Current mileage unknown\.(?: Check mileage on arrival and carry out the selected (?:VECTA )?service package\. Discuss additional items separately\.)?(?=\s|$)/,'').trim();
  }

  var partsChoices={budget:'budget',mid_range:'mid range',oem:'OEM'};
  var repairChoices={change_parts:'Change the parts',book_later:'Put the car back together, I’ll book it back in later.'};
  function validCustomerPreferences(value){
    return !!value&&value.version===1&&typeof value.parts==='string'&&Object.hasOwn(partsChoices,value.parts)&&typeof value.serious_repairs==='string'&&Object.hasOwn(repairChoices,value.serious_repairs);
  }
  // Capture the customer's inspection preference, not repair authorisation.
  // The full list and MOT date prevent an answer following a different set of findings.
  const advisoryRegistration=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  function advisoryDate(value){
    const raw=typeof value==='string'?value.slice(0,10).replace(/\./g,'-'):'';
    if(!/^\d{4}-\d{2}-\d{2}$/.test(raw))return '';
    const date=new Date(raw+'T12:00:00Z');
    return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===raw?raw:'';
  }
  function advisoryLines(value){
    if(!Array.isArray(value)||!value.length||value.length>100||value.some(line=>typeof line!=='string'||line.length>2000))return null;
    const lines=value.map(line=>line.trim().replace(/\s+/g,' '));
    return lines.every(Boolean)&&lines.join('; ').length<=10000?lines:null;
  }
  function bookingMotAdvisoryChoice(body){
    const registration=advisoryRegistration(body?.registration),answer=body?.inspect_mot_advisories,lines=advisoryLines(body?.mot_advisories);
    if(!/^[A-Z0-9]{2,8}$/.test(registration)||!['yes','no'].includes(answer)||!lines)return null;
    return {answer,registration,test_date:advisoryDate(body.last_mot_date),advisories:[...lines].sort()};
  }
  function matchingMotAdvisoryChoice(choice,registration,date,lines){
    const saved=advisoryLines(choice?.advisories),current=advisoryLines(lines),motDate=advisoryDate(date);
    if(!saved||!current||!motDate||motDate!==advisoryDate(choice.test_date)||advisoryRegistration(registration)!==choice.registration)return '';
    return JSON.stringify([...saved].sort())===JSON.stringify([...current].sort())&&['yes','no'].includes(choice.answer)?choice.answer:'';
  }

  function customerPreferences(record){
    var portal=String(record&&record.customer_note||'').match(/\[\[VECTA_PORTAL_PREFERENCES:([^\]]+)\]\]/);
    try{var choice=JSON.parse(portal&&portal[1]);if(validCustomerPreferences(choice))return choice;}catch(e){}

    return bookingPreferences(record);
  }
  function bookingPreferences(record){
    if(validCustomerPreferences(record&&record.customer_preferences))return record.customer_preferences;
    // Read the server-created snapshot at the end of the note. A later edit to
    // the job description must not erase the customer's original instructions.
    var matches=Array.from(String(record&&record.customer_note||'').matchAll(/\[\[VECTA_WEB_DETAILS:([^\]]+)\]\]/g));
    try{var details=JSON.parse(decodeURIComponent(matches[matches.length-1][1]));return validCustomerPreferences(details.customer_preferences)?details.customer_preferences:null;}catch(e){return null;}
  }
  function customerPreferenceLines(record){
    var value=customerPreferences(record);if(!value)return [];
    return ['Customer would like '+partsChoices[value.parts]+' parts',
      'If we find anything serious that needs changing and cannot get hold of the customer: '+repairChoices[value.serious_repairs]];
  }
  function customerPreferencesNote(record){
    var value=customerPreferences(record);return value?'\n[[VECTA_WEB_DETAILS:'+encodeURIComponent(JSON.stringify({customer_preferences:value}))+']]':'';
  }
  function customerPartsLabel(record){
    var value=customerPreferences(record);return value?partsChoices[value.parts]:'';
  }
  function customerInstructionsHtml(record){
    var preferences=customerPreferences(record);
    if(!preferences)return '';
    var authorised=preferences.serious_repairs==='change_parts';
    return '<aside data-authorised="'+authorised+'" class="jobCustomerInstructions"><strong>Can we replace parts? '+(authorised?'Yes':'No')+'</strong></aside>';
  }

function mechanicWorkLines(text){
  return text.split(/\r?\n/).map(function(line){
    if(/^Tyre size unknown\./i.test(line)&&/confirm the price/i.test(line))return 'Tyre size unknown. Check size and discuss options before fitting.';
    if(/^(?:Price to be confirmed|Fully fitted price:|(?:Booking guide total|Service guide price|Service price agreed|Cost price|Estimated additional cost):|(?:We will|We’ll|We'll) confirm the price|Guide price based on|Guide price —|Quote:.*Policy:)/i.test(line))return '';
    return line.replace(/\s*All prices include fitting.*$/i,'')
      .replace(/\s*(?:(?:[£$€]|\bGBP)\s*\d[\d,.]*|\b\d[\d,.]*\s*(?:GBP|pounds)\b)(?:\s*(?:inc(?:luding)?\.?|ex(?:cluding)?\.?)\s*VAT)?/gi,'').trimEnd();
  }).filter(Boolean).join('\n').trim();
}
  function mechanicServiceSummary(boardText,templates,website,sameAsTypes){
    var serviceTemplates=['Full Service','Interim Service'].map(function(type){
      return templates&&templates[type]?templates[type].work_required:'';
    });
    return boardText.split(/\r?\n/).map(function(line){
      var value=line.trim();
      if((website&&sameAsTypes(value.replace(/\.$/,'')))||serviceTemplates.includes(value))return '';
      if(/\[[^\]]*\]\s*[×x]\s*\d+(?:\.\d+)?\s*$/i.test(value))return '';
      if(/^Oil specification:\s*GSF vehicle-applied oil recommendation\.?$/i.test(value))return '';
      var oil=value.match(/^(.*?)\s*\[[^\]]*\]\s*·\s*Required\s+(\d+(?:\.\d+)?)\s*L(?:; charged\s+.*)?$/i);
      if(oil)return 'Oil: '+oil[1].replace(/\s*[-–]\s*\d+(?:\.\d+)?\s*L$/i,'')+' · '+oil[2]+' L required';
      return line;
    }).filter(Boolean).join('\n');
  }

  const tyrePence=value=>value==null||String(value).trim()===''?null:Math.round(Number(value)*100);
  const plate=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const hasTyres=types=>(Array.isArray(types)?types:String(types||'').split(/\s*(?:\|\||,|\+)\s*/)).some(type=>/^tyres$/i.test(String(type).trim()));
  const tyreCostText=value=>tyrePence(String(value||'').replace(/,/g,''));
  function bookedTyrePart(parts){
    const rows=Array.isArray(parts)?parts.filter(part=>part?.id==='tyre-booking'):[];
    return rows.length===1&&Number.isInteger(rows[0].quantity)&&rows[0].quantity>=1&&rows[0].quantity<=4?rows[0]:null;
  }
  function legacyTyreQuote(part,request){
    // Before signed retail amounts were stored, accept only the original
    // generated live quote corroborated by the server's selected parts row.
    const work=String(request?.work_required||'');
    const pattern=/^Tyre size: ([^\n]+)\nTyre preference: (?:Budget|Mid Range|Premium)\nTyre quantity: ([1-4])\n(?:Tyre positions: ([^\n]*)\n)?Fully fitted price: £([0-9,]+(?:\.\d{2})?) per tyre; £([0-9,]+(?:\.\d{2})?) total including VAT\.\nTyre: ([^\n]+)\.$/gim;
    const quotes=[...work.matchAll(pattern)];
    if(quotes.length!==1||part.estimated||/saved guide price|specification to confirm/i.test(part.description))return null;
    const [,size,quantity,positions,unit,total,brand]=quotes[0];
    const canonical=/^\d{3}\/\d{2}R\d{2}/i.exec(size)?.[0];
    if(!canonical||Number(quantity)!==part.quantity||!String(part.description).toLowerCase().includes((canonical+' '+brand).toLowerCase())||
      (positions&&!String(part.description).toLowerCase().includes(' · '+positions.toLowerCase()))||tyreCostText(unit)*part.quantity!==tyreCostText(total))return null;
    const base=tyrePence(request.approximate_cost),other=(request.job_types||[]).filter(type=>!hasTyres([type]));
    if(!other.length){if(base!==null&&base!==0)return null;}
    else{
      const priceLines=[...work.matchAll(/^(?:Service guide price|Service price agreed|Booking guide total): £([0-9,]+(?:\.\d{2})?)(?: estimated)? including VAT\./gim)];
      if(other.length!==1||!/service|oil (?:&|and) filter/i.test(other[0])||priceLines.length!==1||tyreCostText(priceLines[0][1])!==base)return null;
    }
    return {size,positions,unit_pence:tyreCostText(unit),base_pence:base};
  }
  const knownTyreWheels=['front driver','front passenger','rear driver','rear passenger'];
  function bookedTyreLine(value){
    const match=/^\[\[VECTA_BOOKED_TYRE_LINE:([^\]]*)\]\]$/.exec(String(value||''));
    return match?match[1].split(',').filter(wheel=>knownTyreWheels.includes(wheel)):null;
  }
  function bookedTyreOverlap(line,positions){
    const booked=bookedTyreLine(line?.work_description);
    return booked!==null&&(!booked.length||(positions||[]).some(wheel=>booked.includes(String(wheel).toLowerCase())));
  }
  function tyreInvoiceLines(job,summary,requests,existingInvoice){
    if(root.VECTA_MECHANIC_DEPLOYMENT===true||!hasTyres(job.job_type)||job.archived||
       /^(?:completed|invoiced|invoice_created|cancelled|deleted|quote)$/i.test(job.status||'')||
       (job.id&&existingInvoice?.(job.id)))return null;
    const note=String(job.customer_note||''),id=requestIdFromJob(job);
    if(!id||/\[\[VECTA_PRIVATE_PRICING:/i.test(note))return null;
    const request=(requests||[]).find(row=>String(row.id)===id&&(!row.job_id||String(row.job_id)===String(job.id))&&plate(row.registration)===plate(job.registration)&&
      /^website booking$/i.test(row.source||'')&&hasTyres(row.job_types)&&!/^(?:cancelled|deleted|declined)$/i.test(row.status||''));
    const part=bookedTyrePart(request?.gsf_parts);
    if(!part)return null;
    const quote=part.tyre_invoice||legacyTyreQuote(part,request);
    if(!quote||!Number.isInteger(quote.unit_pence)||quote.unit_pence<=0||quote.unit_pence>500000||
       !/^\d{3}\/\d{2}R\d{2}(?: [0-9A-Z ]{1,15})?$/i.test(quote.size)||tyrePence(job.amount_quoted)!==quote.base_pence)return null;
    const position=String(quote.positions||'').replace(/[\r\n]/g,' ').trim().slice(0,120);
    const canonical=quote.size.match(/^\d{3}\/\d{2}R\d{2}/i)[0].toUpperCase();
    const description='Tyres · '+canonical+' · Supply & fit '+(part.quantity>1?part.quantity+' × ':'')+quote.size+' tyre'+(part.quantity>1?'s':'')+(position?' · '+position:'');
    const wheels=position.toLowerCase().split(/\s*,\s*/);
    const positionKey=wheels.length===part.quantity&&new Set(wheels).size===wheels.length&&wheels.every(wheel=>knownTyreWheels.includes(wheel))?wheels.join(','):'';
    const other=summary.description.split(' + ').filter(label=>!hasTyres([label])).join(' + ');
    return (other?[{description:other,price:summary.price}]:[]).concat({description,price:quote.unit_pence*part.quantity/100,work_description:'[[VECTA_BOOKED_TYRE_LINE:'+positionKey+']]'});
  }

  // If the attached request arrived after a provisional card opened, persist
  // the fitted quote before sending the saved job to the email preview.
  function includeLateBookedTyre(job,before,editor){
    const {document,isWebsiteBookingJob,privatePricingItemsFromNote,privatePricingItemsForJob,gatherPrivatePricingItems,privatePricingRowHtml,bindPrivatePricing,noteWithPrivatePricing,syncPrivatePricingTotal}=editor;
    const rows=document.getElementById('privatePricingRows');
    if(!rows||rows.dataset.userEditedPrice==='true'||!before||!isWebsiteBookingJob(before)||
       job.registration!==before.registration||job.job_type!==before.job_type||job.work_required!==before.work_required||
       privatePricingItemsFromNote(before.customer_note).length)return;
    const replacement=privatePricingItemsForJob(before);
    if(!replacement.some(row=>Array.isArray(bookedTyreLine(row.work_description))))return;
    const generated=privatePricingItemsForJob(before,[]),current=gatherPrivatePricingItems();
    if(generated.length!==1||current.length!==1||current[0].description!==generated[0].description||
       current[0].price!==generated[0].price||current[0].repair_quote||current[0].work_description)return;
    rows.innerHTML=replacement.map(privatePricingRowHtml).join('');
    bindPrivatePricing();
    job.customer_note=noteWithPrivatePricing(job.customer_note,syncPrivatePricingTotal(true));
    job.amount_quoted=Number(document.getElementById('job_amount_quoted').value);
  }

  root.VectaBookingRules=Object.freeze({
    jobDescriptionSection:jobDescriptionSection,
    tyreInvoiceLines:tyreInvoiceLines,includeLateBookedTyre:includeLateBookedTyre,
    bookedTyreLine:bookedTyreLine,bookedTyreOverlap:bookedTyreOverlap,
    refreshServiceDescriptionSummary:refreshServiceDescriptionSummary,
    serviceCardDescription:serviceCardDescription,
    saveQuotedServiceEditor:saveQuotedServiceEditor,
    websiteRequestWorkDisplay:websiteRequestWorkDisplay,
    mechanicWorkLines:mechanicWorkLines,
    mechanicServiceSummary:mechanicServiceSummary,
    customerPartsLabel:customerPartsLabel,
    customerInstructionsHtml:customerInstructionsHtml,
    validCustomerPreferences:validCustomerPreferences,
    customerPreferences:customerPreferences,
    bookingPreferences:bookingPreferences,
    bookingMotAdvisoryChoice:bookingMotAdvisoryChoice,
    matchingMotAdvisoryChoice:matchingMotAdvisoryChoice,
    motInvoiceLabels:function(job,labels){return bookingPreferences(job)?.mot_package_pence?labels.map(label=>/^MOT$/i.test(label)?'MOT package':label):labels},
    motInvoiceItems:function(job,items){
      if(!bookingPreferences(job)?.mot_package_pence)return items;
      return items.map(item=>{
        if(item.repair_quote||item.work_description)return item;
        const labels=String(item.description||'').split(' + '),description=labels.map(label=>/^MOT booking (?:&|and) handling$/i.test(label)?'MOT package':label).join(' + ');
        return item.description===description?item:{...item,description};
      });
    },
    customerPreferenceLines:customerPreferenceLines,
    customerPreferencesNote:customerPreferencesNote,
    bookingCustomerNotes:bookingCustomerNotes,
    bookingWorkDescription:bookingWorkDescription,
    customerBrakeFluidWork:customerBrakeFluidWork,
    preserveBrakeFluidInstruction:preserveBrakeFluidInstruction,
    isSparkPlugInstruction:isSparkPlugInstruction,
    statusKey:statusKey,
    isInboxRequest:isInboxRequest,
    requestIdFromJob:requestIdFromJob,
    requestMatchesJob:requestMatchesJob
  });
})(typeof window!=='undefined'?window:globalThis);
