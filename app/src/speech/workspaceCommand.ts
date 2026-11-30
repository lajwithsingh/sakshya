// Compare the practitioner's words with the actual control before clicking it.
// Commands may be in English or Hindi even when the control has an English label.
const aliases:readonly [RegExp,string][]=[
  [/\b(?:save (?:as |the )?pdf|download (?:the |a )?(?:report as )?pdf)\b/gu,'print pdf'],
  [/\b(?:adding|creating|registering)\b|जोड़ो|बनाओ|बनाइए/gu,'new'],
  [/\b(?:searching|looking for|look for|khojo|dhundo|dhoondo)\b|खोजो|खोजें|ढूंढो|ढूँढो|सर्च/gu,'search'],
  [/\b(?:patients?|mareez|mariz)\b|मरी[ज़ज]+़?|पेशेंट/gu,'patient'],
  [/\breports?\b|रिपोर्ट्स|रिपोर्टें/gu,'report'], [/\bvisith\b|विज़िट्स|विजिट्स/gu,'visit'],
  [/हिस्ट्री|इतिहास/gu,'history'], [/पेज|पृष्ठ/gu,'page'], [/टैब/gu,'tab'],
  [/\bcases?\b|केस/gu,'case'], [/\bvisits?\b|विज़?िट|भेंट/gu,'visit'],
  [/\b(?:naya|nayi|naye|add|create|start|register)\b|नया|नई|नया|नयी/gu,'new'],
  [/\b(?:agla|agli|aage)\b|आगे|अगला|अगली|नेक्स्ट/gu,'next'],
  [/\b(?:previous|pichhe|peeche|wapas)\b|पिछला|पीछे|वापस/gu,'back'],
  [/\b(?:khol(?:o|iye)?|dikhao|jao|chalo)\b|खोल(?:ो|िए|ें)?|दिखाओ|चलो|जाओ/gu,'open'],
  [/जानकारी|इन्फॉर्मेशन/gu,'information'], [/रिपोर्ट/gu,'report'], [/स्टाफ/gu,'staff'],
  [/समीक्षा|रिव्यू/gu,'review'], [/सेव|सहेजें|सहेजो/gu,'save'],
  [/चुनें|चुनो|चुनिए|सिलेक्ट/gu,'select'], [/महिला/gu,'female'], [/पुरुष/gu,'male'],
];
function normalize(text:string){
  let result=text.normalize('NFKC').toLowerCase();
  for(const [pattern,word] of aliases)result=result.replace(pattern,' '+word+' ');
  return result.replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
}
const negative=/\b(?:not|never|don['’]?t|dont|mat|nahi|nahin|unless|when|if)\b|मत\s|नहीं|अगर/iu;
// Require an imperative, so “the next visit is Friday” and “an open wound” cannot navigate.
const direction=/^(?:(?:okay|ok|yes|antara|now|please|ab|achha|alright|let s|lets|can (?:you|we)|could (?:you|we)|would you|i want (?:you )?to|i would like (?:you )?to|i d like to|will you|would you mind|help me|we need to|i need to|then|and)\s+)*(?:go|take me|move|navigate|switch|show|open|select|click|press|choose|search|find|look up|bring up|display|view|sort|filter|focus|mute|unmute|send|clear|deselect|untick|new|edit|back|cancel|close|print|download|remove|delete|activate|deactivate|expand|collapse|retry|try again|confirm|check|uncheck|use|pick)\b/u;
// A destination by itself must account for the utterance. A mention during dictation cannot navigate.
export function navigationName(value:string){
  return normalize(value.replace(/\s*\(\d+\)\s*$/u,'')).replace(/\b(?:page|tab|screen|section|directory)\b/gu,'').trim().replace(/\s+/g,' ');
}
export function navigationRequested(turn:string,names:readonly string[]){
  if(negative.test(turn))return false;
  const words=normalize(turn)
    .replace(/^(?:(?:hey|hi|okay|ok|yes|now|please|antara|अंतरा|अब|कृपया|मुझे|mujhe|can we|can you|could we|could you|would you|will you|let s|lets|i want to|i want|i would like to|i d like to|i need to)\s+)*/u,'')
    .replace(/^(?:take me|bring me|go|navigate|move|switch|show|open|view|display|bring up|click|select|choose|change|use|jump|look at|see)\s+/u,'')
    .replace(/^(?:(?:me|us|to|on|the|my|our|this patient s|this case s|this|current)\s+)*/u,'')
    .replace(/\s+(?:(?:को|पर|में|ले|चलिए|दिखाइए|दिखा|दो|pe|par|ko|le|open|karo|kijiye|please|now|करो|करें|कीजिए)\s*)+$/u,'');
  const requested=navigationName(words);
  return !!requested && names.some(name=>requested===navigationName(name));
}
export function lookupCommand(text:string){
  const words=normalize(text);
  return !negative.test(text) && /\b(?:search|find|look up|lookup)\b/u.test(words);
}
const hindiDirection=/(?:खोल(?:ो|िए|ें)|चलो|जाओ|चुनो|चुनिए|दिखाओ|\b(?:kholo|kholiye|dikhao|chuno|chaliye|jao|par chalo)\b)/iu;
export function selectionCommand(turn:string){
  return !negative.test(turn) && (direction.test(normalize(turn)) || hindiDirection.test(turn)) && /\b(?:select|choose|open|pick|use|go to|show|chuno|kholo)\b|चुन|खोल|सिलेक्ट/iu.test(turn);
}
const ignore=new Set('a an the to for of go open show select page tab section button details new please me now visit on record view edit'.split(' '));

export function explicitSave(turn:string){
  if(negative.test(turn))return false;
  const words=normalize(turn);
  if(/\b(?:open|go|move|find|search|start|new)\b.*\b(?:form|page)\b/u.test(words))return false;
  return /^(?:(?:okay|ok|yes|antara|please|now|then|and|can you|could you|let['’]?s|click|press|the|button)\s+)*(?:save|submit|finali[sz]e|register(?! (?:a |an )?new))\b/i.test(turn.trim()) ||
    /(?:\b(?:save|submit|finalize|register)\s+(?:karo|kar do|kijiye)\b|(?:सेव|सहेजें|सहेजो|सबमिट)(?:\s|$))/iu.test(turn);
}

export function requestedControl(turn:string,quote:string,label:string,row='',choice=false):boolean{
  const spoken=normalize(quote),name=normalize(label),context=normalize(row);
  if(!spoken||!name)return false;
  if(negative.test(turn))return false;
  if(choice)return name.length>0 && (' '+spoken+' ').includes(' '+name+' ');
  if(/^(?:next|back|previous)$/.test(name)){
    const forward=name==='next';
    const whole=normalize(turn);
    if(!direction.test(whole) && !hindiDirection.test(turn) && !/^(?:next|continue|aage)(?: please)?$/.test(whole))return false;
    if(forward && /\bnext (?:visit|contact|appointment|dose|assessment|week|month|day)\b/u.test(whole) && !/\b(?:click|press) next\b/u.test(whole))return false;
    if(forward && /\bnext (?:visit|contact|appointment|dose|assessment|week|month|day)\b/u.test(spoken))return false;
    return forward ? /(?:^|\b(?:go|click|press|move|open|please|to|ab|now|then|and) )(?:next|forward|ahead|continue)\b/u.test(spoken)||spoken==='continue'
      : /\bback\b/u.test(spoken);
  }
  if(lookupCommand(turn) && name==='patient')return true;
  if(!direction.test(normalize(turn)) && !hindiDirection.test(turn) && !turn.split(/[,;.!?।]|\band then\b/iu).some(part=>part.toLowerCase().includes(quote.toLowerCase()) && direction.test(normalize(part))))return false;
  if(!direction.test(spoken) && !hindiDirection.test(quote))return false;
  if(/\bnew\b/u.test(name)&&!/\bnew\b/u.test(spoken))return false;
  for(const verb of ['edit','delete','remove','deactivate','activate','print','download','cancel','close']){
    if(new RegExp('\\b'+verb+'\\b').test(name)&&!new RegExp('\\b'+verb+'\\b').test(spoken))return false;
  }
  const words=(' '+spoken+' ');
  if(words.includes(' '+name+' '))return true;
  const tokens=(name+' '+context).split(' ').filter(w=>w.length>1&&!ignore.has(w));
  if(/\bvisit\b/u.test(name) && /\bvisit\b/u.test(spoken) && !tokens.length)return true;
  return tokens.some(w=>words.includes(' '+w+' '));
}
