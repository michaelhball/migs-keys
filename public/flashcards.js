import {escapeHtml as esc} from './markdown.js';
import {answerPiano, FlashcardMidi, midiName, matchesTheoryAnswer} from './flashcard-input.js';

const labels={'treble-notes':'Treble staff notes','bass-notes':'Bass staff notes','staff-basics':'Staff lines and spaces',fingers:'Finger numbers',keyboard:'Keyboard layout',rhythm:'Rhythm',clefs:'Clefs',duration:'Note values',meter:'Time signatures',rests:'Rests',coordination:'Hand coordination',intervals:'Intervals',chords:'Chords','song-theory':'Song markings',accidentals:'Sharps, flats and naturals',scales:'Scales',keys:'Keys and key signatures','scale-degrees':'Scale degrees',inversions:'Chord inversions',harmony:'Harmony',progressions:'Chord progressions',expression:'Dynamics and expression',phrasing:'Phrasing',cadences:'Cadences',sevenths:'Seventh chords','voice-leading':'Voice leading',blues:'Blues',swing:'Swing',improvisation:'Improvisation',jazz:'Jazz','lead-sheets':'Lead sheets',navigation:'Score directions',accompaniment:'Accompaniment','nonchord-tones':'Non-chord tones',neapolitan:'Neapolitan chords',synth:'Synthesizers',transposition:'Transposition',analysis:'Analysis'};
const groups=[['Reading and keyboard',['treble-notes','bass-notes','staff-basics','clefs','keyboard','fingers','coordination']],['Rhythm',['duration','rests','rhythm','meter']],['Scales and harmony',['accidentals','keys','scales','scale-degrees','intervals','chords','inversions','harmony','progressions','transposition']],['Playing and expression',['expression','phrasing','navigation','song-theory','accompaniment']],['Later topics',['cadences','sevenths','voice-leading','blues','swing','improvisation','jazz','lead-sheets','nonchord-tones','neapolitan','synth','analysis']]];
const local=html=>(html||'').replaceAll('src="migs-','src="/anki/media/migs-');
const interval=ms=>ms<3600000?`${Math.max(1,Math.round(ms/60000))} min`:ms<86400000?`${Math.round(ms/3600000)} hours`:`${Math.round(ms/86400000)} days`;
const when=time=>new Date(time).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const option=(value,label,current)=>`<option value="${esc(String(value))}" ${String(value)===String(current)?'selected':''}>${esc(label)}</option>`;
const plain=html=>html.replace(/<[^>]*>/g,' ').replace(/&\w+;/g,' ').replace(/\s+/g,' ').trim();

