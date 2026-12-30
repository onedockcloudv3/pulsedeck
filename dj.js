// Brief visual acknowledgement for every DJ button, including dynamically added controls.
document.addEventListener("click",event=>{
 const button=event.target.closest(".dj-shell button");
 if(!button||button.disabled)return;
 button.classList.remove("dj-pressed-flash");
 void button.offsetWidth;
 button.classList.add("dj-pressed-flash");
 window.setTimeout(()=>button.classList.remove("dj-pressed-flash"),460);
});

import {uploadResumable} from "./upload-transfer.js?v=pulsedeck-1";
import {analyseSections,phraseAlignedStart,estimateMusicalKey} from "./dj-analysis.js?v=pulsedeck-1";
const $=id=>document.getElementById(id);
const message=$("dj-message"),crate=[],decks={},upNext=[],playedTrackIds=new Set();
const sourceOf=track=>track.file?"computer":track.source==="flow"?"flow":"drive";
const ENERGY_RATINGS_KEY="pulsedeck_energy_ratings_v1";let energyRatings={};try{energyRatings=JSON.parse(localStorage.getItem(ENERGY_RATINGS_KEY)||"{}")||{}}catch{energyRatings={}}
function saveEnergyRating(track,value){if(!pulsedeckRecordingEntitled){say("Energy Ratings require Pulsedeck Premium.");return}energyRatings[track.id]=value;try{localStorage.setItem(ENERGY_RATINGS_KEY,JSON.stringify(energyRatings))}catch{}say("Energy rating for "+track.name+" set to "+value+"/10.")}
const sourceNames={computer:"COMPUTER",drive:"MY MUSIC",flow:"FLOW"};
let audioContext,master,recordDestination,recorder,recorded=[],autoMixTimer=null,autoMixFadeTimer=null,autoMixContinuous=false,autoMixMode="smart",autoMixDuration=30,autoMixStyle="equal",autoMixActiveDeck="a",autoMixShuffle=false,cueBus,cueStream,cueAudio,cueMasterGain,lastRecording=null,recordingStartedAt=0,recordingClock=null,midiAccess=null,headphoneSinkId="default";
const bpmAnalysisJobs={a:0,b:0};
const say=text=>{message.textContent=text};
const fmt=value=>{if(!Number.isFinite(value))return"0:00";const n=Math.max(0,Math.floor(value));return Math.floor(n/60)+":"+String(n%60).padStart(2,"0")};
function applyDeckMode(){
 document.querySelector(".dj-stage")?.classList.add("mode-2");
 document.querySelectorAll('.dj-deck[data-deck="c"],.dj-deck[data-deck="d"]').forEach(deck=>deck.hidden=true);
 document.querySelectorAll("#channel-c,#channel-d").forEach(control=>{const channel=control.closest(".mixer-channel");if(channel)channel.hidden=true});
 localStorage.setItem("pulsedeck_deck_mode","2");
}
function ensureAudio(){
 if(audioContext)return;
 audioContext=new(window.AudioContext||window.webkitAudioContext)();
 master=audioContext.createGain();master.gain.value=.9;
 const compressor=audioContext.createDynamicsCompressor();compressor.threshold.value=-8;compressor.knee.value=10;compressor.ratio.value=4;compressor.attack.value=.004;compressor.release.value=.18;
 master.connect(compressor);compressor.connect(audioContext.destination);
 recordDestination=audioContext.createMediaStreamDestination();compressor.connect(recordDestination);cueBus=audioContext.createGain();cueBus.gain.value=.8;cueMasterGain=audioContext.createGain();cueMasterGain.gain.value=0;cueMasterGain.connect(cueBus);compressor.connect(cueMasterGain);cueStream=audioContext.createMediaStreamDestination();cueBus.connect(cueStream);cueAudio=document.createElement("audio");cueAudio.autoplay=true;cueAudio.srcObject=cueStream.stream;cueAudio.setAttribute("aria-label","Headphone cue monitor");cueAudio.style.display="none";document.body.append(cueAudio);
 for(const id of ["a","b","c","d"]){
  const audio=$("audio-"+id),source=audioContext.createMediaElementSource(audio),gain=audioContext.createGain();
  const low=audioContext.createBiquadFilter();low.type="lowshelf";low.frequency.value=180;
  const mid=audioContext.createBiquadFilter();mid.type="peaking";mid.frequency.value=1000;mid.Q.value=.8;
  const high=audioContext.createBiquadFilter();high.type="highshelf";high.frequency.value=5000;
  const channel=audioContext.createGain(),cross=audioContext.createGain(),cueGain=audioContext.createGain();cueGain.gain.value=0;
  source.connect(gain);gain.connect(low);low.connect(mid);mid.connect(high);
  const stem=makeStems(high,channel);
  channel.connect(cross);cross.connect(master);channel.connect(cueGain);cueGain.connect(cueBus);
  decks[id]={audio,source,gain,low,mid,high,channel,cross,file:null,url:null,track:null,loop:false,cue:0,fx:null,bpm:null,beatOffset:0,analysis:null,key:null,keylock:true,cueGain,hotCues:[null,null,null,null],stem,stemOn:{vocal:true,melody:true,bass:true,drum:true}};
 }
 updateCross();
}

const stemNames=["vocal","melody","bass","drum"];
function makeStems(input,output){
 const dry=audioContext.createGain();
 input.connect(dry);dry.connect(output);
 const split=audioContext.createChannelSplitter(2);
 input.connect(split);
 const pair=(setup)=>{
  const gain=audioContext.createGain();gain.gain.value=0;
  const merge=audioContext.createChannelMerger(2);
  const left=audioContext.createBiquadFilter(),right=audioContext.createBiquadFilter();
  setup(left);setup(right);
  split.connect(left,0);split.connect(right,1);
  left.connect(merge,0,0);right.connect(merge,0,1);
  merge.connect(gain);gain.connect(output);
  return gain;
 };
 const bass=pair(filter=>{filter.type="lowpass";filter.frequency.value=140;filter.Q.value=.707});
 const drum=pair(filter=>{filter.type="highpass";filter.frequency.value=3800;filter.Q.value=.707});
 const vocal=audioContext.createGain();vocal.gain.value=0;
 const midL=audioContext.createGain(),midR=audioContext.createGain();midL.gain.value=.5;midR.gain.value=.5;
 split.connect(midL,0);split.connect(midR,1);
 const mid=audioContext.createGain();midL.connect(mid);midR.connect(mid);
 const vocalHp=audioContext.createBiquadFilter();vocalHp.type="highpass";vocalHp.frequency.value=220;vocalHp.Q.value=.707;
 const vocalLp=audioContext.createBiquadFilter();vocalLp.type="lowpass";vocalLp.frequency.value=4200;vocalLp.Q.value=.707;
 mid.connect(vocalHp);vocalHp.connect(vocalLp);
 const vocalMerge=audioContext.createChannelMerger(2);
 vocalLp.connect(vocalMerge,0,0);vocalLp.connect(vocalMerge,0,1);
 vocalMerge.connect(vocal);vocal.connect(output);
 const melody=audioContext.createGain();melody.gain.value=0;
 const sideL=audioContext.createGain(),sideR=audioContext.createGain();sideL.gain.value=.5;sideR.gain.value=-.5;
 split.connect(sideL,0);split.connect(sideR,1);
 const side=audioContext.createGain();sideL.connect(side);sideR.connect(side);
 const melodyHp=audioContext.createBiquadFilter();melodyHp.type="highpass";melodyHp.frequency.value=180;melodyHp.Q.value=.707;
 side.connect(melodyHp);
 const melodyPos=audioContext.createGain(),melodyNeg=audioContext.createGain();melodyNeg.gain.value=-1;
 const melodyMerge=audioContext.createChannelMerger(2);
 melodyHp.connect(melodyPos);melodyHp.connect(melodyNeg);
 melodyPos.connect(melodyMerge,0,0);melodyNeg.connect(melodyMerge,0,1);
 melodyMerge.connect(melody);melody.connect(output);
 return {dry,vocal,melody,bass,drum};
}
function applyStems(id){
 const d=decks[id];if(!d?.stem||!audioContext)return;
 const all=stemNames.every(name=>d.stemOn[name]);
 const now=audioContext.currentTime;
 d.stem.dry.gain.setTargetAtTime(all?1:0,now,.02);
 for(const name of stemNames)d.stem[name].gain.setTargetAtTime(!all&&d.stemOn[name]?1:0,now,.02);
}

