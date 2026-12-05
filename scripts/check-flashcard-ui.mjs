// Headless Chrome verification against an isolated server and throwaway progress.
// Node 22+ and Chrome are required. Screenshots go to a temporary directory.
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm,cp,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const temp=await mkdtemp(path.join(tmpdir(),'migs-flashcard-ui-'));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const chromePath=process.env.MIGS_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let server,chrome,ws;
async function poll(fn,label) { for(let i=0;i<100;i++){try{const value=await fn();if(value)return value;}catch{}await delay(100);}throw Error('Timed out: '+label); }
try {
  if (process.env.MIGS_QA_SONGS) {
    await mkdir(path.join(temp,'data'),{recursive:true});
    await cp(process.env.MIGS_QA_SONGS,path.join(temp,'data/songs'),{recursive:true});
  }
  let serverOutput='';
  server=spawn(process.execPath,['server.mjs'],{cwd:root,env:{...process.env,PORT:'0',MIGS_DATA_DIR:path.join(temp,'data')},stdio:['ignore','pipe','pipe']});
  server.stdout.on('data',chunk=>serverOutput+=chunk);
  const base=await poll(()=>serverOutput.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0],'local server');
  await fetch(base+'/api/settings',{method:'PUT',headers:{'Content-Type':'application/json','X-Migs-Local':'1'},body:JSON.stringify({melodyTempo:37})});
  chrome=spawn(chromePath,['--headless','--disable-gpu','--no-first-run','--disable-background-networking','--mute-audio','--autoplay-policy=no-user-gesture-required','--remote-debugging-port=0',`--user-data-dir=${path.join(temp,'chrome')}`,'about:blank'],{stdio:'ignore'});
  const port=await poll(async()=>Number((await readFile(path.join(temp,'chrome/DevToolsActivePort'),'utf8')).split('\n')[0]),'Chrome');
  const targets=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  let serial=0;const pending=new Map();
  ws.onmessage=({data})=>{const message=JSON.parse(data);const request=pending.get(message.id);if(request){pending.delete(message.id);clearTimeout(request.timer);message.error?request.reject(Error(JSON.stringify(message.error))):request.resolve(message.result);}};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},10000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});
  const evaluate=async expression=>{const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value;};
  const enter=async()=>{await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});};
  await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1800,deviceScaleFactor:1,mobile:false});
  const request=async(endpoint,method='GET',data)=>{const r=await fetch(base+'/api/'+endpoint,{method,headers:method==='GET'?{}:{'Content-Type':'application/json','X-Migs-Local':'1'},...(data?{body:JSON.stringify(data)}:{})});const result=await r.json();assert.ok(r.ok,JSON.stringify(result));return result;};
  await request('active','PUT',{lessonId:6});
  await request('flashcards/settings','PUT',{categories:['treble-notes','bass-notes'],direction:'forward',newPerDay:30,noteSeconds:0});
  const errors=[];const previousMessage=ws.onmessage;ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);previousMessage(e);};await send('Runtime.enable');
  await send('Page.navigate',{url:base+'/#flashcards'});
  await poll(()=>evaluate('!!document.querySelector("[data-fc=start]")'),'flashcards page');
  assert.match(await evaluate('document.querySelector("h1").textContent'),/Theory flashcards/);
  await evaluate('document.querySelector("[data-fc=start]").click()');
  await poll(()=>evaluate('!!document.querySelector("#fc-answer")'),'note question');
  await writeFile(path.join(temp,'note-question.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  let overview=await request('flashcards'),card=overview.cards.find(c=>c.id===overview.queue[0]);
  await evaluate(`{document.querySelector('#fc-answer').value=${JSON.stringify(card.noteName)};document.querySelector('#fc-answer').focus();}`);
  await enter();
  await poll(()=>evaluate('document.querySelector(".fc-result")?.textContent==="Correct"'),'typed answer');
  let saved=await request('flashcards');assert.equal(saved.history[0].outcome,'correct');
  await evaluate('document.querySelector("[data-fc=next]").click()');await poll(()=>evaluate('!!document.querySelector("#fc-answer")'),'second note');
  await evaluate('document.querySelector("[data-fc-mode=piano]").click()');
  await poll(()=>evaluate('!!document.querySelector(".fc-piano")'),'piano answer');
  overview=await request('flashcards');card=overview.cards.find(c=>c.id===overview.queue[0]);
  await writeFile(path.join(temp,'piano-answer.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await evaluate(`document.querySelector('[data-answer-midi="${card.noteMidi}"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await poll(()=>evaluate('document.querySelector(".fc-result")?.textContent==="Correct"'),'piano answer saved');
  await evaluate('document.querySelector("[data-fc-tab=settings]").click()');await poll(()=>evaluate('!!document.querySelector("[data-fc-category=rests]")'),'settings');
  await evaluate('document.querySelector("[data-fc-category=rests]").click()');
  await poll(async()=>(await request('flashcards')).settings.categories.includes('rests'),'category saved');
  await poll(()=>evaluate('!document.querySelector("[data-fc-category=rests]").disabled'),'settings controls');
  await writeFile(path.join(temp,'deck-settings.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await evaluate('window.__oldDocument=true');await send('Page.reload');await poll(()=>evaluate('!window.__oldDocument&&!!document.querySelector("[data-fc=start]")'),'reload');
  saved=await request('flashcards');assert.ok(saved.settings.categories.includes('rests'));assert.equal(saved.history.length,2);
  // Timed recognition must save Again automatically.
  await request('flashcards/settings','PUT',{categories:['bass-notes'],direction:'forward',noteSeconds:3,answerMode:'name'});
  await evaluate('document.querySelector("[data-fc=refresh]").click()');await poll(()=>evaluate('!!document.querySelector("[data-fc=start]")'),'reload selection');
  await evaluate('document.querySelector("[data-fc=start]").click()');
  await poll(()=>evaluate('!!document.querySelector("#fc-clock")'),'timer');
  await poll(()=>evaluate('document.querySelector(".fc-result")?.textContent.includes("Time limit reached")'),'automatic timeout');
  saved=await request('flashcards');assert.equal(saved.history[0].grade,'again');assert.equal(saved.history[0].outcome,'timeout');
  // Simulate an actual Web MIDI input port, using the browser's event path.
  await request('flashcards/settings','PUT',{noteSeconds:0});
  await evaluate(`{const port=Object.assign(new EventTarget(),{id:'test-input',name:'Simulated piano',state:'connected'});window.__midiPort=port;const access=Object.assign(new EventTarget(),{inputs:new Map([['test-input',port]])});Object.defineProperty(navigator,'requestMIDIAccess',{configurable:true,value:async()=>access});document.querySelector('.fc-midi').open=true;document.querySelector('[data-fc=midi]').click();}`);
  await poll(()=>evaluate('document.querySelector("#fc-midi-device")?.value==="test-input"'),'MIDI connected');
  await evaluate('document.querySelector("[data-fc=next]").click()');await poll(()=>evaluate('!!document.querySelector("#fc-answer")'),'MIDI question');
  overview=await request('flashcards');card=overview.cards.find(c=>c.id===overview.queue[0]);
  await evaluate(`{const e=new Event('midimessage');e.data=new Uint8Array([144,${card.noteMidi},80]);window.__midiPort.dispatchEvent(e);}`);
  await poll(()=>evaluate('document.querySelector(".fc-result")?.textContent==="Correct"'),'MIDI answer');
  saved=await request('flashcards');assert.equal(saved.history[0].answer,card.noteMidi);
  // Theory cards reveal their answer and accept a rating; reverse cards stay independent.
  await request('flashcards/settings','PUT',{categories:['rests'],direction:'both'});
  await evaluate('document.querySelector("[data-fc=next]").click()');await poll(()=>evaluate('!!document.querySelector("[data-fc=reveal]")&&!document.querySelector("#fc-answer")'),'theory question');
  await evaluate('document.querySelector("[data-fc=reveal]").click()');await poll(()=>evaluate('!!document.querySelector("[data-fc-grade=good]")'),'ratings');
  await writeFile(path.join(temp,'theory-answer.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await evaluate('document.querySelector("[data-fc-grade=good]").click()');await poll(()=>evaluate('!!document.querySelector("[data-fc=reveal]")||!!document.querySelector("[data-fc=start]")'),'rating advances automatically');
  assert.equal(await evaluate('!!document.querySelector("[data-fc=next]")'),false);
  const backup=await request('export');assert.equal(backup.flashcards.reviews.length,5);
  // Pausing an unanswered timed question must not turn into a hidden-tab failure.
  await request('flashcards/settings','PUT',{throughLesson:99,categories:['treble-notes'],direction:'forward',noteSeconds:3});
  await evaluate('document.querySelector("[data-fc-tab=study]").click()');await poll(()=>evaluate('!!document.querySelector("[data-fc=start]")'),'refresh note selection');
  await evaluate('document.querySelector("[data-fc=start]").click()');await poll(()=>evaluate('!!document.querySelector("#fc-answer")'),'pause question');
  await evaluate(`{window.__hidden=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__hidden});document.dispatchEvent(new Event('visibilitychange'));}`);
  await poll(()=>evaluate('!!document.querySelector("[data-fc=resume]")'),'paused');
  await delay(3200);assert.equal((await request('flashcards')).history.length,5);
  await evaluate(`{window.__hidden=false;document.dispatchEvent(new Event('visibilitychange'));document.querySelector('[data-fc=resume]').click();}`);
  await poll(()=>evaluate('!!document.querySelector("#fc-answer")'),'resumed');
  // Lose a response after the server saves: retry must not duplicate the review.
  await evaluate(`{window.__realFetch=window.fetch;window.__loseReview=true;window.fetch=async(...args)=>{const response=await window.__realFetch(...args);if(window.__loseReview&&String(args[0]).endsWith('/api/flashcards/review')){window.__loseReview=false;throw Error('Simulated lost response');}return response;};document.querySelector('[data-fc=reveal]').click();}`);
  await poll(()=>evaluate('!!document.querySelector("[data-fc=retry]")'),'save retry');
  assert.equal((await request('flashcards')).history.length,6);
  await evaluate('document.querySelector("[data-fc=retry]").click()');await poll(()=>evaluate('!!document.querySelector(".fc-result")'),'retry result');
  assert.equal((await request('flashcards')).history.length,6);
  await evaluate('window.fetch=window.__realFetch;delete document.hidden');
  await request('flashcards/settings','PUT',{throughLesson:6,categories:['rests'],direction:'both',noteSeconds:0});
  // Browse and small screens; never change the learner's real review files.
  await evaluate('document.querySelector("[data-fc-tab=browse]").click()');await poll(()=>evaluate('!!document.querySelector("#fc-search")'),'browse');
  await evaluate(`{const s=document.querySelector('#fc-search');s.value='rest';s.dispatchEvent(new Event('input',{bubbles:true}));}`);
  assert.ok(await evaluate('document.querySelectorAll(".fc-library-card").length')>0);
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
  await evaluate('document.querySelector("[data-fc-tab=settings]").click()');await poll(()=>evaluate('!!document.querySelector("[data-fc-category=rests]")'),'mobile settings');
  assert.ok(await evaluate('document.documentElement.scrollWidth<=window.innerWidth'));
  await writeFile(path.join(temp,'mobile-settings.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  // Automatic category progression is reflected by the live controls.
  await request('flashcards/settings','PUT',{throughLesson:null});
  await evaluate('document.querySelector("[data-fc-tab=settings]").click()');await poll(()=>evaluate('!!document.querySelector("[data-fc-setting=autoAddCategories]")'),'automatic category control');
  await evaluate('document.querySelector("[data-fc-setting=autoAddCategories]").click()');
  await poll(async()=>(await request('flashcards')).settings.autoAddCategories,'automatic mode saved');
  await poll(()=>evaluate('!document.querySelector("[data-fc-setting=autoAddCategories]").disabled'),'automatic settings saved');
  await request('active','PUT',{lessonId:7});
  await evaluate('document.querySelector("[data-fc-tab=settings]").click()');
  await poll(()=>evaluate('document.querySelector("[data-fc-category=scales]")?.checked'),'scales automatically selected');
  await evaluate('document.querySelector("[data-fc-category=scales]").click()');
  await poll(async()=>(await request('flashcards')).settings.excludedCategories.includes('scales'),'manual exclusion saved');
  await poll(()=>evaluate('!document.querySelector("[data-fc-category=scales]").disabled'),'exclusion controls saved');
  await request('active','PUT',{lessonId:8});
  await evaluate('document.querySelector("[data-fc-tab=settings]").click()');
  await poll(()=>evaluate('document.querySelector("[data-fc-category=chords]")?.checked'),'chords automatically selected');
  assert.equal(await evaluate('document.querySelector("[data-fc-category=scales]").checked'),false);
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1800,deviceScaleFactor:1,mobile:false});
  await writeFile(path.join(temp,'automatic-categories.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  // Written theory answers, including explicit clef names, are shown and saved.
  await request('flashcards/settings','PUT',{categories:['clefs'],direction:'forward',autoAddCategories:false});
  await evaluate('document.querySelector("[data-fc-tab=study]").click()');await poll(()=>evaluate('!!document.querySelector("[data-fc=start]")'),'typed theory selection');
  let matchedTyped=false,comparedWritten=false;
  for(let i=0;i<5;i++) {
    const data=await request('flashcards');if(!data.queue.length)break;
    const next=data.cards.find(c=>c.id===data.queue[0]),answer=next.acceptedAnswers.length?next.acceptedAnswers[0]:'Treble staff above bass staff <script>not code</script>';
    if(i===0)await evaluate('document.querySelector("[data-fc=start]").click()');
    await poll(()=>evaluate('!!document.querySelector("[data-fc=reveal]")'),'theory question');
    if(next.acceptedAnswers.length) {
    await evaluate(`document.querySelector('#fc-theory-answer').value=${JSON.stringify(answer)}`);
    if(i===0) {
      await evaluate(`{window.__hidden=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__hidden});document.dispatchEvent(new Event('visibilitychange'));window.__hidden=false;document.querySelector('[data-fc=resume]').click();}`);
      await poll(()=>evaluate('!!document.querySelector("#fc-theory-answer")'),'written draft resumed');
      assert.equal(await evaluate('document.querySelector("#fc-theory-answer").value'),answer);
      await evaluate('delete document.hidden');
      await writeFile(path.join(temp,'typed-theory-question.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
    }
    await evaluate('document.querySelector("#fc-theory-answer").focus()');await enter();
    await poll(()=>evaluate('!!document.querySelector(".fc-written")'),'written comparison');
    assert.equal(await evaluate('document.querySelector(".fc-written p").textContent'),answer);
    assert.equal(await evaluate('document.querySelectorAll(".fc-written script").length'),0);
    assert.equal(await evaluate('document.querySelector(".fc-text-match")?.textContent'),'Correct.');matchedTyped=true;
    } else {assert.equal(await evaluate('!!document.querySelector("#fc-theory-answer")'),false);await evaluate('document.querySelector("[data-fc=reveal]").click()');comparedWritten=true;}
    if(i===0)await writeFile(path.join(temp,'typed-theory-answer.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
    const grade=['again','hard','good','easy','good'][i];
    // The failed save must stay put; a retry confirms it once and then advances.
    if(i===0)await evaluate(`{window.__loseReview=true;window.fetch=async(...args)=>{const response=await window.__realFetch(...args);if(window.__loseReview&&String(args[0]).endsWith('/api/flashcards/review')){window.__loseReview=false;throw Error('Simulated lost rating response');}return response;};}`);
    await evaluate(`document.querySelector('[data-fc-grade="${grade}"]').click()`);
    if(i===0) {
      await poll(()=>evaluate('!!document.querySelector("[data-fc=retry]")'),'rating save retry');
      assert.equal(await evaluate('!!document.querySelector("#fc-theory-answer")'),false,'failed save must not advance');
      assert.equal((await request('flashcards')).history.length,data.history.length+1);
      await evaluate('document.querySelector("[data-fc=retry]").click()');
    }
    await poll(()=>evaluate('!!document.querySelector("[data-fc=reveal]")||!!document.querySelector("[data-fc=start]")'),'written rating advances');
    if(i===0)await evaluate('window.fetch=window.__realFetch');
    assert.equal(await evaluate('!!document.querySelector("[data-fc=next]")'),false,'no extra confirmation after a rating');
    const updated=await request('flashcards'),latest=updated.history[0];
    assert.equal(updated.history.length,data.history.length+1,'exactly one saved review');
    assert.equal(latest.cardId,next.id);assert.equal(latest.grade,grade);
    assert.equal(latest.answerText,next.acceptedAnswers.length?answer:'');assert.equal(latest.textMatch,next.acceptedAnswers.length?true:null);
    if(!updated.queue.length)assert.match(await evaluate('document.querySelector("#fc-question").textContent'),/No cards due/);
  }
  assert.ok(matchedTyped);assert.ok(comparedWritten);
  // Reverse staff questions: select a space/line, then check. There is no text field.
  await request('flashcards/settings','PUT',{throughLesson:12,categories:['treble-notes','bass-notes'],direction:'reverse',noteSeconds:0,newPerDay:100});
  await evaluate('document.querySelector("[data-fc-tab=study]").click()');await poll(()=>evaluate('!!document.querySelector("[data-fc=start]")'),'staff selection');
  await evaluate('document.querySelector("[data-fc=start]").click()');await poll(()=>evaluate('!!document.querySelector(".fc-staff-answer")'),'interactive staff');
  overview=await request('flashcards');card=overview.cards.find(c=>c.id===overview.queue[0]);
  assert.equal(await evaluate('!!document.querySelector("#fc-theory-answer")'),false);
  assert.equal(await evaluate('document.querySelector("[data-fc=check-position]").disabled'),true);
  await evaluate(`document.querySelector('[data-staff-step="${card.staffStep}"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await evaluate('document.querySelector("[data-fc=raise-position]").click();document.querySelector("[data-fc=lower-position]").click()');
  assert.equal(await evaluate('Number(document.querySelector("[data-staff-step][aria-pressed=true]").dataset.staffStep)'),card.staffStep);
  await writeFile(path.join(temp,'staff-placement.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await evaluate('document.querySelector("[data-fc=check-position]").click()');await poll(()=>evaluate('document.querySelector(".fc-result")?.textContent==="Correct"'),'staff correct');
  await evaluate('document.querySelector("[data-fc=next]").click()');await poll(()=>evaluate('!!document.querySelector("[data-fc=check-position]")'),'next staff');
  overview=await request('flashcards');card=overview.cards.find(c=>c.id===overview.queue[0]);
  await evaluate(`document.querySelector('[data-staff-step="${card.staffStep+1}"]').dispatchEvent(new MouseEvent('click',{bubbles:true}));document.querySelector('[data-fc=check-position]').click()`);
  await poll(()=>evaluate('document.querySelector(".fc-result")?.textContent.startsWith("Incorrect")'),'staff adjacent space incorrect');
  assert.ok(await evaluate('!!document.querySelector(".fc-position-correct")&&!!document.querySelector(".fc-position-wrong")'));
  await writeFile(path.join(temp,'staff-correction.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  // Keyboard pictures accept a note name without an octave via an actual Enter key.
  await request('flashcards/settings','PUT',{categories:['keyboard-notes'],direction:'forward'});
  await evaluate('document.querySelector("[data-fc=next]").click()');await poll(()=>evaluate('!!document.querySelector("#fc-answer")'),'keyboard name');
  overview=await request('flashcards');card=overview.cards.find(c=>c.id===overview.queue[0]);
  assert.equal(card.kind,'key-name');assert.ok(await evaluate('!!document.querySelector("img.keyboard-diagram")'));
  await writeFile(path.join(temp,'keyboard-name.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await evaluate(`document.querySelector('#fc-answer').value=${JSON.stringify(card.acceptedAnswers.at(-1))};document.querySelector('#fc-answer').focus()`);await enter();
  await poll(()=>evaluate('document.querySelector(".fc-result")?.textContent==="Correct"'),'keyboard named');
  await request('flashcards/settings','PUT',{direction:'reverse'});
  await evaluate('document.querySelector("[data-fc=next]").click()');await poll(()=>evaluate('!!document.querySelector(".fc-keyboard-answer")'),'find keyboard key');
  overview=await request('flashcards');card=overview.cards.find(c=>c.id===overview.queue[0]);
  assert.equal(card.kind,'key-location');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
  assert.ok(await evaluate('document.documentElement.scrollWidth<=window.innerWidth'));
  assert.ok(await evaluate('{const svg=document.querySelector(".fc-keyboard-answer");svg.getBoundingClientRect().width/Number(svg.dataset.whiteCount)>=28}'),'touch keys retain usable width');
  await writeFile(path.join(temp,'mobile-key-location.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await evaluate(`document.querySelector('[data-answer-midi="${card.keyboard.target}"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  await poll(()=>evaluate('document.querySelector(".fc-result")?.textContent==="Correct"'),'keyboard clicked');
  await evaluate('document.querySelector("[data-fc=next]").click()');await poll(()=>evaluate('!!document.querySelector(".fc-keyboard-answer")'),'keyboard MIDI question');
  overview=await request('flashcards');card=overview.cards.find(c=>c.id===overview.queue[0]);
  await evaluate(`{const e=new Event('midimessage');e.data=new Uint8Array([144,${card.keyboard.pitchClass+36},80]);window.__midiPort.dispatchEvent(e);}`);
  await poll(()=>evaluate('document.querySelector(".fc-result")?.textContent==="Correct"'),'keyboard MIDI accepts another octave');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1800,deviceScaleFactor:1,mobile:false});
  await evaluate('document.querySelector("[data-fc=stop]").click()');await poll(()=>evaluate('!!document.querySelector("[data-fc=start]")'),'ready counts');
  overview=await request('flashcards');const stats=overview.stats;
  assert.equal(overview.queue.length,stats.newAvailable+stats.learning+stats.review);
  assert.equal(await evaluate('document.querySelector(".fc-counts").textContent.trim()'),`${stats.newAvailable} New${stats.learning} Learning${stats.review} Due${stats.reviewedToday} answered today`);
  assert.equal(await evaluate('document.querySelector("#fc-question").textContent.includes("Next scheduled review")'),false,'no future-review warning when cards are ready');
  await writeFile(path.join(temp,'study-counts.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  // Leaving the flashcard route disposes its MIDI listener.
  const count=(await request('flashcards')).history.length;
  await evaluate('location.hash="#today"');await poll(()=>evaluate('!!document.querySelector("#lesson-study")'),'lesson still works');
  await evaluate(`{const e=new Event('midimessage');e.data=new Uint8Array([144,60,80]);window.__midiPort.dispatchEvent(e);}`);
  assert.equal((await request('flashcards')).history.length,count);assert.deepEqual(errors,[]);
  console.log('Flashcards: typed and piano answers, timeout, simulated MIDI, ratings, category persistence, backup, browsing and mobile layout passed.');
  console.log('Screenshots: '+temp);
} finally {
  ws?.close(); chrome?.kill('SIGTERM'); server?.kill('SIGTERM');
  await delay(400);
  await rm(path.join(temp,'chrome'),{recursive:true,force:true,maxRetries:3});
  await rm(path.join(temp,'data'),{recursive:true,force:true,maxRetries:3});
}