export class FlashcardReview {
  constructor({root,api}) {
    this.root=root;this.api=api;this.dead=false;this.tab='study';this.phase='idle';this.generation=0;this.completed=0;
    this.click=e=>this.onClick(e).catch(error=>this.notice(error.message,true));this.change=e=>this.onChange(e);this.submit=e=>this.onSubmit(e);
    this.key=e=>{const piano=e.target.closest('[data-answer-midi]');if(piano&&['Enter',' '].includes(e.key)){e.preventDefault();piano.dispatchEvent(new MouseEvent('click',{bubbles:true}));}};
    this.visible=()=>{if(document.hidden&&this.phase==='question'){if(this.card?.kind!=='note')this.writtenAnswer=this.root.querySelector('#fc-theory-answer')?.value||'';this.clearTimer();this.generation++;this.phase='paused';this.renderQuestion();}};
    this.root.addEventListener('click',this.click);this.root.addEventListener('change',this.change);this.root.addEventListener('submit',this.submit);this.root.addEventListener('keydown',this.key);
    document.addEventListener('visibilitychange',this.visible);
    this.midi=new FlashcardMidi({onNote:n=>{if(this.phase==='question'&&this.card?.kind==='note')this.save({answer:{kind:'midi',value:n}});},onStatus:(ports,id)=>{this.midiPorts=ports;this.midiId=id;this.renderMidi();}});
  }
  async load(){const generation=this.generation;const data=await this.api('flashcards');if(!this.dead&&generation===this.generation){this.data=data;this.render();}}
  destroy(){this.dead=true;this.generation++;this.clearTimer();this.midi.destroy();document.removeEventListener('visibilitychange',this.visible);for(const [type,fn] of [['click',this.click],['change',this.change],['submit',this.submit],['keydown',this.key]])this.root.removeEventListener(type,fn);}
  clearTimer(){clearInterval(this.timer);this.timer=null;}
  eligible(card,ignoreCategories=false) {
    const s=this.data.settings,limit=s.throughLesson??this.data.reached;
    return (limit===99||(card.pack==='course'&&card.lesson>0&&card.lesson<=limit)||(card.alsoLesson>0&&card.alsoLesson<=limit)||s.songPacks.includes(card.pack))&&
      (ignoreCategories||(this.data.selectedCategories??s.categories??this.data.categories).includes(card.category))&&(s.direction==='both'||s.direction===card.direction);
  }
  render() {
    const d=this.data,s=d.settings,limit=s.throughLesson===99?'Full library':`Through Lesson ${s.throughLesson??d.reached}`;
    this.root.innerHTML=`<div class="page-intro"><div><h1>Theory flashcards</h1><p class="lede">${esc(limit)} · ${d.stats.selected} cards in your selection. Reviews are saved on this computer.</p></div></div>
      <nav class="fc-tabs" aria-label="Flashcard sections">${[['study','Study'],['settings','Deck settings'],['browse','Browse cards']].map(([id,title])=>`<button class="button ${this.tab===id?'primary':'outline'}" data-fc-tab="${id}" aria-pressed="${this.tab===id}">${title}</button>`).join('')}</nav>
      <div id="fc-notice" role="status"></div><div id="fc-content"></div>`;
    if(this.tab==='settings')this.renderSettings();else if(this.tab==='browse')this.renderBrowse();else this.renderStudy();
  }
  notice(message,error=false){const el=this.root.querySelector('#fc-notice');if(el){el.textContent=message;el.className=error?'fc-error':'fc-notice';}}
  renderStudy() {
    const {stats}=this.data;
    this.root.querySelector('#fc-content').innerHTML=`<div class="fc-counts"><span><strong>${stats.due}</strong> due</span><span><strong>${stats.newAvailable}</strong> new available today</span><span><strong>${stats.reviewedToday}</strong> reviews today</span></div>
      <section class="card fc-study"><div id="fc-question"></div></section>
      <details class="card fc-midi"><summary>Keyboard input (MIDI)</summary><p>Connect your keyboard, then enable MIDI. For a staff-note question, play one key to answer. The octave is checked. Middle C is MIDI note 60 (C4).</p><div id="fc-midi-controls"></div><p class="fine">MIDI is used only while this page is open. It does not record audio. Typed and on-screen piano answers remain available.</p></details>
      <details class="card fc-help"><summary>How reviews work</summary><p>New cards are limited to ${this.data.settings.newPerDay} per day. Each direction has its own schedule, and the other direction of a fact stays out until another day. Categories you remove keep their progress.</p><p>Staff-note answers are checked automatically: correct is Good; a wrong note, a revealed answer or a timeout is Again. For other cards, type your answer and compare it with the model answer, then choose Again, Hard, Good or Easy. Short factual answers recognize common variants; longer explanations are self-checked. Only staff-note identification has a timer. Switching away from this browser tab pauses an unanswered question.</p><p class="fine">Scheduling uses FSRS. Short repeats help you learn new or missed cards; successful reviews spread out over time. The study day follows Europe/Berlin.</p><p class="fine">Website reviews and Anki reviews are separate. <a href="/anki/current.apkg" download>Download the current Anki deck</a> if you still want it there.</p></details>`;
    this.renderMidi();this.renderQuestion();
  }
  renderMidi() {
    const el=this.root.querySelector('#fc-midi-controls');if(!el)return;
    el.innerHTML=this.midi.access?`<label>MIDI device<select id="fc-midi-device">${this.midiPorts?.length?this.midiPorts.map(p=>option(p.id,p.name||'MIDI input',this.midiId)).join(''):'<option>No input connected</option>'}</select></label><p class="fine">${this.midiPorts?.length?'Ready. On staff-note questions, press and release one key.':'No MIDI device connected. Plug it in; this list updates automatically.'}</p>`:'<button class="button outline" data-fc="midi">Enable MIDI input</button>';
  }
  renderQuestion() {
    const el=this.root.querySelector('#fc-question');if(!el)return;
    const empty=!this.data.queue.length;
    if(this.phase==='idle') {
      el.innerHTML=`<h2>${empty?'No cards due in this selection':'Review your cards'}</h2><p>${empty?'You can return when more reviews are due, or adjust the categories and lesson limit in Deck settings.':'Read the question, answer it, then check the result. You can stop at any point; each completed review is saved.'}</p>${this.completed?`<p>${this.completed} reviews saved in this session.</p>`:''}${this.data.stats.nextDue?`<p class="fine">Next scheduled review in this selection: ${when(this.data.stats.nextDue)}.</p>`:''}${this.data.stats.buried?`<p class="fine">${this.data.stats.buried} reverse cards are set aside until another day.</p>`:''}<div class="fc-actions"><button class="button primary" data-fc="start" ${empty?'disabled':''}>Start review</button><button class="button outline" data-fc="refresh">Refresh due cards</button><button class="button outline" data-fc-tab="settings">Choose categories</button></div>`;return;
    }
    if(this.phase==='loading'){el.innerHTML='<p role="status">Preparing the next question…</p>';return;}
    const card=this.card,isNote=card.kind==='note';
    el.innerHTML=`<div class="fc-question-top"><span>${esc(labels[card.category]||card.category)} · ${card.direction==='forward'?'Identify / recall':'Reverse recall'}</span><button class="text-button dark" data-fc="stop">End review</button></div>
      <div class="fc-front">${local(card.front)}</div><div id="fc-response"></div>`;
    const response=el.querySelector('#fc-response');
    if(this.phase==='paused'){response.innerHTML='<p>Question paused. Resume when you are ready; this pause does not count as a wrong answer.</p><button class="button primary" data-fc="resume">Resume question</button>';return;}
    if(this.phase==='question') {
      if(isNote){response.innerHTML=`<div class="fc-clock"><span id="fc-clock-label">${this.attempt.seconds?`${this.attempt.seconds} seconds`:'Timer off'}</span>${this.attempt.seconds?`<progress id="fc-clock" max="${this.attempt.seconds}" value="${this.attempt.seconds}" aria-label="Seconds remaining"></progress>`:''}</div>${this.midi.input?'<p class="fc-midi-ready">MIDI ready — play the note on your keyboard.</p>':''}
        <div class="fc-answer-modes"><button class="button small ${this.data.settings.answerMode==='name'?'primary':'outline'}" data-fc-mode="name">Type note name</button><button class="button small ${this.data.settings.answerMode==='piano'?'primary':'outline'}" data-fc-mode="piano">On-screen piano</button></div>
        <div ${this.data.settings.answerMode==='name'?'':'hidden'}><form id="fc-answer-form"><label for="fc-answer">Note and octave</label><div class="fc-answer-row"><input id="fc-answer" name="note" type="text" placeholder="e.g. F4" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="5" required aria-describedby="fc-input-hint"><button class="button primary" type="submit">Check answer</button></div><p class="fine" id="fc-input-hint">Use English note names A–G and an octave number. C4 is middle C.</p></form></div>
        <div ${this.data.settings.answerMode==='piano'?'':'hidden'}>${answerPiano(card.clef)}</div><button class="text-button dark fc-give-up" data-fc="reveal">Show answer — mark Again</button>`;
        if(this.data.settings.answerMode==='name')el.querySelector('#fc-answer')?.focus({preventScroll:true});
      } else {
        response.innerHTML=`${card.noteMidi!==null?'<p class="fine">Describe the note’s position, or picture it before revealing the diagram.</p>':''}<form id="fc-theory-form"><label for="fc-theory-answer">Your answer</label>${card.acceptedAnswers?.length?'<input id="fc-theory-answer" name="answer" type="text" autocomplete="off" maxlength="2000" placeholder="Type your answer" required>':'<textarea id="fc-theory-answer" name="answer" rows="3" maxlength="2000" placeholder="Write your answer, or describe the diagram" required></textarea>'}<button class="button primary" type="submit">${card.acceptedAnswers?.length?'Check answer':'Compare answer'}</button></form><button class="text-button dark fc-give-up" data-fc="reveal">Show answer</button>`;
        response.querySelector('#fc-theory-answer').value=this.writtenAnswer||'';
        response.querySelector('#fc-theory-answer').focus({preventScroll:true});
      }
      return;
    }
    const comparison=!isNote&&this.writtenAnswer?`<div class="fc-written"><h3>Your answer</h3><p>${esc(this.writtenAnswer)}</p>${this.textMatch===true?'<p class="fc-text-match">Answer matched.</p>':this.textMatch===false?'<p class="fine">Not an exact match. Compare your wording with the answer below, then rate your recall.</p>':''}</div>`:'';
    const answer=comparison+`<div class="fc-back">${local(card.back)}${card.extra?`<p class="fc-explanation">${local(card.extra)}</p>`:''}</div>`;
    if(this.phase==='revealed') {
      response.innerHTML=answer+`<div class="fc-ratings">${[['again','Again','Missed it'],['hard','Hard','Correct, difficult'],['good','Good','Recalled it'],['easy','Easy','Immediate recall']].map(([grade,title,hint])=>`<button class="button outline" data-fc-grade="${grade}"><strong>${title}</strong><span>${hint}</span><small>${interval(this.attempt.intervals[grade])}</small></button>`).join('')}</div>`;
    } else if(this.phase==='saving')response.innerHTML='<p role="status">Saving your answer…</p>';
    else if(this.phase==='save-error')response.innerHTML='<p>Your answer has not been confirmed saved. Retry to save it once, or refresh the queue if this question expired.</p><div class="fc-actions"><button class="button primary" data-fc="retry">Retry saving</button><button class="button outline" data-fc="refresh">Refresh queue</button></div>';
    else if(this.phase==='answered') {
      const r=this.result,headline={correct:'Correct',incorrect:'Incorrect note',timeout:'Time limit reached',revealed:'Answer revealed','self-rated':`Saved: ${r.grade[0].toUpperCase()+r.grade.slice(1)}`}[r.outcome];
      response.innerHTML=`<p class="fc-result ${['incorrect','timeout','revealed'].includes(r.outcome)?'fc-missed':''}" role="status">${headline}${r.outcome==='incorrect'&&r.answer!==null?` — you played or entered ${esc(midiName(r.answer))}`:''}</p>${answer}<p class="fine">${isNote?`${(r.elapsedMs/1000).toFixed(1)} seconds · Marked ${r.grade}. `:''}Next review: ${when(r.due)}.</p><div class="fc-actions"><button class="button primary" data-fc="next">Next card</button><button class="button outline" data-fc="stop">End review</button></div>`;
      response.querySelector('[data-fc="next"]')?.focus({preventScroll:true});
    }
  }
  async begin(same=false) {
    this.clearTimer();const generation=++this.generation;this.phase='loading';this.renderQuestion();this.notice('');
    try {
      this.data=await this.api('flashcards');if(this.dead||generation!==this.generation)return;
      const id=same?this.card?.id:this.data.queue[0];
      if(!id||!this.data.queue.includes(id)){this.phase='idle';this.render();return;}
      this.card=this.data.cards.find(c=>c.id===id);if(!same)this.writtenAnswer='';this.textMatch=null;
      // Do not charge image-download time to the learner's response.
      const urls=[...local(this.card.front).matchAll(/src="([^"]+)"/g)].map(m=>m[1]);
      await Promise.all(urls.map(url=>new Promise((resolve,reject)=>{const image=new Image();image.onload=resolve;image.onerror=()=>reject(Error('The notation image could not load. Refresh to try again.'));image.src=url;})));
      if(this.dead||generation!==this.generation)return;
      this.attempt=await this.api('flashcards/start','POST',{cardId:id});if(this.dead||generation!==this.generation)return;
      if(document.hidden){this.phase='paused';this.renderQuestion();return;}
      this.phase='question';this.started=performance.now();this.render();
      this.root.querySelector('.fc-study')?.scrollIntoView({block:'start',behavior:'instant'});
      if(this.attempt.seconds)this.timer=setInterval(()=>{
        if(this.phase!=='question')return;
        const left=Math.max(0,this.attempt.seconds-(performance.now()-this.started)/1000);
        const bar=this.root.querySelector('#fc-clock'),label=this.root.querySelector('#fc-clock-label');if(bar)bar.value=left;if(label)label.textContent=`${left.toFixed(1)} seconds`;
        if(!left)this.save({outcome:'timeout'});
      },50);
    }catch(error){if(!this.dead&&generation===this.generation){this.phase='idle';this.render();this.notice(error.message,true);}}
  }
  async save(payload,retry=false) {
    if(!retry&&!['question','revealed'].includes(this.phase))return;
    const generation=this.generation;
    this.clearTimer();this.pending=retry?this.pending:{attemptId:this.attempt.attemptId,...payload};this.phase='saving';this.renderQuestion();
    try {
      const result=await this.api('flashcards/review','POST',this.pending);
      if(this.dead||generation!==this.generation)return;
      this.result=result;this.completed++;this.data.stats.reviewedToday++;
      // The learner already compared the answer before choosing a rating.
      // Wait for a confirmed save, then continue without another acknowledgement.
      if(result.outcome==='self-rated'){await this.begin();return;}
      const count=this.root.querySelector('.fc-counts span:last-child strong');
      if(count)count.textContent=this.data.stats.reviewedToday;
      this.phase='answered';this.notice('');this.renderQuestion();
    }
    catch(error){if(!this.dead&&generation===this.generation){this.phase='save-error';this.renderQuestion();this.notice(error.message,true);}}
  }
  async setSettings(data,rerender=true) {
    this.clearTimer();this.phase='idle';this.generation++;
    this.root.querySelectorAll('input,select,button').forEach(el=>el.disabled=true);
    try{this.data=await this.api('flashcards/settings','PUT',data);if(!this.dead&&rerender)this.render();}
    catch(error){if(!this.dead){this.render();this.notice(error.message,true);}}
  }
  renderSettings() {
    const s=this.data.settings,chosen=this.data.selectedCategories??s.categories??this.data.categories;
    const categoryRow=id=>{const all=this.data.cards.filter(c=>c.category===id),available=all.filter(c=>this.eligible(c,true)).length;
      return `<label class="fc-category"><input type="checkbox" data-fc-category="${id}" ${chosen.includes(id)?'checked':''}><span>${esc(labels[id]||id)}<small>${available} available / ${all.length} prepared</small></span></label>`;};
    this.root.querySelector('#fc-content').innerHTML=`<section class="card fc-settings"><h2>Material to include</h2><p>The lesson limit and categories work together. Turning a category off pauses its cards without deleting their history.</p>
      <label class="fc-setting"><span>Lesson limit<small>Follow your course automatically, or choose a limit.</small></span><select data-fc-setting="throughLesson">${option('auto',`Follow my progress (Lesson ${this.data.reached})`,s.throughLesson??'auto')}${Array.from({length:24},(_,i)=>option(i+1,`Through Lesson ${i+1}${i>=12?' (planned)':''}`,s.throughLesson)).join('')}${option(99,'Full library — all future topics',s.throughLesson)}</select></label>
      ${(s.throughLesson??0)>12?'<p class="fc-notice">This includes material beyond the published lessons. Future lesson assignments may change as the course is written.</p>':''}
      <label class="fc-setting"><span>Add categories from later lessons automatically<small>Your starter set grows as you progress. Categories you switch off stay off.</small></span><input type="checkbox" data-fc-setting="autoAddCategories" ${s.autoAddCategories||s.categories===null?'checked':''}></label>
      <fieldset class="fc-song-options"><legend>Optional song theory</legend>${[['fur-elise','Für Elise'],['journey',"Don’t Stop Believin’"]].map(([id,name])=>`<label><input type="checkbox" data-fc-pack="${id}" ${s.songPacks.includes(id)?'checked':''}> ${name}</label>`).join('')}<p class="fine">Adds these songs’ theory regardless of lesson level. Category choices still apply.</p></fieldset>
      <div class="fc-actions"><button class="button small outline" data-fc="all-categories">Select all categories</button><button class="button small outline" data-fc="no-categories">Clear categories</button><button class="button small outline" data-fc="notes-only">Staff notes only</button></div>
      ${groups.map(([name,ids])=>`<fieldset class="fc-category-group"><legend>${name}</legend><div class="fc-category-grid">${ids.filter(id=>this.data.categories.includes(id)).map(categoryRow).join('')}</div></fieldset>`).join('')}
      <label class="fc-setting"><span>Question directions<small>Each direction has its own schedule. Siblings appear on different days.</small></span><select data-fc-setting="direction">${[['both','Both directions'],['forward','Identify / recall'],['reverse','Reverse recall']].map(([v,n])=>option(v,n,s.direction)).join('')}</select></label>
      <p class="fine">${this.data.stats.selected} cards currently selected. The new-card limit controls how quickly they enter your reviews.</p></section>
      <section class="card fc-settings"><h2>Review settings</h2><label class="fc-setting"><span>New cards per day<small>Set to 0 to review only cards already introduced.</small></span><input type="number" min="0" max="100" step="1" data-fc-setting="newPerDay" value="${s.newPerDay}"></label>
      <label class="fc-setting"><span>Staff-note time limit<small>Timeouts count as Again. Other theory questions are untimed.</small></span><select data-fc-setting="noteSeconds">${[0,3,5,8,10,15,20,30].map(v=>option(v,v?`${v} seconds`:'Off',s.noteSeconds)).join('')}</select></label>
      <label class="fc-setting"><span>Answer staff notes with<small>A connected MIDI keyboard also works in either mode.</small></span><select data-fc-setting="answerMode">${option('name','Typed name and octave',s.answerMode)}${option('piano','On-screen piano',s.answerMode)}</select></label>
      <p class="fine">Settings save automatically. <a href="/api/export" download>Export a backup</a> includes the review history and your category selection.</p></section>`;
  }
  renderBrowse() {
    this.root.querySelector('#fc-content').innerHTML=`<section class="card"><h2>Cards in your selection</h2><p>Browsing does not affect the review schedule.</p><label>Search cards<input id="fc-search" type="search" placeholder="e.g. quarter rest, F4, poco moto"></label><p class="fine" id="fc-search-count"></p><div id="fc-library"></div></section>`;
    const search=this.root.querySelector('#fc-search');search.addEventListener('input',()=>this.browseList(search.value));this.browseList('');
  }
  browseList(query) {
    const cards=this.data.cards.filter(c=>this.eligible(c)&&plain(c.front+' '+c.back+' '+(labels[c.category]||'')).toLowerCase().includes(query.toLowerCase()));
    this.root.querySelector('#fc-search-count').textContent=`${cards.length} matching cards${cards.length>60?' · showing the first 60; narrow the search to see others':''}`;
    this.root.querySelector('#fc-library').innerHTML=cards.slice(0,60).map(c=>`<details class="fc-library-card"><summary>${esc(plain(c.front))}</summary><p class="fine">${esc(labels[c.category]||c.category)} · ${c.direction==='forward'?'Identify / recall':'Reverse recall'}</p><div class="fc-front">${local(c.front).replaceAll('<img ','<img loading="lazy" ')}</div><div class="fc-back">${local(c.back).replaceAll('<img ','<img loading="lazy" ')}<p class="fc-explanation">${local(c.extra)}</p></div></details>`).join('');
  }
  async onClick(e) {
    const tab=e.target.closest('[data-fc-tab]')?.dataset.fcTab;
    if(tab){this.clearTimer();this.generation++;this.phase='idle';this.tab=tab;await this.load();return;}
    const piano=e.target.closest('[data-answer-midi]');if(piano&&this.phase==='question'){this.save({answer:{kind:'midi',value:Number(piano.dataset.answerMidi)}});return;}
    const mode=e.target.closest('[data-fc-mode]')?.dataset.fcMode;
    if(mode){this.data.settings.answerMode=mode;this.renderQuestion();this.api('flashcards/settings','PUT',{answerMode:mode}).catch(error=>this.notice(error.message,true));return;}
    const grade=e.target.closest('[data-fc-grade]')?.dataset.fcGrade;if(grade){this.save({grade,answer:{kind:'text',value:this.writtenAnswer||''}});return;}
    const action=e.target.closest('[data-fc]')?.dataset.fc;if(!action)return;
    if(['start','next'].includes(action))await this.begin();
    else if(action==='resume')await this.begin(true);
    else if(['stop','refresh'].includes(action)){this.clearTimer();this.generation++;this.phase='idle';await this.load();}
    else if(action==='reveal'&&this.phase==='question'){if(this.card.kind==='note')this.save({outcome:'reveal'});else this.revealTheory();}
    else if(action==='retry')this.save(null,true);
    else if(action==='midi'){try{await this.midi.connect();}catch(error){this.notice(error.message||'MIDI permission was not granted. You can still type answers.',true);}}
    else if(action==='all-categories')this.setSettings({categories:null,autoAddCategories:true});
    else if(action==='no-categories')this.setSettings({categories:[],autoAddCategories:false});
    else if(action==='notes-only')this.setSettings({categories:['treble-notes','bass-notes'],autoAddCategories:false});
  }
  onChange(e) {
    const t=e.target,s=this.data.settings,key=t.dataset.fcSetting;
    if(key){let value=t.type==='checkbox'?t.checked:t.value;if(key==='throughLesson')value=value==='auto'?null:Number(value);if(['newPerDay','noteSeconds'].includes(key))value=Number(value);this.setSettings({[key]:value});}
    if(t.dataset.fcCategory){const current=this.data.selectedCategories??s.categories??this.data.categories;this.setSettings({categories:t.checked?[...new Set([...current,t.dataset.fcCategory])]:current.filter(id=>id!==t.dataset.fcCategory)});}
    if(t.dataset.fcPack)this.setSettings({songPacks:t.checked?[...s.songPacks,t.dataset.fcPack]:s.songPacks.filter(id=>id!==t.dataset.fcPack)});
    if(t.id==='fc-midi-device')this.midi.select(t.value);
  }
  revealTheory() {
    this.writtenAnswer=this.root.querySelector('#fc-theory-answer')?.value.trim()||'';
    this.textMatch=matchesTheoryAnswer(this.writtenAnswer,this.card.acceptedAnswers);
    this.phase='revealed';this.renderQuestion();
  }
  onSubmit(e) {
    if(e.target.id==='fc-theory-form'){e.preventDefault();this.revealTheory();return;}
    if(e.target.id!=='fc-answer-form')return;e.preventDefault();const value=new FormData(e.target).get('note').trim();
    if(!/^[a-g](?:#|b|♯|♭)?[0-8]$/i.test(value)){this.notice('Include a note letter and octave, for example F4.',true);return;}
    this.save({answer:{kind:'name',value}});
  }
}