function updateCross(){if(!audioContext)return;const x=Number($("crossfader").value),left=Math.cos(x*Math.PI/2),right=Math.sin(x*Math.PI/2);for(const id of ["a","c"])decks[id]?.cross.gain.setTargetAtTime(left,audioContext.currentTime,.025);for(const id of ["b","d"])decks[id]?.cross.gain.setTargetAtTime(right,audioContext.currentTime,.025)}
function drawWave(id){const canvas=$("wave-"+id),ctx=canvas.getContext("2d"),w=canvas.width,h=canvas.height;ctx.clearRect(0,0,w,h);ctx.strokeStyle=id==="a"?"#36c5ed":"#c18cf2";ctx.globalAlpha=.85;ctx.lineWidth=2;ctx.beginPath();for(let x=0;x<w;x+=4){const y=h/2,amp=5+Math.abs(Math.sin(x*.038)*Math.cos(x*.009))*25+Math.abs(Math.sin(x*.12))*9;ctx.moveTo(x,y-amp);ctx.lineTo(x,y+amp)}ctx.stroke();ctx.globalAlpha=1}
async function load(id,input,addToCrate=true){
 if(!input)return false;ensureAudio();const d=decks[id];
 const track=input instanceof File?addCrate(input):input;
 let playbackUrl=track.url,objectUrl=null;
 if(!track.file){
  const access=localStorage.getItem("pulsedeck_onedock_token");
  if(!access){say("Connect OneDock before loading library tracks.");return false}
  let response;
  try{response=await fetch(track.url,{headers:{Authorization:"Bearer "+access},cache:"no-store"})}
  catch(error){const message="Could not reach OneDock audio streaming at onedock.cloud. ("+(error?.message||"Network error")+")";$("status-"+id).textContent="STREAM ERROR · NETWORK";say(message);return false}
  if(!response.ok){const detail=await response.text().catch(()=>"");let reason="";try{const payload=JSON.parse(detail);reason=payload.error||payload.message||""}catch{}const message="OneDock audio stream failed (HTTP "+response.status+")."+(reason?" "+reason:"");$("status-"+id).textContent="STREAM ERROR · HTTP "+response.status;say(message);return false}
  try{objectUrl=URL.createObjectURL(await response.blob());playbackUrl=objectUrl}
  catch(error){$("status-"+id).textContent="STREAM ERROR";say("Could not prepare this audio file: "+(error?.message||"Unknown error"));return false}
 }
 if(d.url&&d.url!==track.url&&!crate.some(item=>item.track.url===d.url))URL.revokeObjectURL(d.url);
 d.track=track;d.bpm=null;d.key=null;d.beatOffset=0;d.analysis=null;d.hotCues=[null,null,null,null];d.cueGain.gain.setTargetAtTime(0,audioContext.currentTime,.01);for(let n=1;n<=4;n++)$("hotcue-"+id+"-"+n).textContent="HOT "+n;for(let n=1;n<=4;n++)$("hotcue-"+id+"-"+n).classList.remove("active");d.keylock=true;d.audio.preservesPitch=true;if("webkitPreservesPitch" in d.audio)d.audio.webkitPreservesPitch=true;if("mozPreservesPitch" in d.audio)d.audio.mozPreservesPitch=true;$("keylock-"+id).classList.add("active");$("keylock-"+id).textContent="KEYLOCK ON";$("keylock-"+id).setAttribute("aria-pressed","true");d.file=track.file||null;d.url=track.file?track.url:objectUrl;
 d.audio.src=playbackUrl;
 d.audio.load();d.loop=false;d.cue=0;
 $("title-"+id).textContent=track.name.replace(/\.[^.]+$/,"");$("detail-"+id).textContent=track.sourceLabel||(track.file?((track.file.type||"Audio file")+" · "+(track.file.size/1048576).toFixed(1)+" MB"):"OneDock Music · Drive");const origin=$("origin-"+id);if(origin){origin.hidden=false;origin.textContent=sourceNames[sourceOf(track)];origin.className="dj-source-tag is-"+sourceOf(track);}$("status-"+id).textContent="LOADED";$("status-"+id).classList.add("loaded");refreshNextPreview();
 ["play","cue","loop","sync","detect"].forEach(key=>$(key+"-"+id).disabled=false);$("bpm-info-"+id).textContent="Ready to analyse";updateAutoMixMatch();$("play-"+id).textContent="▶ Play";$("disc-"+id).classList.remove("playing");
 if(addToCrate){if(track.file)addCrate(track.file);else addCrateTrack(track)}say("Loaded "+track.name+" on Deck "+id.toUpperCase()+".");drawWave(id);return true;
}
function addCrate(file){const id="local:"+file.name+":"+file.size+":"+file.lastModified;const existing=crate.find(item=>item.track.id===id);if(existing)return existing.track;const track={name:file.name,file,url:URL.createObjectURL(file),id};crate.push({track});renderCrate();$("library-count").textContent=crate.length+" imported";return track}
function addCrateTrack(track){if(!track?.id||!track?.name)return;if(!crate.some(item=>item.track.id===track.id)){crate.push({track});renderCrate()}$("library-count").textContent=crate.length+" tracks in My Mix"}
function addToUpNext(track){
 if(!track?.id||playedTrackIds.has(track.id)||upNext.some(item=>item.id===track.id))return;
 upNext.push(track);renderUpNext();renderCrate();say(track.name+" added to Up Next.");
}
function renderUpNext(){
 const list=$("upnext-list"),empty=$("upnext-empty"),count=$("upnext-count");if(!list)return;
 list.replaceChildren();empty.hidden=upNext.length>0;count.textContent=upNext.length+" "+(upNext.length===1?"track":"tracks");
 upNext.forEach((track,index)=>{
  const row=document.createElement("li");row.className="dj-upnext-row";row.draggable=true;row.dataset.trackId=track.id;
  const grip=document.createElement("span");grip.className="dj-upnext-grip";grip.textContent="⠿";grip.title="Drag to reorder";
  const number=document.createElement("span");number.className="dj-upnext-number";number.textContent=String(index+1).padStart(2,"0");
  const title=document.createElement("strong");title.textContent=track.name.replace(/\.[^.]+$/,"")+(playedTrackIds.has(track.id)?" · PLAYED":"");
  const remove=document.createElement("button");remove.type="button";remove.className="dj-upnext-remove";remove.textContent="×";remove.setAttribute("aria-label","Remove "+track.name+" from Up Next");
  remove.addEventListener("click",()=>{upNext.splice(index,1);renderUpNext();renderCrate()});
  row.append(grip,number,title,remove);
  row.addEventListener("dragstart",event=>{event.dataTransfer.setData("text/onedock-track-id",track.id);event.dataTransfer.setData("text/onedock-queue-index",String(index));event.dataTransfer.effectAllowed="move";row.classList.add("is-dragging")});
  row.addEventListener("dragend",()=>row.classList.remove("is-dragging"));
  row.addEventListener("dragover",event=>{event.preventDefault();row.classList.add("is-drop-target")});
  row.addEventListener("dragleave",()=>row.classList.remove("is-drop-target"));
  row.addEventListener("drop",event=>{event.preventDefault();row.classList.remove("is-drop-target");const from=Number(event.dataTransfer.getData("text/onedock-queue-index"));const id=event.dataTransfer.getData("text/onedock-track-id");if(event.dataTransfer.getData("text/onedock-queue-index")!==""){if(Number.isInteger(from)&&from>=0&&from<upNext.length){const [moved]=upNext.splice(from,1);upNext.splice(Math.min(index,upNext.length),0,moved)}}else{const added=crate.find(item=>item.track.id===id)?.track;if(added&&!upNext.some(item=>item.id===id))upNext.splice(index,0,added)}renderUpNext();renderCrate()});
  list.append(row);
 });
}
$("upnext-dropzone")?.addEventListener("dragover",event=>{event.preventDefault();event.dataTransfer.dropEffect="copy";$("upnext-dropzone").classList.add("is-drop-target")});
$("upnext-dropzone")?.addEventListener("dragleave",event=>{if(!event.currentTarget.contains(event.relatedTarget))$("upnext-dropzone").classList.remove("is-drop-target")});
$("upnext-dropzone")?.addEventListener("drop",event=>{event.preventDefault();$("upnext-dropzone").classList.remove("is-drop-target");const id=event.dataTransfer.getData("text/onedock-track-id");const track=crate.find(item=>item.track.id===id)?.track;if(track)addToUpNext(track)});
function renderCrate(){
 $("library-count")?.replaceChildren(document.createTextNode(crate.length+" imported"));
 renderLibraryTracks();
 refreshNextPreview();renderUpNext();
}
function refreshNextPreview(){if(autoMixContinuous)return;const next=$("automix-next");if(!next)return;const queued=decks.b?.track||crate.map(item=>item.track).find(track=>track?.id&&track.id!==decks.a?.track?.id);next.textContent=queued?queued.name.replace(/\.[^.]+$/,""):"Load a track on Deck B"}
function waitForDeckReady(id,timeoutMs=30000){
 const d=decks[id],audio=d?.audio;
 if(!d?.track||!audio?.src)return Promise.reject(Error("Load a track on Deck "+id.toUpperCase()+" first."));
 if(audio.error)return Promise.reject(Error("Deck "+id.toUpperCase()+" could not load its track (media error "+audio.error.code+")."));
 if(audio.readyState>=HTMLMediaElement.HAVE_CURRENT_DATA&&Number.isFinite(audio.duration)&&audio.duration>0)return Promise.resolve();
 return new Promise((resolve,reject)=>{
  let settled=false;
  const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);audio.removeEventListener("canplay",check);audio.removeEventListener("loadeddata",check);audio.removeEventListener("error",failed);if(error)reject(error);else resolve()};
  const check=()=>{if(audio.readyState>=HTMLMediaElement.HAVE_CURRENT_DATA&&Number.isFinite(audio.duration)&&audio.duration>0)finish()};
  const failed=()=>finish(Error("Deck "+id.toUpperCase()+" failed to load the next song (media error "+(audio.error?.code||"unknown")+")."));
  const timer=setTimeout(()=>finish(Error("Deck "+id.toUpperCase()+" did not finish loading the next song within 30 seconds. Transition held to avoid a silent gap.")),timeoutMs);
  audio.addEventListener("canplay",check);audio.addEventListener("loadeddata",check);audio.addEventListener("error",failed);check();
 });
}
async function startDeck(id){const d=decks[id],button=$("play-"+id);if(!d?.track||!d.audio.src)throw Error("Load a track on Deck "+id.toUpperCase()+" first.");ensureAudio();if(d.audio.error)throw Error("The audio file could not be loaded (media error "+d.audio.error.code+").");button.disabled=true;button.textContent="Unlocking audio…";try{const resumePromise=audioContext.state==="suspended"?audioContext.resume():Promise.resolve();let playPromise=null;if(d.audio.paused){button.textContent="Loading…";playPromise=d.audio.play();}await Promise.all([resumePromise,...(playPromise?[playPromise]:[])]);if(d.audio.paused)throw Error("The browser did not start audio playback. Check site sound permissions and try again.");if(d.track?.id){playedTrackIds.add(d.track.id);const queuedIndex=upNext.findIndex(item=>item.id===d.track.id);if(queuedIndex>=0)upNext.splice(queuedIndex,1);renderUpNext();renderCrate();}}catch(error){button.disabled=false;button.textContent="▶ Play";throw error;}button.disabled=false;button.textContent="Ⅱ Pause";$("disc-"+id).classList.add("playing");return true}
async function play(id){const d=decks[id],button=$("play-"+id);if(!d?.track||!d.audio.src){say("Load an audio track onto Deck "+id.toUpperCase()+" first.");return}try{if(!d.audio.paused){d.audio.pause();say("Paused Deck "+id.toUpperCase()+".");return}if(Number.isFinite(d.audio.duration)&&d.audio.currentTime>=d.audio.duration-.05)d.audio.currentTime=0;await startDeck(id);say("Playing "+d.track.name+" on Deck "+id.toUpperCase()+".")}catch(error){button.textContent="▶ Play";button.disabled=false;const mediaError=d.audio.error;const detail=mediaError?(" Media error "+mediaError.code+"."):"";say("Deck "+id.toUpperCase()+" could not start: "+(error?.message||"audio playback failed")+"."+detail)}}
function setPitch(id){const d=decks[id];if(!d)return;const value=Number($("pitch-"+id).value);d.audio.preservesPitch=d.keylock!==false;if("webkitPreservesPitch" in d.audio)d.audio.webkitPreservesPitch=d.keylock!==false;if("mozPreservesPitch" in d.audio)d.audio.mozPreservesPitch=d.keylock!==false;d.audio.playbackRate=value;$("pitch-value-"+id).textContent=((value-1)*100).toFixed(1)+"%"}
function deckBpm(id){return Number(decks[id]?.bpm)||Number($("bpm-"+id).value)||0}
function setDeckBpm(id,bpm,confidence){const d=decks[id];if(!d)return;d.bpm=bpm;if(d.track)d.track.bpm=bpm;$("bpm-"+id).value=bpm.toFixed(1);$("bpm-info-"+id).textContent=(confidence>=.25?"Detected ":"Manual ")+bpm.toFixed(1)+" BPM"}
function jumpBeat(id,beats){const d=decks[id];if(!d?.track)return;const bpm=deckBpm(id);if(!bpm){say("Set or detect the BPM before using beat jump.");return}const next=Math.max(0,Math.min(Number.isFinite(d.audio.duration)?d.audio.duration:Infinity,d.audio.currentTime+beats*60/bpm));d.audio.currentTime=next;say("Deck "+id.toUpperCase()+" jumped "+(beats>0?"+":"")+beats+" beats.");}

function updateAutoMixMatch(){
 const a=Number(decks.a?.bpm),b=Number(decks.b?.bpm);
 const outA=$("automix-bpm-a"),outB=$("automix-bpm-b"),match=$("automix-tempo-match"),mode=$("automix-suggest-mode"),blend=$("automix-suggest-duration"),apply=$("automix-apply-suggestion"),keyA=$("automix-key-a"),keyB=$("automix-key-b"),keyMatch=$("automix-key-match");
 const ka=decks.a?.key,kb=decks.b?.key;
 if(keyA)keyA.textContent=ka?.name||"—";if(keyB)keyB.textContent=kb?.name||"—";
 if(outA)outA.textContent=a>0?a.toFixed(1)+" BPM":"— BPM";
 if(outB)outB.textContent=b>0?b.toFixed(1)+" BPM":"— BPM";
 if(!(a>0&&b>0)){if(match)match.textContent="Load both tracks · analyse BPM for a tailored match";if(mode)mode.textContent="Standard equal-power crossfade · safe default";if(blend)blend.textContent="16 seconds";if(apply){apply.disabled=false;apply.dataset.mode="crossfade";apply.dataset.duration="16";}if(keyMatch)keyMatch.textContent="Analyse both tracks for harmonic guidance";return}
 const ratio=Math.max(a,b)/Math.min(a,b),direct=Math.abs(a-b)/Math.max(a,b);
 const halfDouble=Math.abs(a/2-b)/Math.max(a/2,b),doubleHalf=Math.abs(a-b/2)/Math.max(a,b/2);
 const best=Math.min(direct,halfDouble,doubleHalf);
 const relation=direct<=.03?"Close match":halfDouble<=.03?"Half-time / double-time match":doubleHalf<=.03?"Double-time / half-time match":best<=.08?"Pitch-match possible":"Large tempo gap";
 let modeValue="crossfade",durationValue="16",modeLabel="Equal-power crossfade";
 if(best<=.03){modeValue="beatmatch";durationValue="30";modeLabel="Beat-match blend"}
 else if(best<=.08){modeValue="phrase";durationValue="16";modeLabel="Tempo-synced blend"}
 else{modeValue="crossfade";durationValue="8";modeLabel="Equal-power crossfade"}
 let harmonic="Key analysis pending";if(ka&&kb){const diff=(kb.tonic-ka.tonic+12)%12;const relative=(ka.mode!==kb.mode&&((ka.mode==="major"&&diff===9)||(ka.mode==="minor"&&diff===3)));const compatible=diff===0||diff===5||diff===7||relative;harmonic=compatible?"Harmonically compatible":"Key clash possible";if(keyMatch)keyMatch.textContent=harmonic+" · "+ka.name+" → "+kb.name;}else if(keyMatch)keyMatch.textContent=harmonic;
 if(match)match.textContent=relation+(best<=.08?" · "+(best*100).toFixed(1)+"% tempo gap":" · consider a half/double-time or manual pitch adjustment");
 if(mode)mode.textContent=modeLabel;
 if(blend)blend.textContent=durationValue+" seconds";
 if(apply){apply.disabled=false;apply.dataset.mode=modeValue;apply.dataset.duration=durationValue}
}
 $("automix-apply-suggestion")?.addEventListener("click",()=>{
 const button=$("automix-apply-suggestion");if(!button||button.disabled)return;
 const modeSelect=$("automix-mode"),durationSelect=$("automix-duration");
 const suggestedMode=button.dataset.mode||"crossfade",suggestedDuration=button.dataset.duration||"16";
 if(!modeSelect||!durationSelect){say("Could not apply the AutoMix suggestion: mix controls are unavailable.");return;}
 modeSelect.value=suggestedMode;durationSelect.value=suggestedDuration;
 autoMixMode=suggestedMode;autoMixDuration=Number(suggestedDuration);
 modeSelect.dispatchEvent(new Event("change",{bubbles:true}));durationSelect.dispatchEvent(new Event("change",{bubbles:true}));
 button.textContent="✓ Suggestion applied";
 say("Applied suggested "+$("automix-suggest-mode").textContent+" with a "+$("automix-suggest-duration").textContent+" blend.");
 window.setTimeout(()=>{if(button.isConnected)button.textContent="Use suggestion"},1800);
});

