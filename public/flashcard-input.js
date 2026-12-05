import {escapeHtml as esc} from './markdown.js';

export const midiName=midi=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][midi%12]+(Math.floor(midi/12)-1);
export function noteOn(data) {
  return data?.length===3&&(data[0]&240)===144&&data[2]>0&&Number.isInteger(data[1])&&data[1]>=0&&data[1]<=127 ? data[1] : null;
}
export function answerPiano(clef) {
  const first=clef==='bass'?36:48,last=first+35,whites=[];
  for(let n=first;n<=last;n++)if([0,2,4,5,7,9,11].includes(n%12))whites.push(n);
  const white=whites.map((n,i)=>`<g role="button" tabindex="0" class="fc-key" data-answer-midi="${n}" aria-label="Answer ${esc(midiName(n))}"><rect x="${i*40}" y="0" width="39" height="142" rx="3"/>${n%12===0?`<text x="${i*40+19}" y="127" text-anchor="middle">${midiName(n)}</text>`:''}</g>`).join('');
  const black=whites.filter(n=>[0,2,5,7,9].includes(n%12)).map(n=>`<g role="button" tabindex="0" class="fc-key fc-key-black" data-answer-midi="${n+1}" aria-label="Answer ${esc(midiName(n+1))}"><rect x="${(whites.indexOf(n)+1)*40-12}" y="0" width="24" height="88" rx="3"/></g>`).join('');
  return `<div class="fc-piano-scroll"><svg viewBox="0 0 ${whites.length*40} 144" class="fc-piano" role="group" aria-label="Answer by selecting a piano key">${white}${black}</svg></div><p class="fine">C labels mark the octaves. Middle C is C4.</p>`;
}
export class FlashcardMidi {
  constructor({onNote,onStatus}) {this.onNote=onNote;this.onStatus=onStatus;this.ports=[];this.selected='';this.held=new Set();this.disposed=false;
    this.message=e=>{const d=e.data,n=noteOn(d),key=`${d?.[0]&15}:${d?.[1]}`;
      if(n!==null){if(!this.held.has(key)){this.held.add(key);this.onNote(n);}}
      else if(d?.length===3&&((d[0]&240)===128||((d[0]&240)===144&&d[2]===0)))this.held.delete(key);
    };
    this.changed=()=>this.refresh();
  }
  async connect() {
    if(!navigator.requestMIDIAccess)throw Error('MIDI is unavailable in this browser. Use Chrome or Brave, or answer with the on-screen piano.');
    const access=await navigator.requestMIDIAccess({sysex:false});if(this.disposed)return;
    this.access=access;access.addEventListener('statechange',this.changed);this.refresh();
  }
  refresh() {
    const ports=[...this.access.inputs.values()].filter(p=>p.state==='connected');
    this.select(ports.some(p=>p.id===this.selected)?this.selected:ports[0]?.id||'',ports);
  }
  select(id,ports=[...this.access.inputs.values()].filter(p=>p.state==='connected')) {
    this.input?.removeEventListener('midimessage',this.message);this.held.clear();this.ports=ports;this.selected=id;
    this.input=ports.find(p=>p.id===id);this.input?.addEventListener('midimessage',this.message);
    this.onStatus(ports,id);
  }
  destroy(){this.disposed=true;this.input?.removeEventListener('midimessage',this.message);this.access?.removeEventListener('statechange',this.changed);this.held.clear();}
}

// Only formatting is normalized. Different wording is compared by the learner;
// do not silently accept a partial explanation by matching a few keywords.
export function normalizeTheoryAnswer(text) {
  return String(text).normalize('NFKC').toLowerCase().replaceAll('♯','#').replaceAll('♭','b').replaceAll('♮','natural')
    .replace(/[‐‑‒–—-]/g,' ').replace(/[.,;:!?()[\]]/g,' ').replace(/\s+/g,' ').trim();
}
export function matchesTheoryAnswer(text,accepted=[]) {
  if(!accepted.length||!String(text).trim())return null;
  const normalized=normalizeTheoryAnswer(text);
  return accepted.some(value=>normalizeTheoryAnswer(value)===normalized);
}
