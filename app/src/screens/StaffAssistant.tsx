import {useEffect,useRef,useState,type FormEvent} from 'react';
import en from '../../i18n/en.json';
import {VoiceSculpture} from '../components/VoiceSculpture.tsx';
import {startNativeDictation,type NativeDictationSession} from '../speech/nativeRecorder.ts';

export function StaffAssistant(){
  const [text,setText]=useState(''),[message,setMessage]=useState(''),[mic,setMic]=useState<'off'|'starting'|'on'|'stopping'>('off');
  const session=useRef<NativeDictationSession|null>(null),mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;void session.current?.stop();};},[]);
  function run(input:string){
    const phrase=input.trim(),params=new URLSearchParams();
    const role=/\basha\b/i.test(phrase)?'asha-workers':/\badmins?\b/i.test(phrase)?'admins':/\bofficers?\b/i.test(phrase)?'officers':null;
    if(role)params.set('kind',role);
    if(/^(?:please\s+)?(?:add|create|new)\b/i.test(phrase)){setMessage(en.staffAddOfficerOnly);return;}
    if(/^(?:find|search)(?:\s+for)?\s+/i.test(phrase))params.set('q',phrase.replace(/^(?:find|search)(?:\s+for)?\s+/i,''));
    else if(!/\b(staff|users?|profiles?|officers?|asha|directory)\b/i.test(phrase)){setMessage(en.staffHelp);return;}
    window.location.hash='user-management?'+params;
  }
  async function record(){
    if(session.current){setMic('stopping');const current=session.current;session.current=null;try{await current.stop();}catch{if(mounted.current)setMessage(en.familySpeechUnavailable);}finally{if(mounted.current)setMic('off');}return;}
    setMic('starting');setMessage('');
    try{const current=await startNativeDictation({lang:'en-IN',onTranscript:part=>{if(mounted.current)setText(old=>(old+' '+part).trim());},
      onError:()=>{if(mounted.current)setMessage(en.familySpeechUnavailable);}});
      if(!mounted.current){await current?.stop();return;}
      session.current=current;setMic(current?'on':'off');if(!current)setMessage(en.familySpeechUnavailable);
    }catch{if(mounted.current){setMic('off');setMessage(en.familySpeechUnavailable);}}
  }
  return <div className="assistant-page"><header className="directory-heading"><div><h1>{en.assistantLabel}</h1></div></header>
    <section className="assistant-surface"><div className="sculpture-plinth" aria-hidden="true"><span className="voice-blob"><VoiceSculpture/></span></div>
      <h2>{en.controllerName}</h2><p>{en.staffAssistantHint}</p>
      <form className="assistant-composer" onSubmit={(e:FormEvent)=>{e.preventDefault();run(text);}}>
        <input aria-label={en.staffCommand} placeholder={en.staffExample} value={text} onChange={e=>setText(e.target.value)} maxLength={180}/>
        <button type="button" disabled={mic==='starting'||mic==='stopping'} aria-pressed={mic==='on'} onClick={()=>void record()}>{mic==='on'?en.stopDictation:en.dictateStaff}</button>
        <button className="primary-action" disabled={!text.trim()||mic!=='off'}>{en.chatSend}</button></form>
      <div className="assistant-suggestions">{[en.showOfficers,en.staffExample,en.showAdmins].map((item,i)=><button key={item} onClick={()=>run(['Show medical officers','Show ASHA workers','Show admins'][i]!)}>{item}</button>)}</div>
      {message&&<p role="status">{message}</p>}
    </section></div>;
}