function restoreAutoMixTempo(id,durationMs=6000){
 const deck=decks[id],slider=$("pitch-"+id);if(!deck||!slider)return;
 const from=Number(slider.value)||1,to=Number(deck.autoMixRestoreRate)||1;
 deck.autoMixRestoreRate=null;
 if(Math.abs(from-to)<.001){slider.value=String(to);setPitch(id);return}
 const started=performance.now(),duration=Math.max(1000,durationMs);
 const timer=setInterval(()=>{
  const p=Math.min(1,(performance.now()-started)/duration),eased=p*p*(3-2*p);
  const value=from+(to-from)*eased;
  slider.value=value.toFixed(4);setPitch(id);
  if(p>=1){clearInterval(timer);slider.value=String(to);setPitch(id)}
 },50);
}
function beatSync(id){
 const other=id==="a"?"b":"a",source=decks[other],target=decks[id],sourceBpm=deckBpm(other),targetBpm=deckBpm(id);
 if(!source?.track||!target?.track||!sourceBpm||!targetBpm){say("Load both decks and detect or enter a BPM for each before synchronising.");return}
 const rate=sourceBpm/targetBpm;if(rate<.8||rate>1.2){say("The BPM difference is outside the available ±20% pitch range. Adjust the tempo manually first.");return}
 const sourcePeriod=60/sourceBpm,targetPeriod=60/targetBpm;
 const sourcePhase=((source.audio.currentTime-source.beatOffset)/sourcePeriod%1+1)%1;
 target.audio.currentTime=Math.max(0,target.beatOffset+sourcePhase*targetPeriod);
 $("pitch-"+id).value=rate;setPitch(id);target.syncTo=other;
 say("Deck "+id.toUpperCase()+" beat-synchronised to Deck "+other.toUpperCase()+" at "+sourceBpm.toFixed(1)+" BPM.")
}
async function detectBpm(id){
 const d=decks[id],button=$("detect-"+id);if(!d?.track){say("Load a track on Deck "+id.toUpperCase()+" first.");return}
 const job=++bpmAnalysisJobs[id];button.disabled=true;button.textContent="Analysing…";$("bpm-info-"+id).textContent="Analysing audio…";
 try{
  let buffer;
  if(d.track.file)buffer=await d.track.file.arrayBuffer();
  else{const response=await fetch(d.track.url,{headers:{Authorization:"Bearer "+(localStorage.getItem("pulsedeck_onedock_token")||"")}});if(!response.ok)throw Error("Could not read this OneDock track for analysis.");const length=Number(response.headers.get("content-length")||0);if(length>60*1024*1024)throw Error("This track is too large for in-browser BPM analysis (60 MB limit).");buffer=await response.arrayBuffer()}
  if(job!==bpmAnalysisJobs[id])return;
  const Context=window.AudioContext||window.webkitAudioContext;if(!Context)throw Error("Web Audio is not supported in this browser.");const context=new Context();let decoded;
  try{decoded=await context.decodeAudioData(buffer.slice(0))}finally{await context.close().catch(()=>{})}
  const channels=decoded.numberOfChannels,duration=decoded.duration,stride=Math.max(1,Math.floor(decoded.sampleRate/11025)),sampleRate=decoded.sampleRate/stride,count=Math.floor(decoded.length/stride),mono=new Float32Array(count);
  for(let ch=0;ch<channels;ch++){const data=decoded.getChannelData(ch);for(let i=0,k=0;i<count;i++,k+=stride)mono[i]+=data[k]/channels}
  const hop=256,frames=Math.floor(count/hop),energy=new Float32Array(frames);let previous=0;
  for(let i=0;i<frames;i++){let sum=0;for(let n=0;n<hop;n++){const v=mono[i*hop+n];sum+=v*v}const rms=Math.sqrt(sum/hop);energy[i]=Math.max(0,rms-previous);previous=rms}
  let mean=0;for(const value of energy)mean+=value;mean/=Math.max(1,frames);for(let i=0;i<frames;i++)energy[i]=Math.max(0,energy[i]-mean*.35);
  const frameRate=sampleRate/hop,minLag=Math.floor(frameRate*60/200),maxLag=Math.ceil(frameRate*60/60);let bestLag=0,bestScore=-1;
  for(let lag=minLag;lag<=Math.min(maxLag,frames/2);lag++){let score=0,a2=0,b2=0;for(let i=lag;i<frames;i++){const a=energy[i],b=energy[i-lag];score+=a*b;a2+=a*a;b2+=b*b}score/=Math.sqrt(a2*b2)||1;if(score>bestScore){bestScore=score;bestLag=lag}}
  if(!bestLag||bestScore<.015)throw Error("No reliable beat pattern found. Try a clearer, rhythm-led track.");
  let bpm=60*frameRate/bestLag;const half=bpm/2,double=bpm*2;if(half>=70&&half<=140&&Math.abs(half-120)<Math.abs(bpm-120))bpm=half;if(double>=70&&double<=180&&bpm<90)bpm=double;
  bpm=Math.max(60,Math.min(200,bpm));const rounded=Math.round(bpm*10)/10;if(job!==bpmAnalysisJobs[id])return;
  const period=60/rounded;let bestOffset=0,bestPhase=-Infinity;
  for(let p=0;p<40;p++){const offset=p/40*period;let score=0;for(let t=0;t<duration;t+=period){const frame=Math.round((t+offset)*frameRate);if(frame>=0&&frame<frames)score+=energy[frame]}if(score>bestPhase){bestPhase=score;bestOffset=offset}}
  d.beatOffset=bestOffset;d.analysis=analyseSections(decoded,rounded,bestOffset);d.key=estimateMusicalKey(decoded);setDeckBpm(id,rounded,1);const sections=d.analysis;$("bpm-info-"+id).textContent+=" · phrases 8/16/32 · intro "+Math.round(sections.introEnd)+"s · vocal signal "+Math.round(sections.vocalLikelihood*100)+"%";
  say("Deck "+id.toUpperCase()+" analysed: "+rounded.toFixed(1)+" BPM. Use Sync on the other deck to align its beat grid.")
  updateAutoMixMatch();
 }catch(error){if(job===bpmAnalysisJobs[id]){$("bpm-info-"+id).textContent="BPM detection unavailable";say(error.message)}}
 finally{if(job===bpmAnalysisJobs[id]){button.disabled=!d.track;button.textContent="Detect BPM"}}
}
async function detectBpmForSmartMix(id){
 const d=decks[id];
 if(!d?.track)throw Error("Load a track on Deck "+id.toUpperCase()+" first.");
 d.bpm=null;
 await detectBpm(id);
 const bpm=Number(d.bpm);
 if(!Number.isFinite(bpm)||bpm<60||bpm>200)throw Error("Could not automatically detect a reliable BPM for Deck "+id.toUpperCase()+". Try a clearer rhythm-led track.");
 return bpm;
}

function wireDeck(id){
 const d=()=>decks[id];$("file-"+id).addEventListener("change",e=>load(id,e.target.files[0]));
 $("play-"+id).addEventListener("click",()=>play(id));
 $("cue-"+id).addEventListener("click",async()=>{const deck=d();if(!deck.track){say("Load a track on Deck "+id.toUpperCase()+" first.");return}if(!deck.audio.paused){deck.cue=deck.audio.currentTime;deck.audio.pause();say("Cue point set on Deck "+id.toUpperCase()+".");return}deck.audio.currentTime=deck.cue;try{await startDeck(id);say("Cue preview playing on Deck "+id.toUpperCase()+".")}catch(error){say("Cue preview failed on Deck "+id.toUpperCase()+": "+(error?.message||"audio playback failed"))}});
 $("loop-"+id).addEventListener("click",()=>{d().loop=!d().loop;$("loop-"+id).classList.toggle("active",d().loop);$("loop-"+id).textContent=d().loop?"↻ Loop ON":"↻ Loop 4";if(d().loop&&d().audio.duration){const start=d().audio.currentTime;d().loopStart=start;d().loopEnd=start+8}});
 $("sync-"+id).addEventListener("click",()=>beatSync(id));
 $("detect-"+id).addEventListener("click",()=>void detectBpm(id));
 $("gain-"+id).addEventListener("input",e=>{ensureAudio();d().gain.gain.value=Number(e.target.value)});
 for(const band of ["low","mid","high"])$(band+"-"+id).addEventListener("input",e=>{ensureAudio();d()[band].gain.value=Number(e.target.value)});
 $("pitch-"+id).addEventListener("input",()=>setPitch(id));
 for(const name of stemNames){const button=$("stem-"+id+"-"+name);button.addEventListener("click",()=>{ensureAudio();const deck=d();deck.stemOn[name]=!deck.stemOn[name];button.classList.toggle("is-on",deck.stemOn[name]);button.setAttribute("aria-pressed",String(deck.stemOn[name]));applyStems(id);const active=stemNames.filter(part=>deck.stemOn[part]);say(active.length===stemNames.length?"Deck "+id.toUpperCase()+" stems reset to the full track.":"Deck "+id.toUpperCase()+" stems: "+active.map(part=>part[0].toUpperCase()+part.slice(1)).join(", ")+"." );});}
 for(let n=1;n<=4;n++){const button=$("hotcue-"+id+"-"+n);button.addEventListener("click",()=>{const d0=d(),index=n-1;if(!d0.track)return;if(d0.hotCues[index]===null){d0.hotCues[index]=d0.audio.currentTime;button.textContent="H"+n+" "+fmt(d0.audio.currentTime);button.classList.add("active");say("Hot cue "+n+" set on Deck "+id.toUpperCase()+".");}else{d0.audio.currentTime=d0.hotCues[index];if(d0.audio.paused)play(id);say("Jumped to hot cue "+n+" on Deck "+id.toUpperCase()+".");}});button.addEventListener("contextmenu",event=>{event.preventDefault();d().hotCues[n-1]=null;button.textContent="HOT "+n;button.classList.remove("active");say("Hot cue "+n+" cleared.");});}
 document.querySelectorAll("[data-jump-deck='"+id+"']").forEach(button=>button.addEventListener("click",()=>jumpBeat(id,Number(button.dataset.jump))));
 $("headphone-"+id).addEventListener("click",async()=>{ensureAudio();await audioContext.resume();const enabled=d().cueGain.gain.value<.5;d().cueGain.gain.setTargetAtTime(enabled?1:0,audioContext.currentTime,.015);if(enabled){try{await cueAudio.play()}catch{}}$("headphone-"+id).classList.toggle("active",enabled);$("headphone-"+id).textContent=enabled?"🎧 CUE ON":"🎧 CUE";say("Deck "+id.toUpperCase()+" headphone preview "+(enabled?"enabled":"muted")+".");});


 $("bpm-"+id).addEventListener("change",()=>{d().bpm=Number($("bpm-"+id).value)||null;if(d().track)d().track.bpm=d().bpm;$("bpm-info-"+id).textContent="Manual "+$("bpm-"+id).value+" BPM";say("Deck "+id.toUpperCase()+" BPM set to "+$("bpm-"+id).value+".")});
 $("seek-"+id).addEventListener("input",e=>{if(d().audio.duration)d().audio.currentTime=d().audio.duration*Number(e.target.value)/100});
 d().audio.addEventListener("loadedmetadata",()=>{$("duration-"+id).textContent=fmt(d().audio.duration);$("seek-"+id).max=100;$("detect-"+id).disabled=!d().track});
 d().audio.addEventListener("error",()=>{const error=d().audio.error;const reasons={1:"loading was cancelled",2:"the file could not be fetched",3:"the audio format could not be decoded",4:"the audio format is not supported"};say("Deck "+id.toUpperCase()+" audio error: "+(reasons[error?.code]||"unknown media error")+". Check the file format or Drive access.");$("play-"+id).disabled=false;$("play-"+id).textContent="▶ Play";});
 d().audio.addEventListener("playing",()=>{$("play-"+id).disabled=false;$("play-"+id).textContent="Ⅱ Pause";$("disc-"+id).classList.add("playing")});
 d().audio.addEventListener("pause",()=>{if(d().track){$("play-"+id).disabled=false;$("play-"+id).textContent="▶ Play";$("disc-"+id).classList.remove("playing")}});
 d().audio.addEventListener("timeupdate",()=>{const a=d().audio;if(a.duration){const p=a.currentTime/a.duration*100;$("seek-"+id).value=p;$("elapsed-"+id).textContent=fmt(a.currentTime);$("progress-"+id).style.width=p+"%"}if(d().loop&&d().loopEnd&&a.currentTime>=d().loopEnd)a.currentTime=d().loopStart});
 d().audio.addEventListener("ended",()=>{$("play-"+id).textContent="▶ Play";$("disc-"+id).classList.remove("playing")});
}
function sample(kind){if(!pulsedeckRecordingEntitled){say("Performance Pads require Pulsedeck Premium.");return}ensureAudio();audioContext.resume();const now=audioContext.currentTime,osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.connect(gain);gain.connect(master);const presets={kick:[75,"sine",.22],clap:[190,"triangle",.12],hat:[7000,"square",.045],sweep:[420,"sawtooth",.4]};const [freq,wave,duration]=presets[kind];osc.type=wave;osc.frequency.setValueAtTime(freq,now);if(kind==="kick")osc.frequency.exponentialRampToValueAtTime(35,now+duration);if(kind==="sweep")osc.frequency.exponentialRampToValueAtTime(2200,now+duration);gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(kind==="hat"?.12:.6,now+.008);gain.gain.exponentialRampToValueAtTime(.0001,now+duration);osc.start(now);osc.stop(now+duration+.02)}
function setFx(kind,id){if(!pulsedeckRecordingEntitled){say("Performance effects require Pulsedeck Premium.");return}
 ensureAudio();
 const deck=decks[id];if(!deck)return;
 const buttons=[...document.querySelectorAll('[data-fx-deck="'+id+'"]')];
 const active=kind!=="reset"&&buttons.find(b=>b.dataset.fx===kind)?.classList.contains("active");
 if(deck.fx){deck.fx.disconnect();deck.fx=null}
 deck.channel.disconnect();deck.channel.connect(deck.cross);deck.channel.connect(deck.cueGain);
 if(!active&&kind==="filter"){
  const filter=audioContext.createBiquadFilter();filter.type="lowpass";filter.frequency.value=950;
  deck.channel.disconnect(deck.cross);deck.channel.connect(filter);filter.connect(deck.cross);
  deck.fx={disconnect(){filter.disconnect()}};
 }else if(!active&&kind==="echo"){
  const delay=audioContext.createDelay(1),feedback=audioContext.createGain(),wet=audioContext.createGain();
  delay.delayTime.value=.28;feedback.gain.value=.28;wet.gain.value=.35;
  deck.channel.connect(delay);delay.connect(feedback);feedback.connect(delay);delay.connect(wet);wet.connect(deck.cross);
  deck.fx={disconnect(){delay.disconnect();feedback.disconnect();wet.disconnect()}};
 }else if(!active&&kind==="flanger"){
  const delay=audioContext.createDelay(.05),wet=audioContext.createGain();
  delay.delayTime.value=.008;wet.gain.value=.6;deck.channel.connect(delay);delay.connect(wet);wet.connect(deck.cross);
  deck.fx={disconnect(){delay.disconnect();wet.disconnect()}};
 }
 buttons.forEach(b=>b.classList.toggle("active",b.dataset.fx===kind&&!active));
 say(kind==="reset"?"Deck "+id.toUpperCase()+" effects reset.":active?"Deck "+id.toUpperCase()+" effect disabled.":kind.toUpperCase()+" enabled on Deck "+id.toUpperCase()+".");
}
document.querySelectorAll("[data-fx][data-fx-deck]").forEach(button=>button.addEventListener("click",()=>setFx(button.dataset.fx,button.dataset.fxDeck)));
$("library-files").addEventListener("change",e=>{const selected=[...e.target.files];const files=selected.filter(file=>file.type.startsWith("audio/")||/\.(mp3|wav|m4a|aac|ogg|oga|flac|opus|aiff|aif)$/i.test(file.name));if(!files.length){say("No supported audio files found. Choose MP3, WAV, M4A, AAC, OGG, FLAC or OPUS files.");e.target.value="";return;}const before=crate.length;files.forEach(addCrate);const added=crate.length-before;renderCrate();say(added+" audio file(s) imported to this session’s My Music list.");e.target.value=""});
$("keylock-a").addEventListener("click",()=>toggleKeylock("a"));
$("keylock-b").addEventListener("click",()=>toggleKeylock("b"));$("keylock-c").addEventListener("click",()=>toggleKeylock("c"));$("keylock-d").addEventListener("click",()=>toggleKeylock("d"));
function toggleKeylock(id){const d=decks[id];if(!d)return;d.keylock=!d.keylock;d.audio.preservesPitch=d.keylock;if("webkitPreservesPitch" in d.audio)d.audio.webkitPreservesPitch=d.keylock;if("mozPreservesPitch" in d.audio)d.audio.mozPreservesPitch=d.keylock;const button=$("keylock-"+id);button.classList.toggle("active",d.keylock);button.textContent=d.keylock?"KEYLOCK ON":"KEYLOCK OFF";button.setAttribute("aria-pressed",String(d.keylock));say("Deck "+id.toUpperCase()+" key lock "+(d.keylock?"enabled.":"disabled."))}
ensureAudio();
for(const id of ["a","b","c","d"]){wireDeck(id);drawWave(id)}
$("crossfader").addEventListener("input",updateCross);
const cueVolume=$("pd-cue-volume"),cueMix=$("pd-cue-mix");
function updateCueControls(){if(!audioContext)return;if(cueVolume)cueBus.gain.setTargetAtTime(Number(cueVolume.value)/100,audioContext.currentTime,.02);if(cueMix)cueMasterGain.gain.setTargetAtTime(Number(cueMix.value)/100,audioContext.currentTime,.02);if($("pd-cue-volume-value"))$("pd-cue-volume-value").textContent=(cueVolume?.value||80)+"%";if($("pd-cue-mix-value"))$("pd-cue-mix-value").textContent=(cueMix?.value||0)+"%"}
cueVolume?.addEventListener("input",updateCueControls);cueMix?.addEventListener("input",updateCueControls);updateCueControls();
$("channel-a").addEventListener("input",e=>{ensureAudio();decks.a.channel.gain.value=Number(e.target.value)});
$("channel-b").addEventListener("input",e=>{ensureAudio();decks.b.channel.gain.value=Number(e.target.value)});for(const id of ["c","d"])$("channel-"+id).addEventListener("input",e=>{ensureAudio();decks[id].channel.gain.value=Number(e.target.value)});
$("stop-all").addEventListener("click",()=>{for(const id of ["a","b"]){if(decks[id]){decks[id].audio.pause();$("play-"+id).disabled=!decks[id].track;$("play-"+id).textContent="▶ Play";$("disc-"+id).classList.remove("playing")}}stopAutoMixTimers();$("automix").disabled=false;$("automix").textContent="▶ Start AutoMix";$("mix-in-now").disabled=true;hideAutoMixProgress();say("Both decks stopped.")});
function setMixCross(value,style){const x=Math.max(0,Math.min(1,value));$("crossfader").value=String(x);if(!audioContext)return;const a=style==="linear"?1-x:Math.cos(x*Math.PI/2),b=style==="linear"?x:Math.sin(x*Math.PI/2);for(const id of ["a","c"])decks[id].cross.gain.setTargetAtTime(a,audioContext.currentTime,.025);for(const id of ["b","d"])decks[id].cross.gain.setTargetAtTime(b,audioContext.currentTime,.025)}
function stopAutoMixTimers(){if(autoMixTimer){clearInterval(autoMixTimer);autoMixTimer=null}if(autoMixFadeTimer){clearInterval(autoMixFadeTimer);autoMixFadeTimer=null}}
function updateAutoMixProgress(activeId,queuedId,triggerAt,transitioning=false,transitionStarted=0){
 const panel=$("automix-progress"),current=$("automix-current"),next=$("automix-next"),countdown=$("automix-countdown"),bar=$("automix-progress-bar"),phase=$("automix-phase");
 if(!panel)return;
 const active=decks[activeId],queued=decks[queuedId];
 panel.hidden=false;
 current.textContent=active?.track?.name||"Waiting for current track";
 next.textContent=queued?.track?.name||"Waiting for next track";const live=$("automix-next-live");if(live)live.textContent=next.textContent;
 const picker=$("automix-queue-select");
 if(picker){const selected=queued?.track?.id||"";if(picker.dataset.queuedId!==selected){picker.replaceChildren(new Option("Choose a track",""));crate.forEach(item=>{const track=item.track;if(track?.id&&track.id!==active?.track?.id)picker.add(new Option(track.name,track.id))});picker.value=selected;picker.dataset.queuedId=selected;}picker.disabled=transitioning||!autoMixContinuous;}
 if(transitioning){
  const elapsed=Math.max(0,(performance.now()-transitionStarted)/1000),remaining=Math.max(0,autoMixDuration-elapsed);
  countdown.textContent=fmt(remaining);
  phase.textContent="CROSSFADE IN PROGRESS";
  bar.style.width=Math.min(100,elapsed/Math.max(1,autoMixDuration)*100)+"%";
 }else{
  const remaining=Math.max(0,triggerAt-(active?.audio?.currentTime||0));
  countdown.textContent=fmt(remaining);
  phase.textContent=remaining>0?"NEXT TRANSITION IN":"TRANSITION STARTING";
  const total=Math.max(1,active?.audio?.duration||1);
  bar.style.width=Math.min(100,Math.max(0,(active.audio.currentTime/total)*100))+"%";
 }
}
function hideAutoMixProgress(){const panel=$("automix-progress");if(panel)panel.hidden=true}

