import {randomUUID} from 'node:crypto';
import {makeCards,parsePitch,reachedLesson,reviewStore} from './flashcards.mjs';

const empty=()=>({version:1,settings:{clef:'treble',scope:'covered',seconds:0},answers:[]});
export const freeNotePool=(cards,settings,reached)=>cards.filter(c=>c.kind==='note'&&c.direction==='forward'&&(settings.clef==='both'||c.clef===settings.clef)&&(settings.scope==='all'||c.lesson<=reached));
export function freeStudyService({directory,notes,progress,now=Date.now}) {
  const cards=makeCards(notes),store=reviewStore(directory,'free-study.json',empty),attempts=new Map();
  const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
  const stats=s=>({answered:s.answers.length,correct:s.answers.filter(a=>a.outcome==='correct').length});
  const overview=async()=>{const [s,p]=await Promise.all([store.read(),progress()]),reached=reachedLesson(p);return {settings:s.settings,reached,pool:freeNotePool(cards,s.settings,reached),stats:stats(s)};};
  const settings=async data=>{
    const allowed={clef:['treble','bass','both'],scope:['covered','all'],seconds:[0,3,5,8,10,15,20,30]};
    if(Object.entries(data).some(([key,value])=>!allowed[key]?.includes(value)))fail(400,'Choose an available free-study setting.');
    await store.update(s=>Object.assign(s.settings,data));return overview();
  };
  const start=async cardId=>{
    const d=await overview(),card=d.pool.find(c=>c.id===cardId);if(!card)fail(400,'Choose a note in the current free-study pool.');
    const time=now();for(const [id,a] of attempts)if(time-a.started>86400000)attempts.delete(id);
    const attemptId=randomUUID();attempts.set(attemptId,{card,started:time,seconds:d.settings.seconds});return {attemptId,seconds:d.settings.seconds};
  };
  const answer=async data=>store.update(s=>{
    const prior=s.answers.find(a=>a.attemptId===data.attemptId);if(prior)return {...prior,stats:stats(s)};
    const a=attempts.get(data.attemptId);if(!a)fail(409,'This question expired. Start another free-study question.');
    let pitch=null,entered=null,correct=false;
    if(data.answer?.kind==='name') {
      entered=data.answer.value;
      if(typeof entered!=='string'||entered.length>10||parsePitch(entered)===null)fail(400,'Enter a note and octave, such as F4.');
      pitch=parsePitch(entered);correct=entered.trim().toUpperCase()===a.card.noteName;
    } else if(data.answer?.kind==='midi') {
      pitch=data.answer.value;if(!Number.isInteger(pitch)||pitch<0||pitch>127)fail(400,'Invalid MIDI note.');correct=pitch===a.card.noteMidi;
    } else if(!['reveal','timeout'].includes(data.outcome))fail(400,'Enter the note or show its answer.');
    const elapsedMs=Math.max(0,now()-a.started),timeout=data.outcome==='timeout'||(a.seconds>0&&elapsedMs>=a.seconds*1000);
    const outcome=timeout?'timeout':pitch===null?'revealed':correct?'correct':'incorrect';
    const result={attemptId:data.attemptId,cardId:a.card.id,clef:a.card.clef,noteName:a.card.noteName,answer:pitch,answerText:entered,outcome,elapsedMs,at:now()};
    s.answers.push(result);return {...result,stats:stats(s)};
  });
  return {overview,settings,start,answer,snapshot:()=>store.read(),async route({req,url,body,reply}) {
    if(!url.pathname.startsWith('/api/free-study'))return false;
    if(req.method==='GET'&&url.pathname==='/api/free-study')reply(200,await overview());
    else if(req.method==='PUT'&&url.pathname==='/api/free-study/settings')reply(200,await settings(await body(req)));
    else if(req.method==='POST'&&url.pathname==='/api/free-study/start')reply(200,await start((await body(req)).cardId));
    else if(req.method==='POST'&&url.pathname==='/api/free-study/answer')reply(200,await answer(await body(req)));
    else fail(404,'Free-study route not found.');return true;
  }};
}
