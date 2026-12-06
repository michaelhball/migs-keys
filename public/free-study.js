import {escapeHtml as esc} from './markdown.js';
import {FlashcardMidi,midiName} from './flashcard-input.js';

// Draw independently with replacement: no ordering, exclusions or repeat avoidance.
export const pickFreeNote=(pool,random=Math.random)=>pool.length?pool[Math.floor(random()*pool.length)]:null;
const local=html=>html.replaceAll('src="migs-','src="/anki/media/migs-');
const option=(value,label,current)=>`<option value="${value}" ${value===current?'selected':''}>${label}</option>`;

export class FreeStudy {
  constructor({root,api}) {
    this.root=root;this.api=api;this.phase='idle';this.running=false;this.generation=0;this.completed=0;this.correct=0;
    this.click=e=>this.onClick(e);this.change=e=>this.onChange(e);this.submit=e=>{if(e.target.id==='free-answer-form'){e.preventDefault();this.sendAnswer();}};
    this.key=e=>{if(e.key==='Enter'&&!e.isComposing&&e.target.id==='free-answer'){e.preventDefault();e.target.form.requestSubmit();}};
    this.visibility=()=>{if(document.hidden&&this.running)this.pause();};
    root.addEventListener('click',this.click);root.addEventListener('change',this.change);root.addEventListener('submit',this.submit);root.addEventListener('keydown',this.key);document.addEventListener('visibilitychange',this.visibility);
    this.midi=new FlashcardMidi({onNote:n=>{if(this.phase==='question')this.answer({answer:{kind:'midi',value:n}});},onStatus:()=>this.renderMidi()});
  }
  async load() {try {const data=await this.api('free-study');if(this.dead)return;this.data=data;this.render();}catch(e){if(!this.dead)this.root.textContent=e.message;}}
  destroy() {this.dead=true;this.running=false;this.generation++;this.clearTimers();this.midi.destroy();document.removeEventListener('visibilitychange',this.visibility);for(const [name,fn] of [['click',this.click],['change',this.change],['submit',this.submit],['keydown',this.key]])this.root.removeEventListener(name,fn);}
  clearTimers(){clearTimeout(this.advance);clearInterval(this.clock);}
  notice(message){const el=this.root.querySelector('#free-notice');if(el){el.textContent=message;el.className=message?'fc-error':'';}}
  render() {
    const s=this.data.settings;
    this.root.innerHTML=`<section class="card fc-study"><h2>Free study</h2><p class="fine">Read notes without changing your review schedule. Each draw is random; immediate repeats are possible.</p>
      <div class="free-controls"><label>Clef<select data-free-setting="clef">${[['treble','Treble'],['bass','Bass'],['both','Both clefs']].map(([v,n])=>option(v,n,s.clef)).join('')}</select></label>
      <label>Notes<select data-free-setting="scope">${option('covered',`Covered so far · Lesson ${this.data.reached}`,s.scope)}${option('all','All prepared staff notes',s.scope)}</select></label>
      <label>Time limit<select data-free-setting="seconds">${[0,3,5,8,10,15,20,30].map(v=>option(v,v?`${v} seconds`:'Off',s.seconds)).join('')}</select></label></div>
      <p class="fine">${this.data.pool.length} notes in the pool · Includes notes not yet introduced in reviews.</p><div id="free-notice" role="alert"></div><div id="free-question"></div></section>
      <details class="card fc-midi"><summary>Keyboard input (MIDI)</summary><div id="free-midi"></div></details>`;
    this.renderQuestion();this.renderMidi();
  }
  renderMidi(){const el=this.root.querySelector('#free-midi');if(!el)return;el.innerHTML=this.midi.access?`<label>MIDI device<select id="free-midi-device">${this.midi.ports.length?this.midi.ports.map(p=>`<option value="${esc(p.id)}" ${p.id===this.midi.selected?'selected':''}>${esc(p.name||'MIDI input')}</option>`).join(''):'<option>No input connected</option>'}</select></label><p class="fine">Play the displayed note in the correct octave.</p>`:'<button class="button outline" data-free="midi">Enable MIDI input</button>';}
  renderQuestion() {
    const el=this.root.querySelector('#free-question');if(!el)return;
    const stats=`<p class="fine">This session: ${this.completed} answered · ${this.correct} correct</p>`;
    if(this.phase==='idle'){el.innerHTML=`<button class="button primary" data-free="start" ${this.data.pool.length?'':'disabled'}>Start free study</button>${this.data.pool.length?'':'<p class="fine">No staff notes have been introduced for this clef yet.</p>'}${this.completed?stats:''}`;return;}
    if(this.phase==='loading'){el.innerHTML='<p role="status">Loading note…</p><button class="button outline" data-free="pause">Pause</button>';return;}
    if(this.phase==='paused'){el.innerHTML=`<p>Paused.</p><button class="button primary" data-free="resume">Resume</button>${stats}`;return;}
    el.innerHTML=`<div class="fc-question-top"><span>${this.card.clef==='treble'?'Treble':'Bass'} clef</span><button class="text-button dark" data-free="${this.running?'pause':'resume'}" ${['saving','error'].includes(this.phase)?'disabled':''}>${this.running?'Pause':'Continue'}</button></div><div class="fc-front">${local(this.card.front)}</div><div id="free-response"></div>${stats}`;
    const response=el.querySelector('#free-response');
    if(this.phase==='question') {
      response.innerHTML=`${this.attempt.seconds?`<p class="fine" id="free-clock">${this.attempt.seconds} seconds</p>`:''}<form id="free-answer-form"><label for="free-answer">Note and octave</label><div class="fc-answer-row"><input id="free-answer" placeholder="e.g. F4" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" required><button class="button primary" type="submit">Check answer</button></div></form><button class="text-button dark fc-give-up" data-free="reveal">Show answer</button>${this.previous?`<p class="fine">Previous: ${esc(this.previous.noteName)} · ${this.previous.outcome==='correct'?'correct':this.previous.outcome==='incorrect'?'incorrect':this.previous.outcome==='timeout'?'time limit reached':'answer shown'}</p>`:''}`;
      const input=response.querySelector('#free-answer');input.value=this.draft||'';input.focus({preventScroll:true});
    } else if(this.phase==='saving')response.innerHTML='<p role="status">Saving answer…</p>';
    else if(this.phase==='error')response.innerHTML='<p>Answer not confirmed saved.</p><button class="button primary" data-free="retry">Retry</button>';
    else if(this.phase==='feedback') {
      const r=this.previous,title=r.outcome==='correct'?'Correct':r.outcome==='incorrect'?'Incorrect':r.outcome==='timeout'?'Time limit reached':'Answer';
      response.innerHTML=`<p class="fc-result ${r.outcome==='correct'?'':'fc-missed'}" role="status">${title} — ${esc(r.noteName)}${r.outcome==='incorrect'?` (you entered ${esc(r.answerText||midiName(r.answer))})`:''}</p>${r.outcome==='correct'?'':`<p class="fine">${local(this.card.extra||'')}</p>`}`;
    }
  }
  async next(same=false) {
    this.clearTimers();const generation=++this.generation;this.running=true;this.phase='loading';this.renderQuestion();this.notice('');
    try {
      if(!same){this.card=pickFreeNote(this.data.pool);this.draft='';}
      if(!this.card){this.running=false;this.phase='idle';this.renderQuestion();return;}
      const urls=[...local(this.card.front).matchAll(/src="([^"]+)"/g)].map(m=>m[1]);
      await Promise.all(urls.map(url=>new Promise((resolve,reject)=>{const img=new Image();img.onload=resolve;img.onerror=()=>reject(Error('Could not load the note image.'));img.src=url;})));
      if(this.dead||generation!==this.generation)return;
      this.attempt=await this.api('free-study/start','POST',{cardId:this.card.id});if(this.dead||generation!==this.generation)return;
      if(document.hidden){this.pause();return;}
      this.phase='question';this.started=performance.now();this.renderQuestion();
      if(window.innerWidth<650)this.root.querySelector('#free-question')?.scrollIntoView({block:'start',behavior:'instant'});
      if(this.attempt.seconds)this.clock=setInterval(()=>{if(this.phase!=='question')return;const left=Math.max(0,this.attempt.seconds-(performance.now()-this.started)/1000);const label=this.root.querySelector('#free-clock');if(label)label.textContent=`${left.toFixed(1)} seconds`;if(!left)this.answer({outcome:'timeout'});},50);
    } catch(e){if(!this.dead&&generation===this.generation){this.running=false;this.phase='idle';this.renderQuestion();this.notice(e.message);}}
  }
  pause() {
    this.running=false;this.clearTimers();
    if(['question','loading'].includes(this.phase)){this.draft=this.root.querySelector('#free-answer')?.value||this.draft||'';this.generation++;this.phase='paused';}
    this.renderQuestion();
  }
  sendAnswer(){if(this.phase!=='question')return;const value=this.root.querySelector('#free-answer').value.trim();if(!/^[a-g](?:#|b|♯|♭)?[0-8]$/i.test(value)){this.notice('Include an octave, for example F4.');return;}this.answer({answer:{kind:'name',value}});}
  async answer(payload,retry=false) {
    if(!retry&&this.phase!=='question')return;this.clearTimers();const generation=this.generation;
    this.pending=retry?this.pending:{attemptId:this.attempt.attemptId,...payload};this.phase='saving';this.renderQuestion();this.notice('');
    try {
      const result=await this.api('free-study/answer','POST',this.pending);if(this.dead||generation!==this.generation)return;
      this.previous=result;this.data.stats=result.stats;this.completed++;if(result.outcome==='correct')this.correct++;
      this.phase='feedback';this.renderQuestion();
      if(this.running&&!document.hidden)this.advance=setTimeout(()=>this.next(),result.outcome==='correct'?900:2200);
    } catch(e){if(!this.dead&&generation===this.generation){this.running=false;this.phase='error';this.renderQuestion();this.notice(e.message);}}
  }
  async onClick(e) {
    const action=e.target.closest('[data-free]')?.dataset.free;if(!action)return;
    if(action==='start')this.next();else if(action==='pause')this.pause();else if(action==='resume')this.next(this.phase==='paused');
    else if(action==='reveal')this.answer({outcome:'reveal'});else if(action==='retry'){this.running=true;this.answer(null,true);}
    else if(action==='midi'){try{await this.midi.connect();}catch(e){this.notice(e.message);}}
  }
  async onChange(e) {
    if(e.target.id==='free-midi-device'){this.midi.select(e.target.value);return;}
    const key=e.target.dataset.freeSetting;if(!key)return;
    const value=key==='seconds'?Number(e.target.value):e.target.value;this.clearTimers();this.running=false;this.phase='idle';const generation=++this.generation;
    this.root.querySelectorAll('input,button,select').forEach(el=>el.disabled=true);
    try {const data=await this.api('free-study/settings','PUT',{[key]:value});if(this.dead||generation!==this.generation)return;this.data=data;this.previous=null;this.render();}
    catch(e){if(!this.dead&&generation===this.generation){this.render();this.notice(e.message);}}
  }
}