function nextCrateTrackAfter(track,previousTrack=null){
 while(upNext.length){const queued=upNext.shift();if(queued?.id&&queued.id!==track?.id&&!playedTrackIds.has(queued.id)){renderUpNext();renderCrate();return queued}}
 if(!track?.id||crate.length<2)return null;
 // Randomly choose from the whole crate, excluding the track currently
 // playing and (when the crate has 3+ tracks) the track that just finished.
 const eligible=crate.map(item=>item.track).filter(candidate=>
  candidate?.id&&candidate.id!==track.id&&candidate.id!==previousTrack?.id&&!playedTrackIds.has(candidate.id)
 );
 // A two-track crate must still be able to alternate between its two tracks.
 // With exactly two tracks, keep alternating once both have played; larger crates still finish after every track has had a turn.
 const choices=eligible.length?eligible:(crate.length===2?crate.map(item=>item.track).filter(candidate=>candidate?.id&&candidate.id!==track.id):[]);
 if(!choices.length)return null;
 const energy=$("automix-energy")?.value||"build";
 const currentBpm=Number(track.bpm)||Number(decks[autoMixActiveDeck]?.bpm)||0;
 const withBpm=choices.filter(candidate=>Number(candidate.bpm)>0);
 if(currentBpm&&withBpm.length){
  const ranked=withBpm.slice().sort((a,b)=>Number(a.bpm)-Number(b.bpm));
  if(energy==="build"){const higher=ranked.filter(candidate=>Number(candidate.bpm)>=currentBpm-.5);if(higher.length)return autoMixShuffle?higher[Math.floor(Math.random()*higher.length)]:higher[0]}
  else if(energy==="drop"){const lower=ranked.filter(candidate=>Number(candidate.bpm)<=currentBpm+.5);if(lower.length)return autoMixShuffle?lower[Math.floor(Math.random()*lower.length)]:lower[lower.length-1]}
  else if(!autoMixShuffle)return ranked.slice().sort((a,b)=>Math.abs(Number(a.bpm)-currentBpm)-Math.abs(Number(b.bpm)-currentBpm))[0];
 }
 return choices[Math.floor(Math.random()*choices.length)];
}
function smartTransitionPoint(active,queued,duration){
 const length=active.audio.duration,desired=Math.max(0,length-duration),analysis=active.analysis;
 let trigger=analysis?phraseAlignedStart(analysis,desired):desired;
 // Prefer a detected breakdown near the planned hand-off, then release on its following energy rise.
 const breakdown=(analysis?.breakdowns||[]).find(section=>section.start>=Math.max(0,desired-24)&&section.start<=Math.min(length-duration+8,desired+24));
 if(breakdown)trigger=breakdown.start;
 // If both tracks are likely vocal-led, favour a vocal gap in the outgoing track.
 if(analysis&&queued.analysis&&queued.analysis.vocalLikelihood>.2){
  const start=Math.max(0,Math.floor(trigger)),end=Math.min(analysis.vocalFrames.length-4,start+20);
  for(let t=start;t<end;t++){if(!analysis.vocalFrames.slice(t,t+4).some(Boolean)){trigger=t;break}}
 }
 if(analysis&&analysis.outroStart<length-1)trigger=Math.min(trigger,Math.max(0,analysis.outroStart-duration*.6));
 return Math.max(0,Math.min(length-1,trigger));
}
async function armNextAutoMix(activeId,queuedId,button){
 const active=decks[activeId],queued=decks[queuedId];
 if(!autoMixContinuous||!active?.track||!queued?.track)return;
 const duration=active.audio.duration;
 if(!Number.isFinite(duration)||duration<=0){say("Continuous AutoMix is waiting for the active track duration.");return}
 if(["smart","beatmatch","phrase","bass-swap"].includes(autoMixMode)){
  try{
   const activeBpm=await detectBpmForSmartMix(activeId);
   const queuedBpm=await detectBpmForSmartMix(queuedId);
   const ratio=activeBpm/queuedBpm;
   if(ratio>=.8&&ratio<=1.2){queued.autoMixRestoreRate=Number($("pitch-"+queuedId).value)||1;beatSync(queuedId);}
   else say("Next track queued. BPMs differ beyond the pitch-match range; using a standard crossfade.");
  }catch(error){say("Next track queued; BPM matching unavailable, using a standard crossfade.");}
 }
 // Do not arm the end-of-track timer until the queued deck has real media data.
 try{await waitForDeckReady(queuedId)}catch(error){
  autoMixContinuous=false;stopAutoMixTimers();button.disabled=false;button.textContent="▶ Start AutoMix";hideAutoMixProgress();
  say("Continuous AutoMix paused: "+error.message);return;
 }
 if(!autoMixContinuous)return;
 const triggerAt=smartTransitionPoint(active,queued,autoMixDuration);
 const begin=async()=>{
  if(!autoMixContinuous)return;
  if(autoMixTimer){clearInterval(autoMixTimer);autoMixTimer=null}
  try{await startMixTransition(activeId,queuedId,autoMixDuration,autoMixStyle,button)}
  catch(error){stopAutoMixTimers();autoMixContinuous=false;button.disabled=false;button.textContent="▶ Start AutoMix";hideAutoMixProgress();say("AutoMix transition failed: "+(error?.message||"Could not start next deck."))}
 };
 updateAutoMixProgress(activeId,queuedId,triggerAt);
 if(active.audio.currentTime>=triggerAt){await begin();return}
 button.disabled=false;button.textContent="Ⅱ Stop AutoMix";
 $("mix-in-now").disabled=false;
 autoMixTimer=setInterval(()=>{if(!autoMixContinuous||autoMixFadeTimer)return;updateAutoMixProgress(activeId,queuedId,triggerAt);if(active.audio.ended||active.audio.currentTime>=triggerAt)void begin()},250);
 say("Continuous AutoMix armed. Deck "+activeId.toUpperCase()+" is playing; Deck "+queuedId.toUpperCase()+" will fade in near the end.");
}
$("automix-queue-select").addEventListener("change",async event=>{
 const selectedId=event.target.value;
 if(!selectedId||!autoMixContinuous||autoMixFadeTimer)return;
 const activeId=autoMixActiveDeck,queuedId=activeId==="a"?"b":"a";
 const selected=crate.find(item=>item.track?.id===selectedId)?.track;
 if(!selected)return;
 if(autoMixTimer){clearInterval(autoMixTimer);autoMixTimer=null;}
 event.target.disabled=true;
 const loaded=await load(queuedId,selected,false);
 if(!loaded){event.target.disabled=false;autoMixContinuous=false;stopAutoMixTimers();$("automix").disabled=false;$("automix").textContent="▶ Start AutoMix";hideAutoMixProgress();say("AutoMix paused: the selected next track could not be loaded.");return;}
 for(let i=upNext.length-1;i>=0;i--)if(upNext[i].id===selected.id)upNext.splice(i,1);
 renderUpNext();renderCrate();
 say("Next track confirmed on Deck "+queuedId.toUpperCase()+": "+selected.name+".");
 await armNextAutoMix(activeId,queuedId,$("automix"));
 if(autoMixContinuous)event.target.disabled=false;
});
$("mix-in-now").addEventListener("click",async()=>{
 if(!autoMixContinuous||autoMixFadeTimer)return;
 const fromId=autoMixActiveDeck,toId=fromId==="a"?"b":"a",button=$("automix");
 if(!decks[fromId]?.track||!decks[toId]?.track){say("Load a track on the other deck before mixing in.");return}
 if(autoMixTimer){clearInterval(autoMixTimer);autoMixTimer=null}
 $("mix-in-now").disabled=true;
 say("Mixing Deck "+toId.toUpperCase()+" in now. Skipping the remaining playback on Deck "+fromId.toUpperCase()+".");
 try{await startMixTransition(fromId,toId,autoMixDuration,autoMixStyle,button)}
 catch(error){$("mix-in-now").disabled=false;say("Could not mix in the next deck: "+(error?.message||"Please check the loaded track."))}
});
async function startMixTransition(fromId,toId,duration,style,button){
 const from=decks[fromId],to=decks[toId];
 // Final guard: a deck must be decoded enough to play before the crossfade begins.
 await waitForDeckReady(toId);
 await startDeck(toId);
 const transitionStarted=performance.now();updateAutoMixProgress(fromId,toId,0,true,transitionStarted);
 const steps=Math.max(1,Math.round(duration*10));let count=0;
 const resetTone=deck=>{if(!deck)return;deck.low.gain.value=0;deck.mid.gain.value=0;deck.high.gain.value=0};
 resetTone(from);resetTone(to);
 if(autoMixMode==="cut"){setMixCross(toId==="b"?0:1,style);from.audio.pause();from.audio.currentTime=Math.max(0,from.audio.duration-.05);setMixCross(toId==="b"?1:0,style);}

 autoMixFadeTimer=setInterval(async()=>{
  count++;const progress=Math.min(1,count/steps);
  updateAutoMixProgress(fromId,toId,0,true,transitionStarted);
  const incoming=toId==="b"?progress:1-progress,outgoing=1-incoming;
  if(autoMixMode==="cut"){
   if(progress>=.5)setMixCross(toId==="b"?1:0,style);
   else setMixCross(toId==="b"?0:1,style);
  }else setMixCross(incoming,style);
  if(autoMixMode==="bass-swap"){
   // Keep the outgoing low end until halfway, then hand bass to the incoming deck.
   from.low.gain.value=progress<.5?0:Math.max(-18,-18*(progress-.5)*2);
   to.low.gain.value=progress<.5?Math.min(0,-18+36*progress):0;
   from.mid.gain.value=0;to.mid.gain.value=0;
  }else if(autoMixMode==="filter"){
   from.high.gain.value=-12*progress;from.low.gain.value=-5*progress;
   to.high.gain.value=-12*(1-progress);to.low.gain.value=-5*(1-progress);
  }else if(autoMixMode==="echo-out"){
   // Echo-style tonal exit: progressively thin and lower the outgoing track.
   from.high.gain.value=-2-10*progress;from.mid.gain.value=-3*progress;from.low.gain.value=-6*progress;
  }else if(autoMixMode==="cut"){
   from.low.gain.value=progress<.5?0:-18;to.low.gain.value=progress<.5?-18:0;
  }else{
   from.low.gain.value=0;to.low.gain.value=0;
  }
  if(progress>=1){
   clearInterval(autoMixFadeTimer);autoMixFadeTimer=null;
   from.audio.pause();resetTone(from);resetTone(to);$("play-"+fromId).textContent="▶ Play";$("disc-"+fromId).classList.remove("playing");
   autoMixActiveDeck=toId;
   restoreAutoMixTempo(toId);
   $("mix-in-now").disabled=!autoMixContinuous;
   const justFinished=from.track;
   const next=nextCrateTrackAfter(to.track,justFinished);
   if(autoMixContinuous&&next){
    const loaded=await load(fromId,next,false);
    if(!loaded){autoMixContinuous=false;stopAutoMixTimers();button.disabled=false;button.textContent="▶ Start AutoMix";hideAutoMixProgress();say("AutoMix stopped: the next track could not be loaded on Deck "+fromId.toUpperCase()+".");return;}
    say("Deck "+toId.toUpperCase()+" is playing. Next track loaded on Deck "+fromId.toUpperCase()+": "+next.name+".");
    void armNextAutoMix(toId,fromId,button);
   }else{
    autoMixContinuous=false;
    if(autoMixTimer){clearInterval(autoMixTimer);autoMixTimer=null}
    button.disabled=false;button.textContent="▶ Start AutoMix";hideAutoMixProgress();
    say(next?"AutoMix finished.":"AutoMix reached the end of Up Next. Add more tracks to continue.");
   }
  }
 },100);
 say("Deck "+toId.toUpperCase()+" started. Fading over "+duration+" seconds.");
}

