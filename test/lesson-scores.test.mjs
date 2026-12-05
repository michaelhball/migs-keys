import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {lessonBody,scoreReferences} from '../public/lesson-guide.js';
const course=JSON.parse(await readFile(new URL('../content/course.json',import.meta.url),'utf8'));
const lessons=await Promise.all(course.lessons.filter(l=>l.file).map(async l=>({...l,markdown:await readFile(new URL('../content/lessons/'+l.file,import.meta.url),'utf8')})));

test('all authored score references resolve without changing the source music',()=>{
  const before=JSON.stringify(lessons);
  for(const lesson of lessons.filter(l=>l.id>=2)) {
    const refs=scoreReferences(lesson,lessons);
    assert.ok(refs.length>0,`Lesson ${lesson.id} needs nearby scores`);
    assert.equal(refs.length,(lesson.markdown.match(/<!-- score:/g)||[]).length,'no silently ignored markers');
    const html=lessonBody(lesson,lessons,false);
    assert.equal((html.match(/<figure /g)||[]).length,refs.length);
    assert.doesNotMatch(html,/&lt;!-- score:|score-fingering/);
    for(const ref of refs)assert.equal(ref.exercise.events.reduce((sum,e)=>sum+e.beats,0),4*(ref.to-ref.from+1));
  }
  assert.equal(JSON.stringify(lessons),before);
});
test('Lesson 6 explains the right exercise and preserves the actual bars and clefs',()=>{
  const lesson=lessons.find(l=>l.id===6),refs=scoreReferences(lesson,lessons);
  const b=refs.find(r=>r.study.id==='steps-skips'&&r.from===3);
  assert.deepEqual(b.exercise.events.slice(-4).map(e=>e.right[0].midi),[64,67,65,60]);
  assert.match(lesson.markdown,/Exercise B, bar 4 is E–G–F–C/);
  const html=lessonBody(lesson,lessons,false);
  const section=html.match(/<figure[^>]*data-score-reference="steps-skips"[^>]*data-bars="3-4"[\s\S]*?<\/figure>/)[0];
  assert.match(section,/Bar 3/);assert.match(section,/Bar 4/);assert.doesNotMatch(section,/Bar 1|bass-clef/);
  assert.match(section,/data-study="steps-skips"/);
  assert.match(html,/<ol start="4">/,'numbered steps continue after inserted scores');
  assert.match(lessonBody(lesson,lessons,true),/score-fingering/);
  const both=html.match(/<figure[^>]*data-hands="right left"[\s\S]*?<\/figure>/)[0];
  assert.match(both,/treble-clef/);assert.match(both,/bass-clef/);assert.match(both,/quarter-rest/);
});
test('key signatures and local natural signs remain in excerpt context',()=>{
  const html=lessonBody(lessons.find(l=>l.id===12),lessons,false);
  const section=html.match(/<figure[^>]*data-score-reference="naturals"[^>]*data-bars="3-4"[\s\S]*?<\/figure>/)[0];
  assert.match(section,/key-signature/);assert.match(section,/data-sign="natural"/);
  assert.match(section,/Bar 3/);assert.match(section,/Bar 4/);
});
