export type DirectoryKind='patient'|'case'|'report'|'staff';
export type DirectoryRecord={
  id:string; patientId?:string; name:string; reference:string; details:string[]; date?:string;
  open:()=>void;
};
export type VoiceDirectory={
  kind:DirectoryKind; query:string; state:'loading'|'ready'|'error';
  more?:boolean; search:(query:string)=>void; rows:()=>DirectoryRecord[];
};

// Bind to the mounted directory, including matches on later pages. Its component
// owns filtering, ordering, permissions, and the action that opens a record.
const directories=new WeakMap<HTMLElement,VoiceDirectory>();
export function directoryRef(directory:VoiceDirectory){
  return (element:HTMLElement|null)=>{
    if(!element)return;
    directories.set(element,directory);
    element.dataset['voiceDirectory']=directory.kind;
    element.dataset['voiceQuery']=directory.query;
    element.dataset['voiceState']=directory.state;
    return ()=>{
      directories.delete(element);
      delete element.dataset['voiceDirectory'];
      delete element.dataset['voiceQuery'];
      delete element.dataset['voiceState'];
    };
  };
}
export function readDirectory(element:HTMLElement){return directories.get(element);}
export function searchWords(value:string){
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
}
export function matchesDirectoryQuery(query:string,...values:string[]){
  const words=searchWords(query);
  return !words || values.some(value=>searchWords(value).includes(words));
}