$("automix-shuffle").addEventListener("click",()=>{
 autoMixShuffle=!autoMixShuffle;
 if(autoMixShuffle){
  for(let i=upNext.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[upNext[i],upNext[j]]=[upNext[j],upNext[i]]}
 }
 const button=$("automix-shuffle");
 button.textContent=autoMixShuffle?"🔀 Shuffle On":"🔀 Shuffle Off";
 button.setAttribute("aria-pressed",String(autoMixShuffle));
 button.classList.toggle("active",autoMixShuffle);
 renderUpNext();renderCrate();
 say(autoMixShuffle?"AutoMix shuffle enabled. The remaining queue is shuffled and future tracks will be selected randomly, while favouring your energy setting.":"AutoMix shuffle disabled. The remaining queue will play in its current order.");
});
$("automix").addEventListener("click",async()=>{
 const button=$("automix");
 if(autoMixContinuous||autoMixTimer||autoMixFadeTimer){autoMixContinuous=false;stopAutoMixTimers();const active=autoMixActiveDeck,other=active==="a"?"b":"a";decks[other].audio.pause();setMixCross(active==="a"?0:1,autoMixStyle);button.disabled=false;button.textContent="▶ Start AutoMix";hideAutoMixProgress();say("Continuous AutoMix stopped. Deck "+active.toUpperCase()+" remains playing.");return}
 const a=decks.a,b=decks.b;
 const mode=$("automix-mode").value,duration=Number($("automix-duration").value),style=$("automix-style").value;autoMixContinuous=true;autoMixActiveDeck="a";autoMixMode=mode;autoMixDuration=duration;autoMixStyle=style;
 button.disabled=true;button.textContent="Preparing decks…";
 try{
  ensureAudio();
  const loadedIds=[a.track?.id,b.track?.id].filter(Boolean);
  const takeNextForDeck=excluded=>{
   while(upNext.length){
    const candidate=upNext[0];
    if(!candidate?.id||excluded.includes(candidate.id)||playedTrackIds.has(candidate.id)){upNext.shift();continue}
    upNext.shift();renderUpNext();renderCrate();return candidate;
   }
   return null;
  };
  if(!a.track){
   const first=takeNextForDeck(loadedIds);
   if(!first)throw Error("Load two tracks or add tracks to Up Next before starting AutoMix.");
   if(!await load("a",first,false))throw Error("The first track could not be loaded on Deck A. Check its OneDock stream and try again.");
   loadedIds.push(first.id);
  }
  if(!b.track){
   const second=takeNextForDeck(loadedIds);
   if(!second)throw Error("Deck B needs a different next track. Add another track to Up Next.");
   if(!await load("b",second,false))throw Error("The next track could not be loaded on Deck B. Check its OneDock stream and try again.");
   loadedIds.push(second.id);
  }
  renderUpNext();renderCrate();
  b.audio.pause();b.audio.currentTime=0;
  setMixCross(0,style);
  // Start Deck A directly from the user's click. Do not reject just because
  // duration metadata has not arrived yet; play() can initiate media loading.
  if(a.audio.paused)await startDeck("a");
  if(!Number.isFinite(a.audio.duration)||a.audio.duration<=0)throw Error("Deck A started, but its duration is not available yet. Wait for the track time to appear and press AutoMix again.");
  if(["smart","beatmatch","phrase","bass-swap"].includes(mode)){
   button.textContent="Deck A playing · analysing BPMs…";
   say("Deck A is playing. Analysing both tracks for the end-of-track transition…");
   const bpmA=await detectBpmForSmartMix("a");
   const bpmB=await detectBpmForSmartMix("b");
   const rate=bpmA/bpmB;
   if(rate>=.8&&rate<=1.2){
    b.autoMixRestoreRate=Number($("pitch-b").value)||1;
    beatSync("b");
    say("Deck A is playing. Detected "+bpmA.toFixed(1)+" BPM and "+bpmB.toFixed(1)+" BPM. Deck B matched and queued for the transition.");
   }else{
    // BPM mismatch must never prevent the second track from loading.
    // Keep its original tempo and use the selected standard crossfade.
    $("pitch-b").value=1;setPitch("b");
    say("Deck A is playing. BPMs differ ("+bpmA.toFixed(1)+" / "+bpmB.toFixed(1)+"); Deck B will still load using a standard crossfade.");
   }
  }
  // Initial Deck B must also be fully ready before Deck A reaches its fade window.
  await waitForDeckReady("b");
  const triggerAt=smartTransitionPoint(a,b,duration);
  updateAutoMixProgress("a","b",triggerAt);
  if(a.audio.currentTime>=triggerAt){
   button.disabled=false;button.textContent="Ⅱ Stop AutoMix";
   await startMixTransition("a","b",duration,style,button);
  }else{
   button.disabled=false;button.textContent="Ⅱ Stop AutoMix";
   say("Smart Mix armed. Deck A is playing; Deck B will start with "+duration+" seconds remaining, then fade in.");
   autoMixTimer=setInterval(async()=>{
    if(autoMixFadeTimer)return;
    updateAutoMixProgress("a","b",triggerAt);
    if(a.audio.ended||a.audio.currentTime>=triggerAt){
     clearInterval(autoMixTimer);autoMixTimer=null;button.disabled=true;button.textContent="Starting Deck B…";
     try{await startMixTransition("a","b",duration,style,button)}
     catch(error){stopAutoMixTimers();button.textContent="▶ Start AutoMix";setMixCross(0,style);say("AutoMix transition failed: "+(error?.message||"Deck B could not start."))}
     finally{button.disabled=false}
    }
   },100);
  }
 }catch(error){
  autoMixContinuous=false;stopAutoMixTimers();hideAutoMixProgress();setMixCross(0,style);button.textContent="▶ Start AutoMix";
  say("AutoMix could not start: "+(error?.message||"audio playback failed"));
 }finally{button.disabled=false}
});
let pulsedeckRecordingEntitled=false;
let pulsedeckEntitlementKnown=false;
let pulsedeckEntitlementCheck=null;
async function checkRecordingEntitlement(){
 if(pulsedeckEntitlementCheck)return pulsedeckEntitlementCheck;
 pulsedeckEntitlementCheck=(async()=>{
  const token=localStorage.getItem("pulsedeck_onedock_token")||"";
  const record=$("record-mix"),saveFile=$("save-mix-file"),saveDrive=$("save-mix-drive"),lock=$("pd-recording-lock"),upgrade=$("pd-recording-upgrade"),tier=$("pd-tier-label");
  if(!token){
   pulsedeckRecordingEntitled=false;pulsedeckEntitlementKnown=true;
   if(tier)tier.textContent="FREE";
   if(record){record.disabled=true;record.textContent="🔒 Record Mix · Premium"}
   if(saveFile)saveFile.disabled=true;if(saveDrive)saveDrive.disabled=true;
   if(lock){lock.hidden=false;lock.textContent="Premium · Connect OneDock to check recording access."}
   if(upgrade)upgrade.hidden=false;
   applyPremiumThemeAccess(false);applyHeadphonePremiumAccess(false);applyPerformancePadAccess(false);
   return false;
  }
  if(tier&&!pulsedeckEntitlementKnown)tier.textContent="CHECKING…";
  if(record){record.disabled=true;if(!pulsedeckRecordingEntitled)record.textContent="Checking Premium…"}
  try{
   const response=await fetch("https://onedock.cloud/api/account/companion/entitlements",{method:"GET",headers:{Accept:"application/json",Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"});
   if(!response.ok)throw Error("Entitlement check failed ("+response.status+")");
   const data=await response.json();
   pulsedeckRecordingEntitled=data?.authenticated===true&&data?.entitlements?.pulsedeck_recording===true;
   pulsedeckEntitlementKnown=true;
   if(tier)tier.textContent=pulsedeckRecordingEntitled?"PREMIUM":"FREE";
  }catch(error){
   console.warn("Pulsedeck recording entitlement unavailable:",error?.message||error);
   // Do not flash a verified Premium account back to Free on a transient network error.
   if(!pulsedeckEntitlementKnown){pulsedeckRecordingEntitled=false;if(tier)tier.textContent="CHECK ACCESS"}
  }
  if(record){record.disabled=!pulsedeckRecordingEntitled;record.textContent=pulsedeckRecordingEntitled?"● Record mix":"🔒 Record Mix · Premium"}
  if(saveFile)saveFile.disabled=!pulsedeckRecordingEntitled||!lastRecording;
  if(saveDrive)saveDrive.disabled=!pulsedeckRecordingEntitled||!lastRecording;
  if(lock){lock.hidden=pulsedeckRecordingEntitled;lock.textContent=pulsedeckRecordingEntitled?"":"Premium · Unlock recording and save your DJ mixes with Pulsedeck Premium."}
  if(upgrade)upgrade.hidden=pulsedeckRecordingEntitled;
  if(pulsedeckEntitlementKnown)applyPremiumThemeAccess(pulsedeckRecordingEntitled);applyHeadphonePremiumAccess(pulsedeckRecordingEntitled);applyPerformancePadAccess(pulsedeckRecordingEntitled);
  return pulsedeckRecordingEntitled;
 })();
 try{return await pulsedeckEntitlementCheck}finally{pulsedeckEntitlementCheck=null}
}

function applyPerformancePadAccess(allowed){document.querySelectorAll("[data-pd-premium-pad]").forEach(control=>{if(control.matches("button,input,select"))control.disabled=!allowed;control.querySelectorAll?.("button,input,select").forEach(child=>{child.disabled=!allowed})});const note=$("pd-performance-pad-note"),status=$("pd-performance-pad-status");if(note)note.hidden=allowed;if(status)status.textContent=allowed?"PADS UNLOCKED":"PREMIUM ACCESS REQUIRED"}
document.querySelectorAll("[data-sample]").forEach(button=>button.addEventListener("click",()=>sample(button.dataset.sample)));
function applyHeadphonePremiumAccess(allowed){for(const id of ["pd-cue-volume","pd-cue-mix","headphone-a","headphone-b"])if($(id))$(id).disabled=!allowed;const note=$("pd-cue-premium-note");if(note)note.hidden=allowed}
function applyPremiumThemeAccess(allowed){
 const panel=$("pd-premium-themes");if(!panel)return;
 const access=$("pd-theme-access"),lock=$("pd-theme-lock"),custom=$("pd-custom-colours");
 if(access)access.textContent=allowed?"PREMIUM UNLOCKED":"PREMIUM FEATURE";
 if(lock)lock.hidden=allowed;
 panel.classList.toggle("is-locked",!allowed);
 if(!allowed){applyStudioTheme("standard");return}
 const saved=localStorage.getItem("pulsedeck_premium_theme")||"standard";
 applyStudioTheme(saved);
}
function applyStudioTheme(theme){
 const allowed=pulsedeckRecordingEntitled;
 const selected=allowed?theme:"standard";
 const valid=["standard","neon","midnight","club","custom"];
 const name=valid.includes(selected)?selected:"standard";
 document.body.dataset.pdStudioTheme=name;
 const custom=$("pd-custom-colours");if(custom)custom.hidden=name!=="custom"||!allowed;
 document.querySelectorAll(".pd-theme-choice").forEach(button=>{
  const active=button.dataset.pdTheme===name;
  button.classList.toggle("active",active);
  button.setAttribute("aria-pressed",String(active));
  button.classList.toggle("locked",!allowed);
 });
 if(name==="custom"&&allowed){
  const root=document.documentElement;
  const a=$("pd-deck-a-colour")?.value||"#16d5e8",b=$("pd-deck-b-colour")?.value||"#a855f7",accent=$("pd-accent-colour")?.value||a;
  root.style.setProperty("--pd-deck-a",a);root.style.setProperty("--pd-deck-b",b);root.style.setProperty("--pd-theme-accent",accent);
 }else{
  document.documentElement.style.removeProperty("--pd-deck-a");document.documentElement.style.removeProperty("--pd-deck-b");document.documentElement.style.removeProperty("--pd-theme-accent");
 }
 if(allowed)try{localStorage.setItem("pulsedeck_premium_theme",name)}catch{}
}
function initPremiumThemes(){
 document.querySelectorAll(".pd-theme-choice").forEach(button=>button.addEventListener("click",()=>{
  if(!pulsedeckRecordingEntitled){$("pd-theme-lock").hidden=false;say("Premium Themes require an active OneDock Premium subscription.");return}
  applyStudioTheme(button.dataset.pdTheme);
 }));
 try{const saved=JSON.parse(localStorage.getItem("pulsedeck_custom_colours")||"{}");for(const [id,key] of [["pd-deck-a-colour","a"],["pd-deck-b-colour","b"],["pd-accent-colour","accent"]])if(saved[key]&&$(id))$(id).value=saved[key]}catch{} for(const id of ["pd-deck-a-colour","pd-deck-b-colour","pd-accent-colour"]){$(id)?.addEventListener("input",()=>{if(pulsedeckRecordingEntitled){try{localStorage.setItem("pulsedeck_custom_colours",JSON.stringify({a:$("pd-deck-a-colour").value,b:$("pd-deck-b-colour").value,accent:$("pd-accent-colour").value}))}catch{}applyStudioTheme("custom")}})}
 applyPremiumThemeAccess(pulsedeckRecordingEntitled);
}

function updateRecordingTimer(){
 const elapsed=recordingStartedAt?Math.floor((Date.now()-recordingStartedAt)/1000):0;
 const timer=$("recording-timer");
 if(timer)timer.textContent=String(Math.floor(elapsed/60)).padStart(2,"0")+":"+String(elapsed%60).padStart(2,"0");
}
async function downloadLastRecording(){
 if(!await checkRecordingEntitlement()){say("Recording and saving mixes requires active OneDock Premium.");return}
 if(!lastRecording){say("Record and stop a mix before saving.");return}
 const url=URL.createObjectURL(lastRecording),a=document.createElement("a");
 a.href=url;a.download=lastRecording.name;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
 say("Mix downloaded as "+lastRecording.name);
}
initPremiumThemes();
checkRecordingEntitlement();
window.addEventListener("storage",event=>{if(event.key==="pulsedeck_onedock_token")checkRecordingEntitlement()});
$("save-mix-file").addEventListener("click",downloadLastRecording);
$("save-mix-drive").addEventListener("click",async()=>{if(!await checkRecordingEntitlement()){say("Saving mixes requires active OneDock Premium.");return}if(!lastRecording){say("Record and stop a mix first.");return}const button=$("save-mix-drive");button.disabled=true;button.textContent="Saving to Drive…";try{const saved=await uploadResumable(lastRecording,crypto.randomUUID(),null,(loaded,total)=>{button.textContent="Saving "+Math.floor(loaded/Math.max(1,total)*100)+"%";});if(saved?.skipped){say(saved.reason||"Skipped: this song is already in My Music or Flow.");button.textContent="Save to Drive";return;}say("Mix saved to the root of OneDock Drive: "+lastRecording.name);button.textContent="✓ Saved to Drive";}catch(error){say("Could not save mix to Drive: "+error.message);button.textContent="Save to Drive";}finally{button.disabled=false;}});
$("record-mix").addEventListener("click",async()=>{
 if(recorder?.state!=="recording"&&!await checkRecordingEntitlement()){say("Recording and saving mixes requires active OneDock Premium.");return}
 ensureAudio();
 const button=$("record-mix");
 if(recorder?.state==="recording"){button.disabled=true;button.textContent="Finishing…";recorder.stop();return}
 if(!window.MediaRecorder||!recordDestination){say("Audio recording is not supported in this browser.");return}
 const mime=MediaRecorder.isTypeSupported("audio/webm;codecs=opus")?"audio/webm;codecs=opus":"audio/webm";
 recorded=[];lastRecording=null;
 $("save-mix-file").disabled=true;$("save-mix-drive").disabled=true;
 $("save-mix-file").textContent="Save as file";$("save-mix-drive").textContent="Save to Drive";
 try{recorder=new MediaRecorder(recordDestination.stream,{mimeType:mime});}
 catch(error){say("Could not start recording: "+error.message);return}
 recorder.ondataavailable=e=>{if(e.data.size)recorded.push(e.data)};
 recorder.onerror=e=>{say("Recording error: "+(e.error?.message||"The browser could not record the mix."));};
 recorder.onstop=()=>{
  if(recordingClock){clearInterval(recordingClock);recordingClock=null}
  updateRecordingTimer();recordingStartedAt=0;
  const blob=new Blob(recorded,{type:mime});
  const extension=mime.includes("webm")?"webm":"audio";
  const filename="OneDock-DJ-Mix-"+new Date().toISOString().replace(/[:.]/g,"-")+"."+extension;
  lastRecording=new File([blob],filename,{type:mime});
  $("record-mix").disabled=false;$("record-mix").textContent="● Record mix";$("record-mix").classList.remove("recording");
  $("save-mix-file").disabled=!blob.size||!pulsedeckRecordingEntitled;$("save-mix-drive").disabled=!blob.size||!pulsedeckRecordingEntitled;
  say(blob.size?"Recording ready ("+(blob.size/1048576).toFixed(1)+" MB). Choose Save as file or Save to Drive.":"No audio was captured. Check that the decks are routed through the master mixer.");
 };
 recorder.start(1000);recordingStartedAt=Date.now();updateRecordingTimer();
 recordingClock=setInterval(updateRecordingTimer,250);
 button.textContent="■ Stop recording";button.classList.add("recording");
 say("Recording the master mix. The timer is running.");
});

void checkRecordingEntitlement();
window.addEventListener("storage",event=>{if(event.key==="pulsedeck_onedock_token")void checkRecordingEntitlement()});

async function libraryRequest(path){
 const token=localStorage.getItem("pulsedeck_onedock_token");if(!token)throw Error("Connect OneDock to access your music library.");
 const clean=String(path).split("?")[0],query=String(path).includes("?")?String(path).slice(String(path).indexOf("?")+1):"";
 const route=clean==="files"?"files":clean==="flow-uploads"?"flow":clean==="playlists"?"playlists":clean==="playlist"?"playlists":clean;
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);let response;try{response=await fetch("https://onedock.cloud/api/account/pulsedeck/music/"+route+(query?"?"+query:""),{headers:{Accept:"application/json",Authorization:"Bearer "+token},signal:controller.signal,credentials:"omit",cache:"no-store"});}catch(error){if(error.name==="AbortError")throw Error("OneDock Music request timed out. Check the OneDock API and try Refresh.");throw Error("Could not reach OneDock Music API: "+error.message);}finally{clearTimeout(timeout)}
 let data={};try{data=await response.json()}catch{}
 if(response.status===401){location.assign("/account?"+new URLSearchParams({next:"/dj"}));throw Error("Sign in to connect OneDock Music.")}
 if(!response.ok)throw Error(data.error||"Could not load your OneDock library.");
 return data;
}
let libraryTracks=[],flowTracks=[],librarySource="music",driveLoadTarget=null,crateFilter="all";
const selectedTracks=new Set();
function normaliseLibraryTrack(file){
 const id=String(file?.id||file?.file_id||"").trim(),name=String(file?.name||file?.filename||"").trim();
 if(!id||!name)return null;
 return{id,name,url:"https://onedock.cloud/api/account/pulsedeck/music/stream?"+new URLSearchParams({id}),source:"drive",sourceLabel:"OneDock Music · Drive",file:null};
}
function normaliseFlowTrack(row){
 const version=String(row?.id||"").trim(),name=String(row?.name||"").trim(),artist=String(row?.artist||"").trim();
 if(!version||!name)return null;
 return{id:"flow:"+version,name,artist,source:"flow",url:"https://onedock.cloud/api/account/pulsedeck/music/stream?"+new URLSearchParams({id:version,source:"flow"}),sourceLabel:(artist?artist+" · ":"")+"Flow Music",file:null};
}
const sourceTracks=()=>librarySource==="flow"?flowTracks:[...crate.map(item=>item.track),...libraryTracks].filter((track,index,all)=>all.findIndex(other=>other.id===track.id)===index);
function matchingTracks(){
 const term=$("library-search").value.trim().toLowerCase();
 return sourceTracks().filter(track=>(track.name+" "+(track.artist||"")).toLowerCase().includes(term));
}
function updateSelection(){
 const matches=matchingTracks(),picked=matches.filter(track=>selectedTracks.has(track.id)).length;
 const all=$("select-all-tracks");all.checked=matches.length>0&&picked===matches.length;all.indeterminate=picked>0&&picked<matches.length;all.disabled=!matches.length;
 const add=$("add-selected-tracks");add.disabled=!selectedTracks.size;add.textContent=selectedTracks.size?"＋ Add "+selectedTracks.size+" selected to Up Next":"Add selected to Up Next";
}
function renderLibraryTracks(){
 const target=$("onedock-tracks"),matches=matchingTracks(),flow=librarySource==="flow";target.replaceChildren();
 if(!matches.length){const empty=document.createElement("p");empty.className="dj-library-empty";empty.textContent=sourceTracks().length?"No tracks match your search.":flow?"No Flow Music tracks are available yet.":"No tracks in My Music yet. Use “Add folder to My Music”.";target.append(empty);updateSelection();return;}
 for(const track of matches.slice(0,250)){
  const row=document.createElement("div");row.className="onedock-track-row";
  const tick=document.createElement("input");tick.type="checkbox";tick.checked=selectedTracks.has(track.id);tick.setAttribute("aria-label","Select "+track.name);
  tick.addEventListener("change",()=>{if(tick.checked)selectedTracks.add(track.id);else selectedTracks.delete(track.id);updateSelection()});
  const name=document.createElement("strong");name.textContent=track.name;name.title=track.name;
  const source=document.createElement("span");source.textContent=flow?(track.artist||"Flow Music"):(track.file?"Computer import":"My Music");
  const energy=document.createElement("label");energy.className="pd-energy-rating";energy.title="Set track energy from 1 to 10";
  const energyTitle=document.createElement("span");energyTitle.textContent="ENERGY";
  const energyValue=document.createElement("output");energyValue.textContent=Number(energyRatings[track.id])||"—";
  const energyInput=document.createElement("input");energyInput.type="range";energyInput.min="1";energyInput.max="10";energyInput.step="1";energyInput.value=String(Number(energyRatings[track.id])||5);energyInput.disabled=!pulsedeckRecordingEntitled;energyInput.setAttribute("data-pd-premium-pad","");energyInput.setAttribute("aria-label","Energy rating for "+track.name);
  energyInput.addEventListener("input",()=>{energyValue.textContent=energyInput.value;saveEnergyRating(track,Number(energyInput.value))});
  energy.append(energyTitle,energyInput,energyValue);
  const add=document.createElement("button");add.type="button";add.textContent=upNext.some(item=>item.id===track.id)?"✓ Queued":"＋ Add to Up Next";add.disabled=upNext.some(item=>item.id===track.id)||playedTrackIds.has(track.id);add.addEventListener("click",()=>addToUpNext(track));
  const a=document.createElement("button");a.type="button";a.textContent="Deck A";a.addEventListener("click",()=>load("a",track));
  const b=document.createElement("button");b.type="button";b.textContent="Deck B";b.addEventListener("click",()=>load("b",track));
  row.append(tick,name,source,energy,add,a,b);row.addEventListener("click",event=>{if(event.target.closest("button,input")||!driveLoadTarget)return;load(driveLoadTarget,track);driveLoadTarget=null;const hint=$("drive-load-hint");if(hint)hint.hidden=true;});target.append(row);
 }
 updateSelection();
}
async function loadMyMusic(){
 const found=[];let page=1,more=true;
 while(more&&page<=50){
  const data=await libraryRequest("files?"+new URLSearchParams({view:"music",page:String(page)}));
  const rows=Array.isArray(data.files)?data.files:Array.isArray(data.items)?data.items:Array.isArray(data.tracks)?data.tracks:[];
  found.push(...rows.map(normaliseLibraryTrack).filter(Boolean));more=data.hasMore===true;page++;
 }
 return[...new Map(found.map(track=>[track.id,track])).values()];
}
async function refreshOneDockLibrary(){
 const status=$("library-status"),refresh=$("refresh-library");refresh.disabled=true;status.textContent="Connecting to OneDock Music…";
 const notes=[];let playlistCount=0;
 status.textContent="Loading My Music…";
 try{libraryTracks=await loadMyMusic()}catch(error){libraryTracks=[];notes.push("My Music failed: "+error.message)}
 status.textContent="Loading Flow Music…";
 try{const data=await libraryRequest("flow-uploads");flowTracks=(Array.isArray(data.tracks)?data.tracks:[]).map(normaliseFlowTrack).filter(Boolean)}
 catch(error){flowTracks=[];notes.push("Flow Music failed: "+error.message)}
 status.textContent="Loading playlists…";
 try{
  const data=await libraryRequest("playlists?"+new URLSearchParams({kind:"audio"}));
  const playlists=Array.isArray(data.playlists)?data.playlists:Array.isArray(data.items)?data.items:[];
  playlistCount=playlists.length;const select=$("onedock-playlist"),previous=select.value;select.replaceChildren(new Option("Choose a playlist",""));
  for(const playlist of playlists){const id=String(playlist.id||"").trim(),name=String(playlist.name||"").trim();if(id&&name)select.add(new Option(name+" · "+Number(playlist.track_count||playlist.trackCount||0)+" tracks",id));}
  if([...select.options].some(option=>option.value===previous))select.value=previous;
 }catch(error){notes.push("Playlist loading failed: "+error.message)}
 const known=new Set([...libraryTracks,...flowTracks].map(track=>track.id));
 for(const id of selectedTracks)if(!known.has(id))selectedTracks.delete(id);
 renderLibraryTracks();
 status.textContent=libraryTracks.length+" tracks in My Music · "+flowTracks.length+" in Flow Music · "+playlistCount+" playlists."+(notes.length?" "+notes.join(" · "):"");
 refresh.disabled=false;
}

// Upload a folder from this computer into My Music, keeping its folder structure.
const musicFile=/\.(mp3|wav|m4a|aac|ogg|oga|opus|flac)$/i;
async function findOrCreateFolder(name,parentId){
 const response=await fetch("/api/account/drive/create",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(parentId?{name,parentId}:{name})});
 const data=await response.json().catch(()=>({}));
 if(response.ok)return data.folder.id;
 if(response.status!==409)throw Error(data.error||"Could not create the folder "+name+".");
 for(let page=1,more=true;more;page++){
  const query=new URLSearchParams({page:String(page)});if(parentId)query.set("folder",parentId);
  const listing=await libraryRequest("folders?"+query);
  const match=listing.folders.find(folder=>folder.name.toLowerCase()===name.toLowerCase());
  if(match)return match.id;
  more=listing.hasMore===true;
 }
 throw Error(data.error||"Could not open the folder "+name+".");
}
let folderUploading=false;
window.addEventListener("beforeunload",event=>{if(folderUploading)event.preventDefault()});
async function addFolderToMyMusic(files){
 const status=$("library-status"),button=$("add-music-folder");
 const tracks=files.filter(file=>musicFile.test(file.name)&&!file.name.startsWith("._"));
 if(!tracks.length){status.textContent="That folder has no MP3, WAV, M4A, AAC, OGG, FLAC or OPUS files.";say(status.textContent);return;}
 button.disabled=true;folderUploading=true;
 const folders=new Map(),failed=[];let added=0,skipped=0;
 try{
  for(const [index,file] of tracks.entries()){
   const label="Adding "+(index+1)+" of "+tracks.length+": "+file.name;status.textContent=label;say(label);
   try{
    let parentId=null,path="";
    for(const part of (file.webkitRelativePath||"").split("/").slice(0,-1)){
     path+="/"+part.toLowerCase();
     if(!folders.has(path))folders.set(path,await findOrCreateFolder(part,parentId));
     parentId=folders.get(path);
    }
    const result=await uploadResumable(file,crypto.randomUUID(),parentId,(loaded,total)=>{status.textContent=label+" ("+Math.floor(loaded/Math.max(1,total)*100)+"%)"});
    if(result?.skipped)skipped++;else added++;
   }catch(error){failed.push(file.name+": "+error.message)}
  }
  await refreshOneDockLibrary();
  const summary=added+" added to My Music"+(skipped?" · "+skipped+" already there":"")+(failed.length?" · "+failed.length+" failed ("+failed[0]+")":"")+".";
  status.textContent=summary;say(summary);
 }finally{button.disabled=false;folderUploading=false;}
}
async function connectMidi(){ensureAudio();void audioContext.resume();const status=$("midi-status"),button=$("midi-connect");if(!navigator.requestMIDIAccess){status.textContent="MIDI is not supported by this browser. Try a current desktop Chrome or Edge.";return}button.disabled=true;status.textContent="Requesting MIDI access…";try{midiAccess=await navigator.requestMIDIAccess();for(const input of midiAccess.inputs.values())input.onmidimessage=handleMidiMessage;midiAccess.onstatechange=()=>{for(const input of midiAccess.inputs.values())input.onmidimessage=handleMidiMessage;status.textContent=[...midiAccess.inputs.values()].length+" MIDI input(s) connected."};status.textContent=[...midiAccess.inputs.values()].length+" MIDI input(s) connected. Notes 36–41 control sampler, decks and hot cues; CC 16–18 control mixer.";button.textContent="MIDI connected";}catch(error){status.textContent="MIDI access failed: "+error.message;button.disabled=false;}}
function handleMidiMessage(event){const [status,data1,data2]=event.data,kind=status&0xf0;if(kind===0x90&&data2>0){const note=data1;if(note===36)sample("kick");else if(note===37)sample("clap");else if(note===38)play("a");else if(note===39)play("b");else if(note===40){const b=$("hotcue-a-1");b.click()}else if(note===41){const b=$("hotcue-b-1");b.click()}}else if(kind===0xb0){const value=data2/127;if(data1===16){$("crossfader").value=value;updateCross()}else if(data1===17){$("channel-a").value=value;ensureAudio();decks.a.channel.gain.value=value}else if(data1===18){$("channel-b").value=value;ensureAudio();decks.b.channel.gain.value=value}}}
async function refreshHeadphoneOutputs(){const select=$("headphone-output");if(!navigator.mediaDevices?.enumerateDevices){$("headphone-status").textContent="Audio output selection is not available in this browser.";return}try{const devices=(await navigator.mediaDevices.enumerateDevices()).filter(device=>device.kind==="audiooutput");select.replaceChildren(new Option("Default audio output","default"));for(const device of devices)select.add(new Option(device.label||"Audio output "+(select.length),device.deviceId));$("headphone-status").textContent="Choose a separate headphone output where your browser supports it.";}catch(error){$("headphone-status").textContent="Could not list audio outputs: "+error.message}}
$("headphone-output")?.addEventListener("change",async event=>{headphoneSinkId=event.target.value;ensureAudio();if(!cueAudio?.setSinkId){$("headphone-status").textContent="This browser does not support choosing a separate headphone output.";return}try{await cueAudio.setSinkId(headphoneSinkId);$("headphone-status").textContent="Headphone preview routed to selected output.";}catch(error){$("headphone-status").textContent="Could not select that output: "+error.message}});
$("headphone-refresh")?.addEventListener("click",refreshHeadphoneOutputs);$("midi-connect")?.addEventListener("click",connectMidi);void refreshHeadphoneOutputs();

$("refresh-library").addEventListener("click",refreshOneDockLibrary);
$("library-search").addEventListener("input",renderLibraryTracks);
$("import-music-trigger").addEventListener("click",()=>$("library-files").click());
$("import-folder-trigger").addEventListener("click",()=>$("library-folder").click());
$("clear-queue").addEventListener("click",()=>{
 upNext.splice(0,upNext.length);renderUpNext();refreshNextPreview();say("Up Next queue cleared. Your imported tracks and loaded decks are unchanged.");
});
$("clear-session")?.addEventListener("click",()=>{
 const active=["a","b"].filter(id=>{const audio=$("audio-"+id);return audio&&!audio.paused});
 if(active.length){say("Stop playback on both decks before clearing the session.");return}
 if($("record-mix")?.classList.contains("recording")){say("Stop recording before clearing the session.");return}
 if(!window.confirm("Clear both stopped decks? Your music library and Up Next queue will be kept."))return;
 stopAutoMixTimers();autoMixContinuous=false;
 const revoke=new Set();
 for(const id of ["a","b"]){
  const d=decks[id],audio=$("audio-"+id);
  if(audio){audio.pause();audio.removeAttribute("src");audio.load();audio.currentTime=0}
  if(d?.url?.startsWith("blob:")&&!crate.some(item=>item.track.url===d.url))revoke.add(d.url);
  if(d){d.track=null;d.file=null;d.url=null;d.bpm=null;d.key=null;d.analysis=null;d.beatOffset=0;d.cue=0;d.loop=false;d.hotCues=[null,null,null,null]}
  $("title-"+id).textContent="No track loaded";$("detail-"+id).textContent="Load a track to begin";$("status-"+id).textContent="EMPTY";$("status-"+id).classList.remove("loaded");
  $("origin-"+id)?.setAttribute("hidden","");
  ["play","cue","loop","sync","detect"].forEach(key=>{const control=$(key+"-"+id);if(control)control.disabled=true});
  $("play-"+id).textContent="▶ Play";$("disc-"+id).classList.remove("playing");$("bpm-info-"+id).textContent="Load a track to analyse";
  for(let n=1;n<=4;n++){const cue=$("hotcue-"+id+"-"+n);if(cue){cue.textContent="HOT "+n;cue.classList.remove("active")}}
  const canvas=$("wave-"+id);if(canvas){const ctx=canvas.getContext("2d");ctx.clearRect(0,0,canvas.width,canvas.height)}
 }
 revoke.forEach(url=>URL.revokeObjectURL(url));
 playedTrackIds.clear();
 renderLibraryTracks();renderUpNext();updateAutoMixMatch();
 $("automix").disabled=false;$("automix").textContent="▶ Start AutoMix";$("mix-in-now").disabled=true;hideAutoMixProgress();
 say("Both decks cleared. Your imported tracks and Up Next queue are preserved.");
});
 document.querySelectorAll("[data-library]").forEach(button=>button.addEventListener("click",()=>{
  librarySource=button.dataset.library;
 document.querySelectorAll("[data-library]").forEach(item=>item.setAttribute("aria-pressed",String(item===button)));
 $("library-search-label").textContent=librarySource==="flow"?"Search Flow Music":"Search My Music";
 $("my-music-tools").hidden=librarySource==="flow";
 renderLibraryTracks();
}));
$("select-all-tracks").addEventListener("change",event=>{for(const track of matchingTracks()){if(event.target.checked)selectedTracks.add(track.id);else selectedTracks.delete(track.id)}renderLibraryTracks()});
$("add-selected-tracks").addEventListener("click",()=>{
 const picked=sourceTracks().filter(track=>selectedTracks.has(track.id));let added=0;
 picked.forEach(track=>{const before=upNext.length;addToUpNext(track);if(upNext.length>before)added++});
 selectedTracks.clear();renderLibraryTracks();
 const summary=added+" track(s) added to Up Next."; $("library-status").textContent=summary;say(summary);
});
$("add-all-library-tracks").addEventListener("click",()=>{
 const tracks=sourceTracks();let added=0;
 tracks.forEach(track=>{const before=upNext.length;addToUpNext(track);if(upNext.length>before)added++});
 renderLibraryTracks();renderUpNext();
 const summary=added+" track(s) added to Up Next."; $("library-status").textContent=summary;say(summary);
});
$("add-music-folder").addEventListener("click",()=>$("music-folder").click());
$("music-folder").addEventListener("change",event=>{const files=[...event.target.files];event.target.value="";void addFolderToMyMusic(files)});
$("library-folder").addEventListener("change",event=>{
 const files=[...event.target.files].filter(file=>musicFile.test(file.name)&&!file.name.startsWith("._"));event.target.value="";
 if(!files.length){say("That folder has no supported audio files.");return}
 const before=crate.length;files.forEach(addCrate);const added=crate.length-before;renderCrate();
 say(added+" file(s) imported to My Music. Add them to Up Next when ready.");
});
$("load-playlist").addEventListener("click",async()=>{
 const id=$("onedock-playlist").value;if(!id){$("library-status").textContent="Choose a playlist first.";return;}
 const button=$("load-playlist");button.disabled=true;const status=$("library-status");
 try{
  const playlist=await libraryRequest("playlist?"+new URLSearchParams({id}));
  const items=Array.isArray(playlist.items)?playlist.items:Array.isArray(playlist.tracks)?playlist.tracks:[];
  const tracks=items.filter(item=>item.available!==false).map(normaliseLibraryTrack).filter(Boolean);
  if(!tracks.length){status.textContent="This playlist has no available Drive audio tracks to load.";say(status.textContent);return;}
  const before=crate.length;tracks.forEach(addCrateTrack);const added=crate.length-before;renderCrate();
  status.textContent=added+" playlist tracks added to Up Next.";
  say("Added playlist "+(playlist.name||"")+" to Up Next. "+added+" new tracks queued.");
 }catch(error){status.textContent="Could not load playlist: "+error.message;say(status.textContent);}
 finally{button.disabled=false;}
});
void refreshOneDockLibrary();

setInterval(()=>{if(!audioContext)return;const playing=Object.values(decks).some(d=>d.audio&&!d.audio.paused);$("master-level").style.width=playing?"62%":"0%"},250);


{
  const button=document.getElementById("dj-fullscreen");
  const shell=document.getElementById("dj-main");
  if(button&&shell){
    const label=()=>{
      const on=document.fullscreenElement===shell;
       document.body.classList.toggle("pd-fullscreen-active",on);
      button.setAttribute("aria-pressed",String(on));
      button.textContent=on?"Exit full screen":"Full screen";
    };
    button.addEventListener("click",async()=>{
      try{
        if(document.fullscreenElement)await document.exitFullscreen();
        else await shell.requestFullscreen();
      }catch{
        button.textContent="Full screen unavailable";
        return;
      }
      label();
    });
    document.addEventListener("fullscreenchange",label);
  }
}

const audioAccept=file=>file&&(file.type.startsWith("audio/")||/\.(mp3|wav|m4a|aac|ogg|oga|flac|opus|aiff|aif)$/i.test(file.name));
const computerDrop=$("dj-computer-drop");
if(computerDrop){
 computerDrop.addEventListener("dragover",event=>{event.preventDefault();computerDrop.classList.add("is-over")});
 computerDrop.addEventListener("dragleave",()=>computerDrop.classList.remove("is-over"));
 computerDrop.addEventListener("drop",event=>{
  event.preventDefault();computerDrop.classList.remove("is-over");
  const files=[...event.dataTransfer.files].filter(audioAccept);
  if(!files.length){say("Drop MP3, WAV, M4A, AAC, OGG, FLAC or OPUS files.");return}
  const tracks=files.map(addCrate);
  if(tracks[0]&&!decks.a?.track)load("a",tracks[0],false);
  if(tracks[1]&&!decks.b?.track)load("b",tracks[1],false);
  say(files.length+" file(s) added from this computer.");
 });
}
for(const id of ["a","b","c","d"]){
 const deck=document.querySelector('.dj-deck[data-deck="'+id+'"]');
 if(!deck)continue;
 deck.addEventListener("dragover",event=>{if([...event.dataTransfer.types].includes("Files")){event.preventDefault();deck.classList.add("is-over")}});
 deck.addEventListener("dragleave",()=>deck.classList.remove("is-over"));
 deck.addEventListener("drop",event=>{
  event.preventDefault();deck.classList.remove("is-over");
  const file=[...event.dataTransfer.files].find(audioAccept);
  if(!file){say("Drop an audio file onto the deck.");return}
  load(id,file);
 });
}
document.querySelectorAll("[data-drive-deck]").forEach(button=>button.addEventListener("click",()=>{
 driveLoadTarget=button.dataset.driveDeck;
 const hint=$("drive-load-hint");
 if(hint){hint.hidden=false;hint.textContent="Choose a library track for Deck "+driveLoadTarget.toUpperCase()+".";}
 document.querySelector(".dj-source-drive")?.scrollIntoView({behavior:"smooth",block:"nearest"});
 $("library-search").focus();
 say("Search My Music or Flow Music, then click a track to load Deck "+driveLoadTarget.toUpperCase()+".");
}));
document.querySelectorAll("[data-crate-filter]").forEach(button=>button.addEventListener("click",()=>{
 crateFilter=button.dataset.crateFilter;
 document.querySelectorAll("[data-crate-filter]").forEach(item=>item.classList.toggle("on",item===button));
 renderCrate();
}));


// Persist imported computer tracks and deck state locally across browser restarts.
const DJ_MIX_STORAGE_KEY="onedock-dj-current-mix-v1";
const DJ_MIX_DB_NAME="onedock-dj-workspace";
const DJ_MIX_DB_STORE="local-audio";
let djSaveTimer=null,djRestoreComplete=false,djSaveBusy=false;
function openDjMixDb(){
 return new Promise((resolve,reject)=>{
  if(!window.indexedDB){reject(Error("IndexedDB is unavailable"));return}
  const request=indexedDB.open(DJ_MIX_DB_NAME,1);
  request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains(DJ_MIX_DB_STORE))db.createObjectStore(DJ_MIX_DB_STORE)};
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||Error("Could not open DJ storage"));
 });
}
async function storeDjLocalAudio(track){
 if(!track?.file||!track.id)return;
 const db=await openDjMixDb();
 try{await new Promise((resolve,reject)=>{const tx=db.transaction(DJ_MIX_DB_STORE,"readwrite");tx.objectStore(DJ_MIX_DB_STORE).put(track.file,track.id);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error("Audio save cancelled"))})}finally{db.close()}
}
async function readDjLocalAudio(id){
 const db=await openDjMixDb();
 try{return await new Promise((resolve,reject)=>{const tx=db.transaction(DJ_MIX_DB_STORE,"readonly"),request=tx.objectStore(DJ_MIX_DB_STORE).get(id);request.onsuccess=()=>resolve(request.result||null);request.onerror=()=>reject(request.error)})}finally{db.close()}
}
function serialiseDjTrack(track){
 if(!track?.id||!track?.name)return null;
 return{id:track.id,name:track.name,artist:track.artist||"",source:track.source||"drive",sourceLabel:track.sourceLabel||"",isLocal:!!track.file,fileType:track.file?.type||"",fileName:track.file?.name||track.name};
}
function djMixSnapshot(){
 const deckState={};
 for(const id of ["a","b","c","d"]){
  const d=decks[id],audio=d?.audio;
  deckState[id]={
   track:serialiseDjTrack(d?.track),time:Number(audio?.currentTime)||0,
   cue:Number(d?.cue)||0,loop:!!d?.loop,loopStart:Number(d?.loopStart)||0,loopEnd:Number(d?.loopEnd)||0,
   hotCues:Array.isArray(d?.hotCues)?d.hotCues.map(value=>value===null?null:Number(value)||0):[null,null,null,null],
   bpm:Number(d?.bpm)||null,beatOffset:Number(d?.beatOffset)||0,keylock:d?.keylock!==false,
   gain:$("gain-"+id)?.value,low:$("low-"+id)?.value,mid:$("mid-"+id)?.value,high:$("high-"+id)?.value,
   pitch:$("pitch-"+id)?.value,stemOn:{...(d?.stemOn||{})}
  };
 }
 return{version:1,savedAt:Date.now(),crate:crate.map(item=>serialiseDjTrack(item.track)).filter(Boolean),decks:deckState,
  crossfader:$("crossfader")?.value,channelA:$("channel-a")?.value,channelB:$("channel-b")?.value,channelC:$("channel-c")?.value,channelD:$("channel-d")?.value,
  automixDuration:$("automix-duration")?.value,automixMode:$("automix-mode")?.value,automixEnergy:$("automix-energy")?.value,automixStyle:$("automix-style")?.value};
}
function scheduleDjMixSave(){
 if(!djRestoreComplete)return;
 clearTimeout(djSaveTimer);
 djSaveTimer=setTimeout(()=>void saveDjMix(),350);
}
async function saveDjMix(){
 if(!djRestoreComplete||djSaveBusy)return;
 djSaveBusy=true;
 try{
  const snapshot=djMixSnapshot();
  localStorage.setItem(DJ_MIX_STORAGE_KEY,JSON.stringify(snapshot));
  const localTracks=snapshot.crate.filter(track=>track.isLocal);
  for(const track of localTracks){const live=crate.find(item=>item.track.id===track.id)?.track;if(live?.file)await storeDjLocalAudio(live)}
 }catch(error){console.warn("OneDock DJ workspace could not be saved:",error)}
 finally{djSaveBusy=false}
}
function findRestoredTrack(saved){
 if(!saved?.id)return null;
 return [...libraryTracks,...flowTracks].find(track=>track.id===saved.id)||null;
}
async function restoreDjMix(){
 let saved;
 try{saved=JSON.parse(localStorage.getItem(DJ_MIX_STORAGE_KEY)||"null")}catch{return}
 if(!saved||saved.version!==1)return;
 const restored=new Map();
 for(const item of Array.isArray(saved.crate)?saved.crate:[]){
  let track=findRestoredTrack(item);
  if(!track&&item.isLocal){
   try{const file=await readDjLocalAudio(item.id);if(file){const restoredFile=new File([file],item.fileName||item.name,{type:item.fileType||file.type||"audio/mpeg"});track={id:item.id,name:item.name,file:restoredFile,url:URL.createObjectURL(restoredFile),sourceLabel:"Saved on this device"}}}catch(error){console.warn("Could not restore local DJ audio",item.name,error)}
  }
  if(track){restored.set(item.id,track);if(!crate.some(entry=>entry.track.id===track.id))crate.push({track})}
 }
 renderCrate();
 for(const id of ["a","b","c","d"]){
  const state=saved.decks?.[id];if(!state?.track)continue;
  let track=restored.get(state.track.id)||findRestoredTrack(state.track);
  if(!track&&state.track.isLocal){
   try{const file=await readDjLocalAudio(state.track.id);if(file){const restoredFile=new File([file],state.track.fileName||state.track.name,{type:state.track.fileType||file.type||"audio/mpeg"});track={id:state.track.id,name:state.track.name,file:restoredFile,url:URL.createObjectURL(restoredFile),sourceLabel:"Saved on this device"};if(!crate.some(entry=>entry.track.id===track.id))crate.push({track})}}catch(error){console.warn("Could not restore local deck audio",error)}
  }
  if(!track){$("detail-"+id).textContent="Previously loaded track is no longer available in your OneDock library.";continue}
  const loaded=await load(id,track,false);
  if(!loaded)continue;
  const d=decks[id];
  for(const key of ["gain","low","mid","high","pitch"]){const control=$(key+"-"+id);if(state[key]!==undefined&&control)control.value=state[key]}
  d.gain.gain.value=Number(state.gain??1);d.low.gain.value=Number(state.low??0);d.mid.gain.value=Number(state.mid??0);d.high.gain.value=Number(state.high??0);
  d.keylock=state.keylock!==false;d.audio.preservesPitch=d.keylock;
  $("keylock-"+id).classList.toggle("active",d.keylock);$("keylock-"+id).textContent=d.keylock?"KEYLOCK ON":"KEYLOCK OFF";$("keylock-"+id).setAttribute("aria-pressed",String(d.keylock));
  if(state.pitch!==undefined)setPitch(id);
  d.cue=Number(state.cue)||0;d.loop=!!state.loop;d.loopStart=Number(state.loopStart)||0;d.loopEnd=Number(state.loopEnd)||0;
  $("loop-"+id).classList.toggle("active",d.loop);$("loop-"+id).textContent=d.loop?"↻ Loop ON":"↻ Loop 4";
  d.hotCues=Array.isArray(state.hotCues)?state.hotCues.slice(0,4):[null,null,null,null];
  while(d.hotCues.length<4)d.hotCues.push(null);
  d.hotCues.forEach((point,index)=>{const button=$("hotcue-"+id+"-"+(index+1));button.textContent=point===null?"HOT "+(index+1):"H"+(index+1)+" "+fmt(point);button.classList.toggle("active",point!==null)});
  d.bpm=Number(state.bpm)||null;d.beatOffset=Number(state.beatOffset)||0;
  if(d.bpm){$("bpm-"+id).value=d.bpm;$("bpm-info-"+id).textContent="Restored "+d.bpm.toFixed(1)+" BPM"}
  if(state.stemOn){d.stemOn={...d.stemOn,...state.stemOn};for(const name of stemNames){const button=$("stem-"+id+"-"+name);button.classList.toggle("is-on",!!d.stemOn[name]);button.setAttribute("aria-pressed",String(!!d.stemOn[name]))}applyStems(id)}
  const position=Math.max(0,Number(state.time)||0);
  const restorePosition=()=>{if(Number.isFinite(d.audio.duration))d.audio.currentTime=Math.min(position,Math.max(0,d.audio.duration-.05));d.audio.removeEventListener("loadedmetadata",restorePosition)};
  if(d.audio.readyState>=1)restorePosition();else d.audio.addEventListener("loadedmetadata",restorePosition);
 }
 for(const [control,value] of [["crossfader",saved.crossfader],["channel-a",saved.channelA],["channel-b",saved.channelB],["channel-c",saved.channelC],["channel-d",saved.channelD],["automix-duration",saved.automixDuration],["automix-mode",saved.automixMode],["automix-energy",saved.automixEnergy],["automix-style",saved.automixStyle]])if(value!==undefined&&$(control))$(control).value=value;
 ensureAudio();updateCross();for(const id of ["a","b","c","d"])decks[id].channel.gain.value=Number(saved["channel"+id.toUpperCase()]??1);
 renderCrate();
 say("Your previous session has been restored. Imported tracks and decks are ready; playback remains paused.");
}
async function initDjWorkspacePersistence(){
 applyDeckMode();
 try{await refreshOneDockLibrary();await restoreDjMix()}catch(error){console.warn("DJ workspace restore was skipped:",error);$("library-status").textContent="Music library could not load: "+(error?.message||"Unknown error")+". Use Refresh to try again.";}
 djRestoreComplete=true;
 // Persist ongoing crate/deck/control changes without waiting for the browser to close.
 document.addEventListener("input",event=>{if(event.target.closest(".dj-shell"))scheduleDjMixSave()});
 document.addEventListener("change",event=>{if(event.target.closest(".dj-shell"))scheduleDjMixSave()});
 document.addEventListener("click",event=>{if(event.target.closest(".dj-shell button"))scheduleDjMixSave()});
 for(const id of ["a","b","c","d"]){
  decks[id].audio.addEventListener("timeupdate",scheduleDjMixSave);
  decks[id].audio.addEventListener("pause",scheduleDjMixSave);
 }
 window.addEventListener("pagehide",()=>{clearTimeout(djSaveTimer);void saveDjMix()});
 window.addEventListener("beforeunload",()=>{clearTimeout(djSaveTimer);void saveDjMix()});
 setInterval(()=>void saveDjMix(),5000);
 scheduleDjMixSave();
}
void initDjWorkspacePersistence();

// Publish a lightweight cross-tab snapshot for the transparent streaming browser source.
const PD_STREAM_STATE_KEY="pulsedeck_stream_overlay_state_v1";
function publishStreamingOverlayState(){
 try{
  const snapshot={updatedAt:Date.now(),decks:{}};
  for(const id of ["a","b"]){const deck=decks[id],audio=deck?.audio,track=deck?.track;snapshot.decks[id]={name:track?.name||"",artist:track?.artist||"",playing:!!audio&&!audio.paused&&!!track,time:Number(audio?.currentTime)||0,duration:Number(audio?.duration)||0,bpm:Number(deck?.bpm)||0};}
  localStorage.setItem(PD_STREAM_STATE_KEY,JSON.stringify(snapshot));
 }catch(error){console.debug("Streaming overlay state unavailable",error)}
}
setInterval(publishStreamingOverlayState,500);
document.addEventListener("play",publishStreamingOverlayState,true);
document.addEventListener("pause",publishStreamingOverlayState,true);
