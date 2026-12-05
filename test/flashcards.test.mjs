import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {makeCards,defaultSettings,emptyReviews,schedule,queueFor,reviewDay,flashcardService} from '../flashcards.mjs';
import {noteOn,FlashcardMidi,answerPiano,matchesTheoryAnswer} from '../public/flashcard-input.js';
const notes=JSON.parse(await readFile(new URL('../content/anki/notes.json',import.meta.url),'utf8'));
const answers=JSON.parse(await readFile(new URL('../content/anki/answers.json',import.meta.url),'utf8'));
const cards=makeCards(notes,answers),START=Date.parse('2026-12-05T10:00:00Z');
async function fixture(t) {
  const directory=await mkdtemp(path.join(tmpdir(),'migs-flashcards-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  let time=START;const progress={activeLesson:6,completed:[1,2,3,4,5]};
  const build=()=>flashcardService({directory,notes,answers,progress:async()=>progress,now:()=>time});
  return {directory,service:build(),build,advance:ms=>time+=ms,progress};
}

test('all authored cards have stable identities; staff answers use exact octave MIDI pitches',()=>{
  assert.equal(cards.length,586);assert.equal(new Set(cards.map(c=>c.id)).size,cards.length);
  for(const [id,midi] of [['treble-c4',60],['treble-f5',77],['bass-f2',41],['bass-f3',53],['bass-c4',60]]) {
    const c=cards.find(c=>c.id===id+':forward');assert.equal(c.noteMidi,midi);assert.equal(c.kind,'note');assert.match(c.front,/include the octave,/);
    assert.equal(cards.find(c=>c.id===id+':reverse').kind,'recall');
  }
  assert.ok(cards.every(c=>c.front&&c.back&&c.category));
});
test('FSRS learning, relearning, serialization and successful reviews produce finite later dates',()=>{
  const again=schedule(null,'again',START),good=schedule(null,'good',START),easy=schedule(null,'easy',START);
  assert.equal(again.due-START,60000);assert.equal(good.due-START,600000);assert.ok(easy.due>good.due);
  const graduated=schedule(JSON.parse(JSON.stringify(good)),'good',good.due);
  assert.equal(graduated.memory.state,2);assert.ok(graduated.due-good.due>=86400000);
  const failed=schedule(graduated,'again',graduated.due);assert.equal(failed.memory.lapses,1);assert.equal(failed.due-graduated.due,600000);
  assert.throws(()=>schedule(null,'invalid',START));
});
test('category checkboxes combine with lesson progress, directions and explicit future opt-in',async t=>{
  const {service,progress}=await fixture(t);let d=await service.overview();assert.equal(d.stats.selected,74);assert.equal(d.reached,6);
  d=await service.settings({categories:['treble-notes','rests'],direction:'forward'});
  assert.ok(d.queue.every(id=>['treble-notes','rests'].includes(cards.find(c=>c.id===id).category)));
  const old=d.stats.selected;progress.activeLesson=7;d=await service.overview();assert.ok(d.stats.selected>old);
  d=await service.settings({categories:[]});assert.equal(d.queue.length,0);assert.equal(d.stats.selected,0);
  d=await service.settings({categories:null,throughLesson:99,direction:'both'});assert.equal(d.stats.selected,586);
  d=await service.settings({throughLesson:6});assert.equal(d.stats.selected,74);
  d=await service.settings({songPacks:['fur-elise']});assert.ok(d.stats.selected>74);
  for(const bad of [{categories:['missing']},{categories:'rests'},{newPerDay:-1},{noteSeconds:2},{throughLesson:25},{direction:'invalid'},{songPacks:['other']},{unknown:true}])await assert.rejects(service.settings(bad),{status:400});
});
test('both directions are shuffled; the same fact never enters one daily queue twice',()=>{
  const state=emptyReviews(),result=queueFor(cards,state,6,START),selected=result.queue.map(id=>cards.find(c=>c.id===id));
  assert.equal(result.queue.length,10);assert.equal(new Set(selected.map(c=>c.factId)).size,10);
  assert.ok(selected.some(c=>c.direction==='forward'));assert.ok(selected.some(c=>c.direction==='reverse'));
  assert.equal(reviewDay(Date.parse('2026-12-05T23:30:00Z')),reviewDay(Date.parse('2026-12-06T09:00:00Z')));
});
test('exact-note answers, wrong octaves, timer expiry and reveals are graded on the server',async t=>{
  const {service,advance}=await fixture(t);
  await service.settings({categories:['treble-notes','bass-notes'],direction:'forward',newPerDay:100});
  const take=async()=>{const d=await service.overview();const c=cards.find(c=>c.id===d.queue[0]);return {c,a:await service.start(c.id)};};
  let {c,a}=await take();advance(1200);let r=await service.review({attemptId:a.attemptId,answer:{kind:'name',value:c.noteName.toLowerCase()}});assert.equal(r.grade,'good');assert.equal(r.outcome,'correct');
  ({c,a}=await take());r=await service.review({attemptId:a.attemptId,answer:{kind:'midi',value:c.noteMidi+12}});assert.equal(r.grade,'again');assert.equal(r.outcome,'incorrect');
  ({c,a}=await take());advance(5100);r=await service.review({attemptId:a.attemptId,answer:{kind:'midi',value:c.noteMidi},grade:'easy'});assert.equal(r.outcome,'timeout');assert.equal(r.grade,'again');
  ({c,a}=await take());await assert.rejects(service.review({attemptId:a.attemptId,answer:{kind:'name',value:'C'}}),{status:400});
  r=await service.review({attemptId:a.attemptId,outcome:'reveal',grade:'easy'});assert.equal(r.outcome,'revealed');assert.equal(r.grade,'again');
});
test('retries are idempotent, stale attempts cannot overwrite reviews, state survives restart and category removal',async t=>{
  const {service,build,directory}=await fixture(t);await service.settings({categories:['treble-notes'],direction:'forward'});
  const d=await service.overview(),id=d.queue[0],c=cards.find(c=>c.id===id),a=await service.start(id),b=await service.start(id);
  const answer={attemptId:a.attemptId,answer:{kind:'midi',value:c.noteMidi}};
  const results=await Promise.all([service.review(answer),service.review(answer)]);assert.deepEqual(results[0],results[1]);
  await assert.rejects(service.review({attemptId:b.attemptId,answer:{kind:'midi',value:c.noteMidi}}),{status:409});
  const saved=await service.snapshot();assert.equal(saved.reviews.length,1);
  await service.settings({categories:[]});assert.equal((await service.overview()).stats.selected,0);
  const restarted=build();assert.deepEqual(await restarted.review(answer),results[0]);
  await restarted.settings({categories:['treble-notes']});assert.deepEqual((await restarted.snapshot()).cards,saved.cards);
  assert.equal(JSON.parse(await readFile(path.join(directory,'flashcards.json'),'utf8')).reviews.length,1);
  assert.ok(JSON.parse(await readFile(path.join(directory,'flashcards.previous.json'),'utf8')).cards[id]);
});
test('daily new limit is global across filters, due reviews remain available, siblings return on another day',async t=>{
  const {service,advance}=await fixture(t);await service.settings({newPerDay:1,categories:['treble-notes']});
  let d=await service.overview();const c=cards.find(c=>c.id===d.queue[0]),a=await service.start(c.id);
  await service.review(c.kind==='note'?{attemptId:a.attemptId,outcome:'reveal'}:{attemptId:a.attemptId,grade:'again'});
  d=await service.overview();assert.equal(d.stats.newAvailable,0);assert.equal(d.stats.buried,1);assert.ok(!d.queue.includes(c.factId+':'+(c.direction==='forward'?'reverse':'forward')));
  await service.settings({categories:['bass-notes']});assert.equal((await service.overview()).stats.newAvailable,0);
  await service.settings({categories:['treble-notes']});advance(60001);d=await service.overview();assert.equal(d.stats.due,1);assert.equal(d.queue[0],c.id);
  advance(86400000);d=await service.overview();assert.equal(d.stats.buried,0);assert.equal(d.stats.newRemaining,1);
});
test('MIDI checks note-on messages, ignores release/controls, handles devices and removes listeners',async()=>{
  assert.equal(noteOn([144,60,90]),60);assert.equal(noteOn([159,77,1]),77);
  for(const d of [[144,60,0],[128,60,90],[176,64,127],[144,128,90],[144,60],[]])assert.equal(noteOn(d),null);
  const port=Object.assign(new EventTarget(),{id:'piano',name:'Test keys',state:'connected'}),access=Object.assign(new EventTarget(),{inputs:new Map([['piano',port]])});
  const prior=Object.getOwnPropertyDescriptor(globalThis,'navigator');Object.defineProperty(globalThis,'navigator',{configurable:true,value:{requestMIDIAccess:async options=>{assert.equal(options.sysex,false);return access;}}});
  try {
    const received=[],statuses=[],input=new FlashcardMidi({onNote:n=>received.push(n),onStatus:ports=>statuses.push(ports.length)});
    await input.connect();const emit=data=>{const e=new Event('midimessage');e.data=new Uint8Array(data);port.dispatchEvent(e);};
    emit([144,60,90]);emit([144,60,90]);emit([144,60,0]);emit([144,60,90]);emit([176,64,127]);assert.deepEqual(received,[60,60]);
    port.state='disconnected';access.dispatchEvent(new Event('statechange'));emit([144,62,90]);assert.deepEqual(received,[60,60]);assert.equal(statuses.at(-1),0);
    port.state='connected';access.dispatchEvent(new Event('statechange'));input.destroy();emit([144,64,90]);assert.equal(received.length,2);
    assert.match(answerPiano('bass'),/data-answer-midi="41"/);assert.match(answerPiano('treble'),/data-answer-midi="81"/);
  }finally{if(prior)Object.defineProperty(globalThis,'navigator',prior);else delete globalThis.navigator;}
});

test('starter categories grow with later lessons; explicit exclusions and existing reviews survive restart',async t=>{
  const {service,progress,build}=await fixture(t);
  const starter=['treble-notes','bass-notes','staff-basics','clefs','duration','rests','meter'];
  let d=await service.settings({categories:starter,autoAddCategories:true});
  assert.equal(d.settings.autoCategoriesFrom,6);assert.equal(d.stats.selected,49);
  assert.equal(d.selectedCategories.includes('scales'),false);assert.equal(d.selectedCategories.includes('chords'),false);
  const first=d.cards.find(c=>c.id===d.queue[0]),attempt=await service.start(first.id);
  await service.review(first.kind==='note'?{attemptId:attempt.attemptId,answer:{kind:'midi',value:first.noteMidi}}:{attemptId:attempt.attemptId,grade:'good'});
  const original=await service.snapshot();
  progress.activeLesson=7;d=await service.overview();assert.ok(d.selectedCategories.includes('scales'));assert.equal(d.selectedCategories.includes('chords'),false);
  progress.activeLesson=8;d=await service.overview();assert.ok(d.selectedCategories.includes('chords'));assert.equal(d.stats.newToday,1);
  // Unchecking an automatically added topic must override automatic selection.
  d=await service.settings({categories:d.selectedCategories.filter(id=>id!=='chords')});assert.equal(d.selectedCategories.includes('chords'),false);
  progress.activeLesson=12;const restarted=build();d=await restarted.overview();
  assert.equal(d.selectedCategories.includes('chords'),false);assert.ok(d.selectedCategories.includes('keys'));
  assert.deepEqual((await restarted.snapshot()).cards,original.cards);assert.deepEqual((await restarted.snapshot()).reviews,original.reviews);
  // Re-enabling a topic removes its exclusion.
  d=await restarted.settings({categories:[...d.selectedCategories,'chords']});assert.ok(d.selectedCategories.includes('chords'));assert.equal(d.settings.excludedCategories.includes('chords'),false);
  // Turning automatic mode off freezes the selected topics.
  const selected=d.selectedCategories;d=await restarted.settings({autoAddCategories:false});assert.deepEqual(d.selectedCategories,selected);
  d=await restarted.settings({throughLesson:24});assert.deepEqual(d.selectedCategories,selected);
  await assert.rejects(service.settings({autoAddCategories:'yes'}),{status:400});
  await assert.rejects(service.settings({autoCategoriesFrom:0}),{status:400});
});

test('disabling automatic categories from an all-category deck preserves only currently available topics',async t=>{
  const {service,progress}=await fixture(t);let d=await service.settings({autoAddCategories:false});
  assert.ok(Array.isArray(d.settings.categories));assert.equal(d.selectedCategories.includes('scales'),false);
  progress.activeLesson=7;d=await service.overview();assert.equal(d.selectedCategories.includes('scales'),false);
});

test('short theory answers have valid card IDs and accept spelling variants without keyword-only matches',()=>{
  const ids=new Set(cards.map(c=>c.id));
  for(const [id,variants] of Object.entries(answers)) {assert.ok(ids.has(id),id);assert.ok(variants.length);assert.ok(variants.every(v=>typeof v==='string'&&v.trim()));}
  for(const [id,text] of [['treble-clef-name:forward',' TREBLE CLEF! '],['treble-clef-name:forward','G-clef'],['bass-clef-name:forward','f clef'],['quarter-note-shape:forward','crotchet'],['quarter-rest-shape:forward','quarter rest'],['staff-lines:forward','5']])assert.equal(matchesTheoryAnswer(text,answers[id]),true,id);
  assert.equal(matchesTheoryAnswer('bass clef',answers['treble-clef-name:forward']),false);
  assert.equal(matchesTheoryAnswer('treble clef',answers['treble-clef-alias:forward']),false,'alternative-name card must ask for the alternative');
  assert.equal(matchesTheoryAnswer('G clef',answers['treble-clef-alias:forward']),true);
  assert.equal(matchesTheoryAnswer('F clef',answers['bass-clef-alias:forward']),true);
  assert.equal(matchesTheoryAnswer('F',answers['bass-anchor:forward']),false,'anchor pitch requires octave');
  assert.equal(matchesTheoryAnswer('My explanation',[]),null);
  for(const clef of ['treble','bass']) {
    assert.equal(cards.find(c=>c.id===clef+'-clef-name:forward').factId,cards.find(c=>c.id===clef+'-clef-alias:forward').factId);
    assert.equal(notes.find(n=>n.id===clef+'-clef-name').back,clef==='treble'?'Treble clef.':'Bass clef.');
  }
});
test('written theory responses are persisted, validated, and keep clef aliases separated from identification',async t=>{
  const {directory,advance}=await fixture(t);
  let time=START;
  const subset=notes.filter(n=>['treble-clef-name','treble-clef-alias'].includes(n.id));
  const service=flashcardService({directory,notes:subset,answers,progress:async()=>({activeLesson:6}),now:()=>time});
  await service.settings({direction:'forward'});let d=await service.overview();const c=d.cards.find(c=>c.id===d.queue[0]);
  const a=await service.start(c.id),text=c.acceptedAnswers[0];
  await assert.rejects(service.review({attemptId:a.attemptId,grade:'good',answer:{kind:'text',value:'x'.repeat(2001)}}),{status:400});
  const result=await service.review({attemptId:a.attemptId,grade:'good',answer:{kind:'text',value:text}});
  assert.equal(result.answerText,text);assert.equal(result.textMatch,true);
  assert.equal((await service.overview()).stats.buried,1);
  const saved=await service.snapshot();assert.equal(saved.reviews[0].answerText,text);
  time+=86400000;d=await service.overview();assert.equal(d.stats.buried,0);
});
