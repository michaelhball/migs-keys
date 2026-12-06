import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {freeStudyService} from '../free-study.mjs';
import {flashcardService} from '../flashcards.mjs';
import {pickFreeNote} from '../public/free-study.js';
const notes=JSON.parse(await readFile(new URL('../content/anki/notes.json',import.meta.url),'utf8'));
async function fixture(t) {
  const directory=await mkdtemp(path.join(tmpdir(),'migs-free-study-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const p={activeLesson:7,completed:[1,2,3,4,5,6]};let time=1000000;
  const args={directory,notes,progress:async()=>p,now:()=>time};
  return {directory,p,build:()=>freeStudyService(args),service:freeStudyService(args),srs:flashcardService(args),advance:ms=>time+=ms};
}
test('free study includes every covered reading card regardless of review filters and limits',async t=>{
  const {service,srs,p}=await fixture(t);await srs.settings({categories:[],direction:'reverse',newPerDay:0});const before=await srs.snapshot();
  const treble=await service.overview();assert.ok(treble.pool.length>0);assert.ok(treble.pool.every(c=>c.kind==='note'&&c.clef==='treble'&&c.direction==='forward'&&c.lesson<=7));
  assert.equal((await srs.overview()).queue.length,0);
  let bass=await service.settings({clef:'bass'});assert.ok(bass.pool.length>0);assert.ok(bass.pool.every(c=>c.clef==='bass'));
  const both=await service.settings({clef:'both'});assert.equal(both.pool.length,treble.pool.length+bass.pool.length);
  p.activeLesson=12;assert.ok((await service.overview()).pool.length>both.pool.length);
  const all=await service.settings({scope:'all'});assert.ok(all.pool.length>(await service.settings({scope:'covered'})).pool.length);
  assert.deepEqual(await srs.snapshot(),before);
});
test('each random draw samples the entire pool with replacement, including an immediate repeat',()=>{
  const pool=['C4','D4','E4'];assert.equal(pickFreeNote(pool,()=>0),'C4');assert.equal(pickFreeNote(pool,()=>0),'C4');
  assert.equal(pickFreeNote(pool,()=>.5),'D4');assert.equal(pickFreeNote(pool,()=>.9999),'E4');assert.equal(pickFreeNote([],()=>0),null);
  assert.deepEqual(pool,['C4','D4','E4']);
});
test('free answers persist separately, check octaves and accept unlimited repeats without changing FSRS',async t=>{
  const {service,srs,build,advance,directory}=await fixture(t);await srs.settings({categories:[],newPerDay:0});const before=await srs.snapshot();
  const d=await service.settings({seconds:3}),card=d.pool[0];
  let a=await service.start(card.id);advance(1000);let r=await service.answer({attemptId:a.attemptId,answer:{kind:'name',value:card.noteName}});assert.equal(r.outcome,'correct');
  assert.deepEqual(await service.answer({attemptId:a.attemptId,answer:{kind:'name',value:card.noteName}}),r);
  a=await service.start(card.id);r=await service.answer({attemptId:a.attemptId,answer:{kind:'midi',value:card.noteMidi+12}});assert.equal(r.outcome,'incorrect');
  a=await service.start(card.id);advance(3100);r=await service.answer({attemptId:a.attemptId,answer:{kind:'midi',value:card.noteMidi}});assert.equal(r.outcome,'timeout');
  a=await service.start(card.id);r=await service.answer({attemptId:a.attemptId,outcome:'reveal'});assert.equal(r.outcome,'revealed');
  assert.deepEqual(await srs.snapshot(),before);assert.equal((await build().snapshot()).answers.length,4);
  assert.equal((await build().overview()).settings.seconds,3);assert.equal((await build().overview()).stats.correct,1);
  assert.equal((await build().answer({attemptId:a.attemptId,outcome:'reveal'})).attemptId,a.attemptId);
  const saved=JSON.parse(await readFile(path.join(directory,'free-study.json'),'utf8'));assert.ok(saved.answers.every(a=>a.cardId===card.id));
});
test('free study validates scope, input and question membership without leaking future notes',async t=>{
  const {service,p}=await fixture(t);p.activeLesson=1;p.completed=[];
  assert.equal((await service.overview()).pool.length,0);
  await assert.rejects(service.start('treble-c4:forward'),{status:400});
  for(const settings of [{clef:'alto'},{scope:'random'},{seconds:1},{newPerDay:100}])await assert.rejects(service.settings(settings),{status:400});
  await service.settings({scope:'all'});const d=await service.overview(),a=await service.start(d.pool[0].id);
  for(const answer of [{kind:'name',value:'C'},{kind:'midi',value:128},{kind:'staff',value:30}])await assert.rejects(service.answer({attemptId:a.attemptId,answer}),{status:400});
  assert.equal((await service.snapshot()).answers.length,0);
});

test('30-second games score +1/-1, keep one deadline and reject late or duplicate answers',async t=>{
  const {service,srs,advance}=await fixture(t);const before=await srs.snapshot();
  const d=await service.settings({seconds:'game'}),card=d.pool[0];
  await assert.rejects(service.start(card.id),{status:400});
  const {game}=await service.startGame();assert.equal(game.endsAt-game.startedAt,30000);
  advance(1000);assert.equal((await service.startGame()).game.id,game.id,'start retry reuses the clock');
  let a=await service.start(card.id,game.id);
  let result=await service.answer({attemptId:a.attemptId,answer:{kind:'name',value:card.noteName}});assert.equal(result.gameScore,1);
  await service.answer({attemptId:a.attemptId,answer:{kind:'name',value:card.noteName}});
  assert.equal((await service.snapshot()).games[0].correct,1,'retry does not add another point');
  a=await service.start(card.id,game.id);result=await service.answer({attemptId:a.attemptId,answer:{kind:'name',value:'C8'}});assert.equal(result.gameScore,0);
  a=await service.start(card.id,game.id);result=await service.answer({attemptId:a.attemptId,outcome:'reveal'});assert.equal(result.gameScore,-1,'score may be negative');
  a=await service.start(card.id,game.id);const replacement=await service.start(card.id,game.id);
  await assert.rejects(service.answer({attemptId:a.attemptId,answer:{kind:'name',value:card.noteName}}),{status:409});
  advance(28999);result=await service.answer({attemptId:replacement.attemptId,answer:{kind:'name',value:card.noteName}});assert.equal(result.gameScore,0,'29.999 seconds is still in time');
  a=await service.start(card.id,game.id);advance(1);result=await service.answer({attemptId:a.attemptId,answer:{kind:'name',value:card.noteName}});
  assert.equal(result.expired,true);assert.equal((await service.snapshot()).answers.length,4,'the last unfinished note carries no penalty');
  const end=await service.finishGame({gameId:game.id});assert.equal(end.game.status,'completed');assert.equal(end.game.score,0);assert.equal(end.game.correct,2);assert.equal(end.game.wrong,2);assert.equal(end.newBest,true);
  assert.deepEqual(await service.finishGame({gameId:game.id}),end);
  assert.deepEqual(await srs.snapshot(),before);
});

test('game bests survive restart and are separate for exact pools and typing/MIDI',async t=>{
  const {service,build,advance,p}=await fixture(t);let d=await service.settings({seconds:'game'}),card=d.pool[0];
  const play=async(correct)=>{const {game}=await service.startGame();const a=await service.start(card.id,game.id);await service.answer({attemptId:a.attemptId,answer:{kind:'name',value:correct?card.noteName:'C8'}});advance(30000);return service.finishGame({gameId:game.id});};
  assert.equal((await play(false)).best.score,-1);
  assert.equal((await play(true)).best.score,1);
  assert.equal((await play(false)).newBest,false);
  const restarted=build();d=await restarted.overview();assert.equal(d.gameRecords.best.score,1);assert.deepEqual(d.gameRecords.recent.map(g=>g.score),[-1,1,-1]);
  await restarted.settings({clef:'bass'});assert.equal((await restarted.overview()).gameRecords.best,null);
  await restarted.settings({clef:'treble',gameInput:'midi'});d=await restarted.overview();assert.equal(d.gameRecords.best,null);
  const {game}=await restarted.startGame(),a=await restarted.start(card.id,game.id);
  await assert.rejects(restarted.answer({attemptId:a.attemptId,answer:{kind:'name',value:card.noteName}}),{status:400});
  assert.equal((await restarted.answer({attemptId:a.attemptId,answer:{kind:'midi',value:card.noteMidi}})).gameScore,1);
  advance(30000);assert.equal((await build().overview()).gameRecords.best.score,1,'closed or reloaded games still expire on time');
  await restarted.settings({gameInput:'name'});assert.equal((await restarted.overview()).gameRecords.best.score,1);
  p.activeLesson=12;assert.equal((await restarted.overview()).gameRecords.best,null,'an expanded pool gets a separate record');
});

test('games cannot pause their clock or count an early stop as a personal best',async t=>{
  const {service,build,advance}=await fixture(t);const d=await service.settings({seconds:'game'}),card=d.pool[0];
  const {game}=await service.startGame();let a=await service.start(card.id,game.id);
  await service.answer({attemptId:a.attemptId,answer:{kind:'name',value:card.noteName}});advance(1000);
  assert.equal((await service.finishGame({gameId:game.id})).game.status,'active');
  const end=await service.finishGame({gameId:game.id,stop:true});assert.equal(end.game.status,'stopped');assert.equal(end.best,null);assert.equal(end.newBest,false);
  advance(30000);assert.equal((await build().overview()).gameRecords.best,null);
  const next=await service.startGame();assert.notEqual(next.game.id,game.id);
  a=await service.start(card.id,next.game.id);const restarted=build();advance(5000);
  const resumed=await restarted.startGame();assert.equal(resumed.game.id,next.game.id);assert.equal(resumed.game.remainingMs,25000);
  await assert.rejects(restarted.start('not-a-card',next.game.id),{status:400});
  await assert.rejects(restarted.finishGame({gameId:'missing'}),{status:404});
});
