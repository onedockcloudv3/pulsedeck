// OneDock DJ local audio analysis. Vocal and section scores are heuristics, not source separation.
export function analyseSections(buffer,bpm,beatOffset=0){
 const sr=buffer.sampleRate,channels=buffer.numberOfChannels,duration=buffer.duration;
 const step=Math.max(1,Math.floor(sr/11025)),samples=Math.floor(buffer.length/step),frames=Math.max(1,Math.floor(duration));
 const data=Array.from({length:channels},(_,c)=>buffer.getChannelData(c));
 const rms=new Float32Array(frames),midRatio=new Float32Array(frames),side=new Float32Array(frames);
 const aLow=Math.exp(-2*Math.PI*180/11025),aHigh=Math.exp(-2*Math.PI*3200/11025);
 let lpLowL=0,lpHighL=0,lpLowR=0,lpHighR=0;
 for(let f=0;f<frames;f++){
  const start=f*11025,end=Math.min(samples,start+11025);let energy=0,midEnergy=0,sideEnergy=0,n=0;
  for(let i=start;i<end;i+=2){
   const index=Math.min(buffer.length-1,i*step),l=data[0]?.[index]||0,r=data[1]?.[index]||l;
   lpLowL=aLow*lpLowL+(1-aLow)*l;lpHighL=aHigh*lpHighL+(1-aHigh)*l;
   lpLowR=aLow*lpLowR+(1-aLow)*r;lpHighR=aHigh*lpHighR+(1-aHigh)*r;
   const v=(l+r)/2,midBand=((lpHighL-lpLowL)+(lpHighR-lpLowR))/2,sideBand=(l-r)/2;
   energy+=v*v;midEnergy+=midBand*midBand;sideEnergy+=sideBand*sideBand;n++;
  }
  rms[f]=Math.sqrt(energy/Math.max(1,n));midRatio[f]=midEnergy/(energy+1e-9);side[f]=sideEnergy/(midEnergy+sideEnergy+1e-9);
 }
 const sorted=[...rms].sort((a,b)=>a-b),median=sorted[Math.floor(sorted.length*.5)]||0,p85=sorted[Math.floor(sorted.length*.85)]||median;
 const threshold=Math.max(.0008,median*.68,p85*.12);
 let introEnd=0;while(introEnd<Math.min(frames*.35,frames)&&rms[introEnd]<threshold)introEnd++;
 let outroStart=frames-1;while(outroStart>frames*.65&&rms[outroStart]<threshold)outroStart--;
 const phraseBoundaries=[],barSeconds=bpm>0?240/bpm:0;
 if(barSeconds)for(const size of [8,16,32])for(let t=Math.max(0,beatOffset);t<duration;t+=barSeconds*size)phraseBoundaries.push({time:t,bars:size});
 const vocalFrames=Array.from(midRatio,(ratio,i)=>ratio>.16&&ratio<.88&&side[i]<.3&&rms[i]>threshold);
 const vocalLikelihood=vocalFrames.filter(Boolean).length/frames,breakdowns=[];
 for(let i=3;i<frames-8;i++){if(rms[i]<median*.72&&rms[i+1]<median*.72&&rms[i+2]<median*.72){let peak=0;for(let j=i+3;j<Math.min(frames,i+16);j++)peak=Math.max(peak,rms[j]);if(peak>Math.max(median*1.4,.004))breakdowns.push({start:i,drop:i+3,confidence:Math.min(1,peak/(median*2+1e-6))});}}
 return {duration,medianRms:median,introEnd,outroStart,vocalLikelihood,vocalFrames,breakdowns:breakdowns.slice(0,10),phraseBoundaries,frameRms:Array.from(rms),confidence:{sections:Math.min(1,frames/90),vocal:Math.min(.7,.25+Math.abs(vocalLikelihood-.5)),phrases:barSeconds?0.65:0}};
}
export function phraseAlignedStart(analysis,desired){
 const times=(analysis?.phraseBoundaries||[]).map(p=>p.time).filter(t=>t<=analysis.duration-1);
 return times.length?times.reduce((best,t)=>Math.abs(t-desired)<Math.abs(best-desired)?t:best,times[0]):Math.max(0,desired);
}

/* Estimate musical key from chroma energy using Goertzel bins and Krumhansl profiles.
   This is an advisory estimate; noisy, percussive or modal material may be ambiguous. */
export function estimateMusicalKey(buffer){
 const names=["C","C♯","D","D♯","E","F","F♯","G","G♯","A","A♯","B"];
 const major=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
 const minor=[6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
 const sr=buffer.sampleRate,mono=buffer.getChannelData(0),n=mono.length;
 const step=Math.max(1,Math.floor(sr/11025)),rate=sr/step,downsampledLength=Math.floor(n/step),windowLength=Math.floor(rate*8);
 const startPoints=[.12,.38,.64].map(p=>Math.min(Math.max(0,Math.floor((downsampledLength-windowLength)*p)),Math.max(0,downsampledLength-windowLength)));
 const chroma=new Float64Array(12);
 let total=0;
 for(const start of startPoints){
  const count=Math.min(Math.floor(rate*8),Math.floor((n-start)/step));
  if(count<rate*3)continue;
  for(let midi=36;midi<=83;midi++){
   const freq=440*Math.pow(2,(midi-69)/12),omega=2*Math.PI*freq/rate,coeff=2*Math.cos(omega);
   let s1=0,s2=0;
   for(let i=0;i<count;i++){const sample=mono[(start+i)*step]||0;const s=sample+coeff*s1-s2;s2=s1;s1=s;}
   const power=Math.max(0,s1*s1+s2*s2-coeff*s1*s2);
   chroma[midi%12]+=Math.sqrt(power/count);
  }
  total++;
 }
 if(!total)return null;
 const mean=chroma.reduce((x,y)=>x+y,0)/12;
 if(!mean)return null;
 for(let i=0;i<12;i++)chroma[i]/=mean;
 let best=null,second=-Infinity;
 for(let tonic=0;tonic<12;tonic++)for(const [mode,profile] of [["major",major],["minor",minor]]){
  let score=0,pa=0,pb=0;
  for(let i=0;i<12;i++){const x=chroma[(i+tonic)%12],y=profile[i];score+=x*y;pa+=x*x;pb+=y*y}
  score/=Math.sqrt(pa*pb)||1;
  if(!best||score>best.score){second=best?.score??second;best={tonic,mode,score}}
  else if(score>second)second=score;
 }
 return {...best,name:names[best.tonic]+" "+best.mode,confidence:Math.max(0,Math.min(1,(best.score-second)*5))};
}
