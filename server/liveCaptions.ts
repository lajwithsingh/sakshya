import WebSocket from 'ws';

// This stream is display-only. Gemini Live's own final transcript remains the record evidence.
export function openCaptionStream(project: string, token: string, region: string, show: (text:string, finalSegment?:string)=>void) {
  const location = region.startsWith('europe') || region === 'eu' ? 'eu' : region.startsWith('us') ? 'us' : 'global';
  const host = location === 'global' ? 'aiplatform.googleapis.com' : 'aiplatform.'+location+'.rep.googleapis.com';
  const socket = new WebSocket('wss://'+host+'/ws/google.cloud.aiplatform.v1.LlmBidiService/BidiGenerateContent',{
    headers:{authorization:'Bearer '+token}, handshakeTimeout:5000,
  });
  let ready = false;
  let completed = '';
  const waiting: string[] = [];
  socket.on('open',()=>socket.send(JSON.stringify({setup:{
    model:`projects/${project}/locations/${location}/publishers/google/models/gemini-3.5-transcribe-live`,
    generation_config:{response_modalities:['TEXT']},input_audio_transcription:{mode:'VERBATIM'},
  }})));
  socket.on('message',data=>{
    const message=JSON.parse(data.toString());
    if (message.setupComplete || message.setup_complete) {
      ready=true;
      for(const frame of waiting.splice(0)) socket.send(frame);
    }
    const content=message.serverContent ?? message.server_content;
    const final=content?.inputTranscription ?? content?.input_transcription;
    const interim=content?.interimInputTranscription ?? content?.interim_input_transcription;
    if (typeof final?.text === 'string' && final.text.trim()) {
      completed=(completed+' '+final.text.trim()).trim().slice(-3000);
      show(completed,final.text.trim());
    }
    if (typeof interim?.text === 'string' && interim.text.trim()) show((completed+' '+interim.text.trim()).trim());
  });
  socket.on('error',()=>{}); // The primary call continues to provide its own captions.
  socket.on('close',()=>{ waiting.length=0; ready=false; });
  return {
    send(frame:string) {
      if (ready && socket.readyState===WebSocket.OPEN) socket.send(frame);
      else if (socket.readyState<=WebSocket.OPEN && waiting.length<36) waiting.push(frame);
    },
    reset() { completed=''; },
    close() { waiting.length=0; if(socket.readyState<=WebSocket.OPEN) socket.close(); },
  };
}
