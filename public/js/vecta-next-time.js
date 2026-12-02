(function(root){
  'use strict';
  const marker = /\n?\[\[VECTA_NEXT_TIME:([^\]]*)\]\]/g;
  const plate = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  function read(note){
    const match = String(note || '').match(/\[\[VECTA_NEXT_TIME:([^\]]*)\]\]/);
    try { return match ? JSON.parse(decodeURIComponent(match[1])) || {} : {}; }
    catch { return {}; }
  }

  function write(note, work, resolved){
    const clean = String(note || '').replace(marker, '');
    if (!work.trim() && !resolved.length) return clean;
    return clean + '\n[[VECTA_NEXT_TIME:' + encodeURIComponent(JSON.stringify({work, resolved})) + ']]';
  }

  function outstanding(jobs, reg, currentId, deleted){
    const key = plate(reg);
    if (!key) return [];
    const cleared = new Set(), items = [];
    for (const job of jobs){
      if (job.id === currentId || plate(job.registration) !== key || !job.customer_note?.includes('[[VECTA_NEXT_TIME:') || deleted(job) || ['cancelled','canceled'].includes(job.status)) continue;
      const record = read(job.customer_note);
      for (const id of record.resolved || []) cleared.add(id);
      for (const line of new Set(String(record.work || '').split('\n').map(s => s.trim()).filter(Boolean))){
        items.push({id: JSON.stringify([job.id, line]), text: line});
      }
    }
    return items.filter(item => !cleared.has(item.id));
  }

  function mount(modal, job, jobs, deleted){
    const notes = modal.querySelector('#job_internal_workshop_notes');
    const reg = modal.querySelector('#job_registration');
    const work = modal.querySelector('#job_work_required');
    if (!notes || !reg || !work || notes.disabled) return;
    const record = read(job.customer_note);
    const section = document.createElement('div');
    section.className = 'field wide';
    section.innerHTML = '<label for="job_next_time">Next time</label><textarea id="job_next_time" rows="2" placeholder="Work for the next visit, one item per line"></textarea>';
    notes.after(section);
    const input = section.querySelector('textarea');
    input.value = record.work || '';
    const panel = document.createElement('div');
    panel.setAttribute('aria-live','polite');
    work.before(panel);
    const choices = new Map();
    let lastKey;
    function refresh(){
      const key = plate(reg.value);
      if (key === lastKey) return;
      lastKey = key;
      section.hidden = !key;
      panel.replaceChildren();
      const items = outstanding(jobs, key, job.id, deleted);
      if (!items.length) return;
      const box = document.createElement('div');
      box.style.cssText = 'margin:0 0 10px;padding:10px 12px;border-left:4px solid #b45309;background:#fff4d6;color:#402b0a';
      const title = document.createElement('strong');
      title.textContent = 'Next time reminder · ' + reg.value;
      const hint = document.createElement('p');
      hint.textContent = 'Tick an item once the work has been done. Save the job card to clear the reminder.';
      box.append(title, hint);
      const resolved = choices.get(key) || new Set(key === plate(job.registration) ? record.resolved || [] : []);
      choices.set(key, resolved);
      for (const item of items){
        const label = document.createElement('label');
        label.style.display = 'block';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = resolved.has(item.id);
        check.onchange = () => check.checked ? resolved.add(item.id) : resolved.delete(item.id);
        label.append(check, ' ' + item.text);
        box.append(label);
      }
      panel.append(box);
    }
    reg.addEventListener('input',refresh);
    reg.addEventListener('change',refresh);
    modal.querySelector('#job_no_vehicle')?.addEventListener('change',refresh);
    input.nextTimeNote = note => {
      const key = plate(reg.value);
      return write(note, key ? input.value : '', Array.from(choices.get(key) || (key && key === plate(job.registration) ? record.resolved || [] : [])));
    };
    refresh();
  }

  function capture(job){
    const field = document.getElementById('job_next_time');
    if (field?.nextTimeNote) job.customer_note = field.nextTimeNote(job.customer_note);
  }

  root.VectaNextTime = {mount, capture, outstanding, read, write};
})(globalThis);
