'use strict';
const $=id=>document.getElementById(id), V=$('video'), C=$('overlay'), P=$('plot');
const FOUR_NAMES=['패스트볼','커브볼','슬라이더'];
const LEGACY_FOUR=['패스트볼','커브볼','슬라이더','포크볼'];
const NAMES=FOUR_NAMES, PREVIOUS_NAMES=[...NAMES,'체인지업'], OLD_NAMES=[...FOUR_NAMES,'스플리터'], STORE='pitchmotion-v3', OLD_STORE='pitchmotion-v1', STEPS=20;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const uid=()=>globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;
let samples=[],model=null,target=5,storageOK=true,stream=null,rec=null,recChunks=[],recStart=0,recordLimit=null,videoURL=null,clipId=null,clipName='',duration=0,start=null,end=null,points=[],busy=false,stopRequested=false,approved=false,loading=false,savedCurrent=false,seekSerial=0,recLoading=false;
const sampleCanvas=document.createElement('canvas'), sc=sampleCanvas.getContext('2d',{willReadFrequently:true});
function msg(s){$('trackingStatus').textContent=s;}
function askConfirm(text){return new Promise(resolve=>{$('confirmText').textContent=text;$('confirmModal').hidden=false;const done=v=>{$('confirmModal').hidden=true;$('confirmYes').onclick=null;$('confirmNo').onclick=null;resolve(v);};$('confirmYes').onclick=()=>done(true);$('confirmNo').onclick=()=>done(false);});} function saveMsg(s){$('saveStatus').textContent=s;}
function restore(){try{const current=localStorage.getItem(STORE)??localStorage.getItem('pitchmotion-v2'), legacy=current===null?localStorage.getItem(OLD_STORE):null;const v=JSON.parse(current??legacy??'null');if(v){samples=legacy!==null?validateSamples(v.samples,OLD_NAMES.length).filter(s=>s.label<FOUR_NAMES.length):validateSamples(v.samples,PREVIOUS_NAMES.length).filter(s=>s.label<NAMES.length);target=clamp(Number(v.target)||5,2,100);if(v.trained&&canTrain())model=fit(trainingRows());if(legacy!==null)persist();}}catch(e){storageOK=false;}}
function persist(){try{localStorage.setItem(STORE,JSON.stringify({samples,target,trained:!!model}));storageOK=true;}catch(e){storageOK=false;}}
function invalidate(){model=null;persist();clearResult();renderData();}
function isTraining(){return $('mode').value==='train';}
function selectionReady(){
 return $('rearView').checked&&(!isTraining()||$('label').value!=='');
}
function clearResult(){ $('result').textContent=model?'판별 대기 중':'학습 대기 중';$('resultNote').textContent=model?'구종 판별용 영상 모드에서 분석을 시작하세요.':'기본 3종의 학습 데이터를 모으세요.';renderScores(null);$('evaluation').hidden=true;}
const TRACKER_VERSION=5;
const usable=s=>s.tracker===TRACKER_VERSION&&s.f.length===FEATURE_N;const trainingRows=()=>samples.filter(s=>s.split==='train'&&usable(s));function counts(split){return NAMES.map((_,i)=>samples.filter(s=>s.label===i&&s.split===split&&usable(s)).length);}
function canTrain(){return counts('train').slice(0,FOUR_NAMES.length).filter(n=>n>=target).length>=2;}
function controls(){const blocked=busy||loading||recLoading,ready=!!clipId&&duration>0&&!stream&&!blocked;
 $('upload').disabled=blocked||!!rec;$('camera').disabled=blocked||!!stream;$('cameraOff').disabled=!stream||!!rec||blocked;$('record').disabled=!stream||blocked;$('record').textContent=rec?'녹화 종료':'녹화 시작';$('recordBadge').hidden=!rec;
 for(const id of ['play','seek','speed','auto'])$(id).disabled=!ready;$('cancel').disabled=!busy;$('auto').disabled=!ready||!selectionReady()||manualMode;$('auto').textContent=approved?'다시 분석':'분석 시작';$('mode').disabled=blocked||!!rec||!!stream;$('labelWrap').hidden=!isTraining();$('modeNote').textContent=isTraining()?($('label').value===''?'실제 구종을 먼저 선택하세요. 선택 전에는 분석하지 않습니다.':'영상과 구도를 확인한 뒤 분석을 시작하세요.'):(model?'영상과 구도를 확인한 뒤 분석을 시작하세요.':'학습 전에는 궤적 물리 기준(참고용)으로 판별합니다.');
 $('rearView').disabled=blocked||!!rec;$('save').hidden=!isTraining()||!approved||!!trackInfo?.manual||savedCurrent;$('reject').hidden=!ready||!approved||manualMode;$('reject').disabled=blocked;$('manualTools').hidden=!manualMode;$('manualStart').hidden=!ready||manualMode;$('manualStart').disabled=blocked||!$('rearView').checked;$('manualDone').disabled=manualPoints.length<4;C.style.cursor=manualMode?'crosshair':'default';$('save').disabled=blocked||!isTraining()||!approved||!!trackInfo?.manual||savedCurrent||$('label').value==='';if(approved&&!trackInfo?.manual&&!poseFeature(releaseMark))$('save').disabled=true;$('save').textContent=$('split').value==='test'?'궤적 확인 및 시험 데이터 저장':'궤적 확인 및 학습 데이터 저장';$('train').disabled=blocked||!canTrain();$('evaluate').disabled=blocked||!model||!counts('test').some(Boolean);
 for(const id of ['reset','import','target','label','split','scanStart','scanEnd'])$(id).disabled=blocked||!!rec;
}
function clearTrack(all=true){manualMode=false;manualPoints=[];if(all){start=null;end=null;analysisROI={x:0,y:0,w:1,h:1};}trackInfo=null;poseTracks=[];releaseMark=null;points=[];approved=false;savedCurrent=samples.some(s=>s.clipId===clipId&&usable(s));$('review').hidden=true;$('trackProgress').value=0;clearResult();draw();controls();}
function stopCamera(){if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}V.srcObject=null;controls();}
function releaseURL(){if(videoURL){URL.revokeObjectURL(videoURL);videoURL=null;}}
function resetVideo(){for(const id of ["scanStart","scanEnd"])$(id).value="";V.pause();releaseURL();V.removeAttribute('src');V.srcObject=null;V.load();duration=0;clipId=null;clipName='';$('rearView').checked=false;$('placeholder').hidden=false;$('sourceName').textContent='영상 없음';$('clock').textContent='0.000초';$('seek').value=0;clearTrack();}
function eventPromise(el,success,timeout=12000){return new Promise((resolve,reject)=>{let timer;const cleanup=()=>{clearTimeout(timer);el.removeEventListener(success,ok);el.removeEventListener('error',fail);};const ok=()=>{cleanup();resolve();};const fail=()=>{cleanup();reject(new Error('영상을 읽을 수 없거나 시간이 초과되었습니다.'));};el.addEventListener(success,ok,{once:true});el.addEventListener('error',fail,{once:true});timer=setTimeout(fail,timeout);});}
async function seekTo(t){if(!Number.isFinite(t))throw Error('시간 오류');const serial=++seekSerial;t=clamp(t,0,Math.max(0,duration-.001));if(Math.abs(V.currentTime-t)>.0005||V.seeking){const waiting=eventPromise(V,'seeked',8000);V.currentTime=t;await waiting;}if(serial!==seekSerial)return false;if(V.readyState<2)await eventPromise(V,'loadeddata',8000);updateTime();draw();return true;}
async function clipFingerprint(blob){try{if(crypto.subtle&&blob.size<=200*1024*1024){const h=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());return 'sha256-'+Array.from(new Uint8Array(h),x=>x.toString(16).padStart(2,'0')).join('');}}catch(e){}return uid();}
async function loadClip(blob,name,knownDuration=0){if(stream)stopCamera();resetVideo();loading=true;controls();msg('영상을 불러오는 중입니다.');try{videoURL=URL.createObjectURL(blob);const metadata=eventPromise(V,'loadedmetadata');V.src=videoURL;V.load();await metadata;if(!Number.isFinite(V.duration)||V.duration<=0){const p=eventPromise(V,'seeked',9000);V.currentTime=knownDuration>0?knownDuration+10:1e10;try{await p;}catch(e){if(!knownDuration)throw e;}}duration=Number.isFinite(V.duration)&&V.duration>0?V.duration:(knownDuration||V.currentTime);if(!Number.isFinite(duration)||duration<.12)throw Error('영상 길이가 너무 짧거나 확인할 수 없습니다.');clipId=await clipFingerprint(blob);clipName=name;savedCurrent=samples.some(s=>s.clipId===clipId&&usable(s));$('sourceName').textContent=`${name} · ${V.videoWidth}×${V.videoHeight}`;$('seek').max=duration;$('placeholder').hidden=true;V.pause();V.playbackRate=+$('speed').value;await seekTo(0);msg('자동 공 추적을 준비했습니다.');}catch(e){resetVideo();msg('영상 로드 실패: '+e.message+' MP4(H.264) 또는 WebM 파일을 사용해 보세요.');}finally{loading=false;controls();}if(clipId)msg('촬영 구도를 확인한 뒤 분석 시작을 누르세요.');}
$('upload').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(f&&!busy&&!rec)await loadClip(f,f.name);};
$('camera').onclick=async()=>{if(!navigator.mediaDevices?.getUserMedia){msg('카메라는 HTTPS 또는 localhost에서 사용할 수 있습니다.');return;}if(busy||loading)return;loading=true;controls();try{const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:120}},audio:false});resetVideo();stream=s;V.playbackRate=1;V.srcObject=s;await V.play();$('placeholder').hidden=true;const set=s.getVideoTracks()[0].getSettings();$('sourceName').textContent=`카메라 · ${set.width||V.videoWidth}×${set.height||V.videoHeight} · ${set.frameRate?Math.round(set.frameRate)+' FPS':'FPS 미확인'}`;msg('녹화 시작 후 종료하면 영상 분석 모드로 전환됩니다.');}catch(e){stopCamera();resetVideo();msg('카메라 사용 실패: '+e.message);}finally{loading=false;controls();}};
$('cameraOff').onclick=()=>{stopCamera();resetVideo();msg('카메라를 종료했습니다.');};
$('record').onclick=()=>{if(rec){if(rec.state!=='inactive')rec.stop();return;}if(!stream||!window.MediaRecorder){msg('이 브라우저는 카메라 녹화를 지원하지 않습니다.');return;}try{const mime=['video/webm;codecs=vp8','video/webm','video/mp4'].find(m=>MediaRecorder.isTypeSupported(m));rec=new MediaRecorder(stream,mime?{mimeType:mime,videoBitsPerSecond:16000000}:{});recChunks=[];rec.ondataavailable=e=>{if(e.data.size)recChunks.push(e.data);};rec.onerror=e=>{msg('녹화 오류: '+(e.error?.message||'알 수 없는 오류'));};rec.onstop=async()=>{clearTimeout(recordLimit);const dt=(performance.now()-recStart)/1000;const blob=new Blob(recChunks,{type:rec.mimeType||'video/webm'});rec=null;recChunks=[];recLoading=true;stopCamera();recLoading=false;controls();if(blob.size)await loadClip(blob,'카메라 녹화 '+new Date().toLocaleTimeString('ko-KR'),dt);else{resetVideo();msg('녹화 데이터가 없습니다. 다시 시도하세요.');}};rec.start(250);recStart=performance.now();recordLimit=setTimeout(()=>{if(rec?.state==='recording')rec.stop();},11000);msg('녹화 중 · 최대 11초 · 종료 후 촬영 구도를 확인하세요.');controls();}catch(e){rec=null;msg('녹화 시작 실패: '+e.message);controls();}};
function updateTime(){if(stream){if(rec)$('clock').textContent=((performance.now()-recStart)/1000).toFixed(1)+'초';return;}if(clipId){$('clock').textContent=`${V.currentTime.toFixed(3)} / ${duration.toFixed(3)}초`;$('seek').value=clamp(V.currentTime,0,duration);}}
V.ontimeupdate=()=>{updateTime();draw();};V.onplay=()=>{$('play').textContent='Ⅱ 일시정지';const tick=()=>{if(V.paused||V.ended||stream)return;draw();requestAnimationFrame(tick);};requestAnimationFrame(tick);};V.onpause=()=>{$('play').textContent='▶ 재생';};V.onended=()=>{$('play').textContent='▶ 재생';};V.onloadeddata=draw;window.addEventListener('resize',draw);
$('play').onclick=async()=>{controls();if(V.paused){if(V.ended)await seekTo(0);V.play().catch(e=>msg(e.message));}else V.pause();};
let sliderPending=0;$('seek').oninput=()=>{V.pause();clearTimeout(sliderPending);sliderPending=setTimeout(()=>seekTo(+$('seek').value).catch(e=>msg(e.message)),35);};
$('speed').onchange=()=>{V.playbackRate=+$('speed').value;};
function viewRect(){const r=C.getBoundingClientRect(), vw=V.videoWidth||1,vh=V.videoHeight||1,s=Math.min(r.width/vw,r.height/vh);return {r,x:(r.width-vw*s)/2,y:(r.height-vh*s)/2,w:vw*s,h:vh*s};}
function observedPoints(ps){return ps.filter(p=>p.valid&&!p.estimated&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.t)).sort((a,b)=>a.t-b.t);}
function lineSegments(ps,t){
 const observations=observedPoints(ps);
 const intervals=observations.slice(1).map((p,i)=>p.t-observations[i].t).sort((a,b)=>a-b);
 const cadence=intervals[Math.floor(intervals.length/2)]||1/30;
 const segments=[];
 for(let i=1;i<observations.length;i++){
  const a=observations[i-1],next=observations[i],dt=next.t-a.t;
  if(t<=a.t)break;
  if(dt<=0||dt>(a.manual ? .125 : .10))continue;
  const gap=(Number.isInteger(a.frame)&&Number.isInteger(next.frame)&&next.frame-a.frame>1)||
   dt>cadence*1.65;
  const u=clamp((t-a.t)/dt,0,1);
  const b=u===1?next:{x:a.x+(next.x-a.x)*u,y:a.y+(next.y-a.y)*u,t,estimated:true};
  segments.push({a,b,gap});
  if(u<1)break;
 }
 return segments;
}
function paintLine(ctx,ps,t,xx,yy){const segs=lineSegments(ps,t);ctx.save();ctx.lineJoin='round';ctx.lineCap='round';for(const s of segs){ctx.setLineDash(s.gap?[5,5]:[]);ctx.strokeStyle='rgba(20,10,10,.62)';ctx.lineWidth=6;ctx.beginPath();ctx.moveTo(xx(s.a),yy(s.a));ctx.lineTo(xx(s.b),yy(s.b));ctx.stroke();ctx.strokeStyle='#ff4238';ctx.lineWidth=3.5;ctx.beginPath();ctx.moveTo(xx(s.a),yy(s.a));ctx.lineTo(xx(s.b),yy(s.b));ctx.stroke();}ctx.restore();}
const POSE_EDGES=[[11,12],[11,23],[12,24],[23,24],[11,13],[13,15],[12,14],[14,16],[23,25],[25,27],[24,26],[26,28],[27,31],[28,32]];
const POSE_JOINTS=[0,11,12,13,14,15,16,23,24,25,26,27,28];
function trackForegroundScore(tr){
 if(!tr?.frames?.length)return {y:0,scale:0,score:0};
 const ys=tr.frames.map(f=>f.body.center.y).sort((a,b)=>a-b);
 const ss=tr.frames.map(f=>f.body.scale).sort((a,b)=>a-b);
 const y=ys[ys.length>>1],scale=ss[ss.length>>1];
 return {y,scale,score:y+scale*3.0};
}
function pitcherOnlyTracks(tracks){
 const roi=analysisROI;
 const valid=tracks.filter(tr=>tr.frames.length>=3).map(tr=>({tr,...trackForegroundScore(tr)}));
 if(!valid.length)return tracks;
 const mound=valid.filter(v=>(v.y-roi.y)/roi.h>.50);
 const pool=mound.length?mound:valid;
 const maxScale=Math.max(...pool.map(v=>v.scale));
 const maxY=Math.max(...pool.map(v=>v.y));
 const filtered=pool.filter(v=>v.scale>=maxScale*.72&&v.y>=maxY-.14);
 if(filtered.length)return filtered.sort((a,b)=>b.score-a.score).map(v=>v.tr);
 return [pool.sort((a,b)=>b.score-a.score)[0].tr];
}
function activePoseAt(t){
 if(!poseTracks.length)return null;
 const roi=analysisROI;
 if(releaseMark?.track){
  const pf=nearestPose(releaseMark.track,t,.14);
  if(pf&&(pf.body.center.y-roi.y)/roi.h>.48)return {frame:pf,side:releaseMark.side};
 }
 const candidates=pitcherOnlyTracks(poseTracks);
 let best=null,bestScore=-Infinity;
 for(const tr of candidates){
  const pf=nearestPose(tr,t,.14);
  if(!pf||(pf.body.center.y-roi.y)/roi.h<=.48)continue;
  const sc=pf.body.center.y+pf.body.scale*3.0;
  if(sc>bestScore){bestScore=sc;best={frame:pf,side:null};}
 }
 return best;
}
function drawPose(ctx,poseInfo,xx,yy){
 if(!poseInfo?.frame?.lm)return;
 const lm=poseInfo.frame.lm, throwIds=poseInfo.side===0?[11,13,15]:poseInfo.side===1?[12,14,16]:[];
 ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
 for(const [a,b] of POSE_EDGES){
  if(!visible(lm[a],.28)||!visible(lm[b],.28))continue;
  const isThrow=throwIds.includes(a)&&throwIds.includes(b);
  ctx.strokeStyle=isThrow?'rgba(216,242,123,.95)':'rgba(66,220,165,.78)';
  ctx.lineWidth=isThrow?3.5:2.2;
  ctx.beginPath();ctx.moveTo(xx(lm[a]),yy(lm[a]));ctx.lineTo(xx(lm[b]),yy(lm[b]));ctx.stroke();
 }
 for(const i of POSE_JOINTS){
  if(!visible(lm[i],.28))continue;
  const isThrow=throwIds.includes(i), isWrist=isThrow&&(i===15||i===16);
  ctx.fillStyle=isWrist?'#ffb84d':isThrow?'#d8f27b':'#42dca5';
  ctx.strokeStyle='rgba(10,28,22,.9)';
  ctx.lineWidth=1.8;
  ctx.beginPath();ctx.arc(xx(lm[i]),yy(lm[i]),isWrist?5.5:isThrow?4.5:3.5,0,Math.PI*2);ctx.fill();ctx.stroke();
 }
 ctx.restore();
}
function draw(){const {r,x,y,w,h}=viewRect();if(!r.width||!r.height)return;const d=Math.min(devicePixelRatio||1,2);if(C.width!==Math.round(r.width*d)||C.height!==Math.round(r.height*d)){C.width=Math.round(r.width*d);C.height=Math.round(r.height*d);}const ctx=C.getContext('2d');ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,r.width,r.height);if(!clipId||stream)return;const xx=p=>x+p.x*w,yy=p=>y+p.y*h;if($('showPose')?.checked)drawPose(ctx,activePoseAt(V.currentTime),xx,yy);if(manualMode){for(const p of manualPoints){ctx.fillStyle='#fff';ctx.strokeStyle='#e13c32';ctx.lineWidth=2;ctx.beginPath();ctx.arc(xx(p),yy(p),4,0,Math.PI*2);ctx.fill();ctx.stroke();}return;}if(!approved||!start||!end||V.currentTime<start.t||V.currentTime>end.t+.65)return;paintLine(ctx,points,V.currentTime,xx,yy);}

// Screen recordings: detect a stable centered content strip without stretching the image.
let analysisROI={x:0,y:0,w:1,h:1};
const roiCanvas=document.createElement('canvas'),rc=roiCanvas.getContext('2d',{willReadFrequently:true});
function edgeROI(images,w,h){
 const full={x:0,y:0,w:1,h:1};if(w/h<1.2||images.length<2)return full;
 const edge=Array(w-1).fill(0);for(const a of images)for(let y=0;y<h;y++)for(let x=0;x<w-1;x++){const i=(y*w+x)*4;edge[x]+=(Math.abs(a[i+4]-a[i])+Math.abs(a[i+5]-a[i+1])+Math.abs(a[i+6]-a[i+2]))/(3*h*images.length);}
 let l=Math.floor(w*.12),r=Math.floor(w*.60);for(let x=l;x<w*.40;x++)if(edge[x]>edge[l])l=x;for(let x=r;x<w*.88;x++)if(edge[x]>edge[r])r=x;
 const width=r-l;if(edge[l]<30||edge[r]<30||width<w*.20||width>w*.72||Math.abs(l+r-w)>w*.08)return full;
 for(const a of images){for(const x of [l,r]){let e=0;for(let y=0;y<h;y++){const i=(y*w+x)*4;e+=(Math.abs(a[i+4]-a[i])+Math.abs(a[i+5]-a[i+1])+Math.abs(a[i+6]-a[i+2]))/(3*h);}if(e<22)return full;}}
 l+=1;r+=1;let top=0,bottom=h;const rowWhite=y=>{let n=0,m=0;for(const a of images)for(let x=l+2;x<r-2;x++){const i=(y*w+x)*4,mn=Math.min(a[i],a[i+1],a[i+2]),mx=Math.max(a[i],a[i+1],a[i+2]);n+=mn>205&&mx-mn<25?1:0;m++;}return n/Math.max(1,m);};
 for(let y=2;y<h*.35;y++)if(rowWhite(y)>.64&&rowWhite(y+1)<.15&&rowWhite(y+2)<.15)top=y+1;
 for(let y=Math.floor(h*.62);y<h-3;y++)if(rowWhite(y)<.30&&rowWhite(y+1)>.50&&rowWhite(y+2)>.50){bottom=y+1;break;}
 if(bottom-top<h*.40){top=0;bottom=h;}return {x:l/w,y:top/h,w:(r-l)/w,h:(bottom-top)/h};
}
function inferROI(images,w,h){
 const edge=edgeROI(images,w,h);if(edge.w<.99||w/h<1.2)return edge;
 // Screen-recorded vertical video can have black sidebars and unrelated white UI text.
 // Use persistent colour content, not the brightest edge, to find the central video.
 const col=Array(w).fill(0);for(const img of images)for(let y=Math.floor(h*.12);y<h*.88;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,lo=Math.min(img[i],img[i+1],img[i+2]),hi=Math.max(img[i],img[i+1],img[i+2]);if(hi-lo>22&&hi>40)col[x]++;}
 const n=images.length*h*.76, sm=col.map((v,i)=>{let sum=0,k=0;for(let j=Math.max(0,i-2);j<=Math.min(w-1,i+2);j++){sum+=col[j];k++;}return sum/(k*n);});
 let l=Math.floor(w/2),r=l;while(l>0&&sm[l]>.07)l--;while(r<w-1&&sm[r]>.07)r++;const width=r-l;
 if(width<w*.22||width>w*.75||Math.abs(l+r-w)>w*.13)return edge;
 const outside=[...sm.slice(0,Math.max(0,l-4)),...sm.slice(Math.min(w,r+4))];if(mean(outside)>.035||mean(sm.slice(l,r))<.17)return edge;
 l=Math.max(0,l-2);r=Math.min(w,r+2);
 // Trim bottom toolbar only when persistent colour content stops; never crop the pitching area using text alone.
 const row=Array(h).fill(0);for(const img of images)for(let y=0;y<h;y++)for(let x=l+4;x<r-4;x++){const i=(y*w+x)*4,lo=Math.min(img[i],img[i+1],img[i+2]),hi=Math.max(img[i],img[i+1],img[i+2]);if(hi-lo>22&&hi>40)row[y]++;}
 let bottom=h;for(let y=Math.floor(h*.77);y<h-6;y++){if(row.slice(y,y+6).every(v=>v/(images.length*Math.max(1,r-l-8))<.025)&&row.slice(y-6,y).some(v=>v/(images.length*Math.max(1,r-l-8))>.12)){bottom=y;break;}}
 return {x:l/w,y:0,w:(r-l)/w,h:bottom/h};}
async function detectVideoROI(from,to){const w=240,h=Math.max(80,Math.round(240*V.videoHeight/V.videoWidth));roiCanvas.width=w;roiCanvas.height=h;const images=[];for(const t of [.20,.52,.80]){if(stopRequested)throw Error('분석을 중단했습니다.');await seekTo(from+(to-from)*t);rc.drawImage(V,0,0,w,h);images.push(rc.getImageData(0,0,w,h).data);}return inferROI(images,w,h);}
function drawRegion(ctx,w,h){const r=analysisROI;ctx.drawImage(V,r.x*V.videoWidth,r.y*V.videoHeight,r.w*V.videoWidth,r.h*V.videoHeight,0,0,w,h);}
function fullPoint(p){return {...p,x:analysisROI.x+p.x*analysisROI.w,y:analysisROI.y+p.y*analysisROI.h};}
const cutCanvas=document.createElement('canvas'),cc=cutCanvas.getContext('2d',{willReadFrequently:true});cutCanvas.width=96;cutCanvas.height=96;
function sceneSignature(){drawRegion(cc,96,96);const a=cc.getImageData(0,0,96,28).data;return Uint8Array.from({length:a.length/4},(_,i)=>Math.round(.299*a[i*4]+.587*a[i*4+1]+.114*a[i*4+2]));}
function sceneCut(a,b){if(!a||!b)return false;let sum=0,n=0;for(let i=0;i<a.length;i++){const d=Math.abs(a[i]-b[i]);sum+=d;n+=d>25;}return sum/a.length>25&&n/a.length>.45;}

// Frame extraction uses the decoded video image.
function frame(){const rw=V.videoWidth*analysisROI.w,rh=V.videoHeight*analysisROI.h,s=Math.min(1,1920/rw,1440/rh);const w=Math.max(1,Math.round(rw*s)),h=Math.max(1,Math.round(rh*s));if(sampleCanvas.width!==w||sampleCanvas.height!==h){sampleCanvas.width=w;sampleCanvas.height=h;}drawRegion(sc,w,h);const rgba=sc.getImageData(0,0,w,h).data,gray=new Uint8Array(w*h);for(let i=0,j=0;i<rgba.length;i+=4,j++)gray[j]=(rgba[i]*.299+rgba[i+1]*.587+rgba[i+2]*.114)|0;return {gray,rgba,w,h};}
function identical(a,b){if(!a||a.w!==b.w||a.h!==b.h)return false;let sum=0,big=0,n=0;for(let i=0;i<a.gray.length;i+=19){const d=Math.abs(a.gray[i]-b.gray[i]);sum+=d;if(d>=10)big++;n++;}return sum/n<.82&&big/n<.009;}
function patch(f,x,y,r){const {gray,w,h}=f;let core=0,ring=0,n=0,m=0;for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){const xx=clamp(Math.round(x+i*r*.7),0,w-1),yy=clamp(Math.round(y+j*r*.7),0,h-1),v=gray[yy*w+xx];if(Math.abs(i)<=1&&Math.abs(j)<=1){core+=v;n++;}else{ring+=v;m++;}}return [core/n,core/n-ring/m];}
let currentScene=0;let manualMode=false,manualPoints=[];
let trackInfo=null,poseTracks=[],releaseMark=null,poseModel=null;
const MP='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32';
const POSE_ASSET='https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const poseCanvas=document.createElement('canvas'), pc=poseCanvas.getContext('2d');
$('cancel').onclick=()=>{stopRequested=true;msg('중단 요청됨…');};
// Automatic, fixed-camera motion/appearance tracker. No manually selected endpoints.
function autoCandidates(f,prev,next){
 const {gray,w,h}=f,N=w*h,mask=new Uint8Array(N),queue=new Int32Array(N),out=[];
 const maxDim=Math.max(12,Math.round(Math.min(w,h)*.038)),maxArea=Math.max(24,Math.round(w*h*.00055));
 for(let y=2;y<h-2;y++){for(let x=2,i=y*w+2;x<w-2;x++,i++){const g=gray[i],a=g-prev.gray[i],b=g-next.gray[i];if(a>0&&b>0&&Math.min(a,b)>=3&&a+b>=11)mask[i]=1;}}
 for(let i=2*w+2;i<N-2*w-2;i++){const polarity=mask[i];if(!polarity)continue;let head=0,tail=1;queue[0]=i;mask[i]=0;let sx=0,sy=0,sw=0,minX=w,maxX=0,minY=h,maxY=0,motion=0;while(head<tail){const j=queue[head++],x=j%w,y=(j/w)|0,g=gray[j],m=Math.min(Math.abs(g-prev.gray[j]),Math.abs(g-next.gray[j])),wt=Math.max(1,m);sx+=x*wt;sy+=y*wt;sw+=wt;motion+=m;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);for(const k of [j-1,j+1,j-w,j+w,j-w-1,j-w+1,j+w-1,j+w+1])if(mask[k]===polarity){mask[k]=0;queue[tail++]=k;}}
 const bw=maxX-minX+1,bh=maxY-minY+1,short=Math.min(bw,bh),long=Math.max(bw,bh);
 // A motion-blurred ball can be a narrow, elongated component. Admit it as
 // a search proposal only when the streak has strong two-sided temporal contrast.
 if(tail>maxArea||long>maxDim*1.8)continue;
 const compact=long<=maxDim&&long/short<=12&&tail/(bw*bh)>=.15;
 if(!compact){
  if(tail<4||motion/tail<18)continue;
  // Test thickness perpendicular to the major axis, including diagonal blur.
  const cx=sx/sw,cy=sy/sw;
  let xx=0,xy=0,yy=0;
  for(let k=0;k<tail;k++){
   const dx=queue[k]%w-cx,dy=Math.floor(queue[k]/w)-cy;
   xx+=dx*dx;xy+=dx*dy;yy+=dy*dy;
  }
  const spread=Math.hypot(xx-yy,2*xy);
  const major=Math.sqrt((xx+yy+spread)/(2*tail));
  const minor=Math.sqrt(Math.max(0,(xx+yy-spread)/(2*tail)));
  if(major<2||minor>1.5||major<4*minor||tail<.65*long)continue;
 }
 const x=sx/sw,y=sy/sw,r=Math.max(1,Math.sqrt(tail/Math.PI)),contrast=Math.abs(patch(f,x,y,r)[1]),conf=clamp(.22+.36*clamp(motion/tail/48,0,1)+.30*clamp(contrast/48,0,1)+.08*clamp(tail/4,0,1),0,1);
 const k=(Math.round(y)*w+Math.round(x))*4, rgb=f.rgba, bright=gray[Math.round(y)*w+Math.round(x)], chroma=rgb?Math.max(rgb[k],rgb[k+1],rgb[k+2])-Math.min(rgb[k],rgb[k+1],rgb[k+2]):0;
 if(tail<=3&&brightFragment(f,x,y,bright))continue;const shape=Math.min(bw,bh)/Math.max(bw,bh), ballness=clamp(.48*clamp((bright-65)/145,0,1)+.28*(1-clamp(chroma/80,0,1))+.24*shape,0,1);
 if(conf>=(tail===1?.27:.24)&&bright>=48&&chroma<90&&ballness>.28)out.push({x:x/w,y:y/h,conf:conf*.7+ballness*.3,ballness,valid:true,manual:false,area:tail,motion:true});}
 // Retain spatially diverse candidates, including tiny distant balls rather than only large high-contrast objects.
 const cells=new Map();for(const p of out.sort((a,b)=>b.conf-a.conf)){const k=Math.floor(p.x*12)+12*Math.floor(p.y*12);if(!cells.has(k))cells.set(k,[]);const a=cells.get(k);if(a.length<5)a.push(p);}
 return [...cells.values()].flat().sort((a,b)=>b.conf-a.conf).slice(0,360);
}
function brightFragment(f,x,y,bright){if(bright<125)return false;const {w,h,gray}=f;let n=0,total=0;for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){const xx=Math.round(x)+dx,yy=Math.round(y)+dy;if(xx<0||yy<0||xx>=w||yy>=h)continue;total++;if(gray[yy*w+xx]>=bright-22)n++;}return n/Math.max(1,total)>.68;}
// Pose is an independent, pretrained model. It detects people, not baseballs.
async function getPoseModel(){
 if(poseModel)return poseModel;
 try{
  const lib=await import(`${MP}/vision_bundle.mjs`), files=await lib.FilesetResolver.forVisionTasks(`${MP}/wasm`);
  const opts={baseOptions:{modelAssetPath:POSE_ASSET,delegate:'CPU'},runningMode:'IMAGE',numPoses:3,minPoseDetectionConfidence:.30,minPosePresenceConfidence:.30};
  poseModel=await lib.PoseLandmarker.createFromOptions(files,opts);return poseModel;
 }catch(e){throw Error('관절 인식 모델을 불러오지 못했습니다. 인터넷 연결 및 브라우저의 WebAssembly 지원을 확인하세요.');}
}
// General sports-ball detector, used with pose and actual motion evidence.
let ballModel=null,ballLoad=null;
const BALL_INPUT_SIZE=320;
const ballCanvas=document.createElement('canvas'),bc=ballCanvas.getContext('2d');
function loadScript(url){return new Promise((resolve,reject)=>{const el=document.createElement('script');let timer=setTimeout(()=>{el.remove();reject(Error('모델 라이브러리 다운로드 시간 초과'));},25000);el.src=url;el.onload=()=>{clearTimeout(timer);resolve();};el.onerror=()=>{clearTimeout(timer);el.remove();reject(Error('모델 라이브러리 로드 실패'));};document.head.append(el);});}
const TF_WASM='https://cdn.jsdelivr.net/npm/@tensorflow/tfjs-backend-wasm@4.22.0/dist/';
async function getBallModel(){
 if(ballModel)return ballModel;
 if(ballLoad)return ballLoad;
 ballLoad=(async()=>{
  try{
   if(!globalThis.tf)await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js');
   if(!globalThis.cocoSsd)await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js');
   await tf.ready();
   const originalBackend=tf.getBackend();
   try{
    if(!tf.wasm)await loadScript(TF_WASM+'tf-backend-wasm.min.js');
    tf.wasm.setWasmPaths(TF_WASM);
    if(await tf.setBackend('wasm')){
     ballModel=await cocoSsd.load({base:'mobilenet_v2'});
     return ballModel;
    }
   }catch(error){
    // Keep the browser's original backend available if WASM is unavailable.
   }
   if(originalBackend)await tf.setBackend(originalBackend);
   await tf.ready();
   ballModel=await cocoSsd.load({base:'mobilenet_v2'});
   return ballModel;
  }catch(error){
   throw Error('공 검출 AI를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 분석하세요.');
  }finally{ballLoad=null;}
 })();
 return ballLoad;
}
function detectionsToPoints(dets,region,w,h){return dets.filter(d=>d.class==='sports ball'&&d.score>=.14).flatMap(d=>{const [x,y,bw,bh]=d.bbox.map(v=>v/BALL_INPUT_SIZE);const px=region.x+(x+bw/2)*region.w,py=region.y+(y+bh/2)*region.h,aw=bw*region.w,ah=bh*region.h;if(px<0||px>1||py<0||py>1||aw<=0||ah<=0||aw>.065||ah>.065)return [];return [{x:px,y:py,area:Math.max(1,aw*w*ah*h*.65),conf:clamp(.45+d.score*.5,0,1),ai:true,aiScore:d.score,valid:true,manual:false}];});}
function localBallMotion(f,prev,next,p){const x=Math.round(p.x*f.w),y=Math.round(p.y*f.h),r=clamp(Math.round(Math.sqrt(p.area)*.55),1,6);let hit=0,n=0;for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){const xx=x+i,yy=y+j;if(xx<1||yy<1||xx>=f.w-1||yy>=f.h-1)continue;const k=yy*f.w+xx,g=f.gray[k];n++;const d1=g-prev.gray[k],d2=g-next.gray[k];if((Math.min(d1,d2)>=3&&d1+d2>=11)||(p.aiScore>=.24&&Math.min(Math.abs(d1),Math.abs(d2))>=4&&Math.abs(d1)+Math.abs(d2)>=14))hit++;}return hit>=Math.max(1,Math.ceil(n*.10));}
function mergeCandidates(motion,ai,w,h,f,prev,next){const out=motion.map(p=>({...p}));for(const p of ai){let best=null,bd=Infinity;for(const q of out){const d=Math.hypot((p.x-q.x)*w,(p.y-q.y)*h);if(d<bd){bd=d;best=q;}}const gate=clamp(Math.sqrt(p.area)*.55,2,7);if(best&&bd<=gate){if(!best.ai||p.aiScore>best.aiScore){
 best.x=p.x;best.y=p.y;best.aiScore=p.aiScore;
 }best.ai=true;best.conf=Math.max(best.conf,p.conf);}else if(p.aiScore>=.22&&f&&localBallMotion(f,prev,next,p)){out.push({...p,motion:true});}}return out.sort((a,b)=>(b.conf+(b.ai?.28:0))-(a.conf+(a.ai?.28:0))).slice(0,360);}
function candidateRegions(motion,w,h){
 // Probe native-resolution motion neighborhoods. Prioritize compact airborne blobs.
 const size=Math.min(192,w,h);
 const regions=[];
 const prioritized=motion.slice().sort((a,b)=>((b.area<=55?1:0)+(b.y<=.68?.5:0)+b.conf)-((a.area<=55?1:0)+(a.y<=.68?.5:0)+a.conf));
 for(const point of prioritized){
  const region={
   x:clamp(point.x*w-size/2,0,w-size)/w,
   y:clamp(point.y*h-size/2,0,h-size)/h,
   w:size/w,h:size/h
  };
  if(regions.some(r=>Math.abs(r.x-region.x)*w<size*.42&&Math.abs(r.y-region.y)*h<size*.42))continue;
  regions.push(region);
  if(regions.length===10)break;
 }
 return regions;
}
async function ballCandidates(detector, motion, f, before, after, history=[],t=0) {
 const {w,h}=f,regions=candidateRegions(motion,w,h);
 const last=history.at(-1),prev=history.at(-2);
 if(last&&t>last.t&&t-last.t<=.10){
  const dt=t-last.t;
  const ratio=prev&&last.t>prev.t?Math.min(2,dt/(last.t-prev.t)):0;
  let x=last.x+ratio*(last.x-(prev?.x??last.x));
  let y=last.y+ratio*(last.y-(prev?.y??last.y));
  const radius=clamp(Math.sqrt(last.area)*1.5+dt*100,5,16);
  const near=motion.map(p=>({p,d:Math.hypot((p.x-x)*w,(p.y-y)*h)}))
   .filter(q=>q.d<=radius).sort((a,b)=>a.d-b.d)[0];
  if(near){x=near.p.x;y=near.p.y;}
  // Preserve context for blurred balls and also magnify small, sharp ones.
  const zoom=clamp(Math.sqrt(last.area)*12+dt*240,72,176);
  for(const width of [clamp(zoom*3,224,320),zoom]){
   const size=Math.min(w,h,width);
   regions.unshift({x:clamp(x*w-size/2,0,w-size)/w,y:clamp(y*h-size/2,0,h-size)/h,w:size/w,h:size/h});
  }
 }
 const out=[];
 ballCanvas.width=ballCanvas.height=BALL_INPUT_SIZE;
 // The look-ahead frame has already been decoded, so use the buffered
 // observation itself for inference.
 detectorFrame.width=w;detectorFrame.height=h;
 detectorContext.putImageData(new ImageData(f.rgba,w,h),0,0);
 for(const region of regions){
  if(stopRequested)throw Error('분석을 중단했습니다.');
  bc.drawImage(detectorFrame,region.x*w,region.y*h,region.w*w,region.h*h,0,0,BALL_INPUT_SIZE,BALL_INPUT_SIZE);
  const detected=await detector.detect(ballCanvas,12,.14);
  for(const p of detectionsToPoints(detected,region,w,h)){
   if(localBallMotion(f,before,after,p))out.push(p);
  }
 }
 return out;
}
const detectorFrame=document.createElement('canvas');
const detectorContext=detectorFrame.getContext('2d');
function visible(p,min=.45){return p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&(p.visibility??1)>=min&&(p.presence??1)>=min&&p.x>=-.05&&p.x<=1.05&&p.y>=-.05&&p.y<=1.05;}
function metricDist(w,h){const d=Math.hypot(w,h);return (a,b)=>Math.hypot((a.x-b.x)*w/d,(a.y-b.y)*h/d);}
function mid(a,b){return{x:(a.x+b.x)/2,y:(a.y+b.y)/2};}
function torso(lm,dist){const sh=[lm[11],lm[12]].filter(p=>visible(p)),hip=[lm[23],lm[24]].filter(p=>visible(p));if(!sh.length||!hip.length)return null;const s=sh.length===2?mid(...sh):sh[0],h=hip.length===2?mid(...hip):hip[0],scale=Math.max(dist(s,h),sh.length===2?dist(...sh)*.9:0,.012);return{center:mid(s,h),scale};}
const pitcherCanvas=document.createElement('canvas');
const pitcherContext=pitcherCanvas.getContext('2d');

function refineForegroundPose(model,landmarks,previous,t,dist,w,h){
 // A wide broadcast shot can yield only the batter and catcher in the
 // full-frame pass. Re-detect people in the lower field before locking on.
 const roi=analysisROI;
 const onMound=body=>body&&(body.center.y-roi.y)/roi.h>.50;
 if(!onMound(previous?.body)&&!landmarks.some(lm=>onMound(torso(lm,dist)))){
  const height=h*roi.h*.58,width=Math.min(w*roi.w,height*1.35);
  const left=clamp((roi.x+roi.w*.5)*w-width/2,roi.x*w,(roi.x+roi.w)*w-width),top=(roi.y+roi.h*.40)*h;
  pitcherCanvas.width=448;pitcherCanvas.height=Math.max(192,Math.round(448*height/width));
  pitcherContext.drawImage(V,left,top,width,height,0,0,pitcherCanvas.width,pitcherCanvas.height);
  const local=(model.detect(pitcherCanvas).landmarks||[])
   .map(lm=>lm.map(p=>({...p,x:(left+p.x*width)/w,y:(top+p.y*height)/h})))
   .filter(lm=>onMound(torso(lm,dist)));
  if(local.length){landmarks=[...landmarks,...local];previous=null;}
 }
 const bodies=landmarks.map(lm=>torso(lm,dist));
 const reacquire=!onMound(previous?.body)&&bodies.some(onMound);
 const recent=!reacquire&&previous&&t-previous.t<=.20?previous.body:null;
 const ordered=bodies.map((body,index)=>({body,index})).filter(p=>p.body);
 // A rear-view pitch puts the pitcher closer to the camera than the plate.
 // Prefer a recent match so a crouching pitcher is not replaced by a batter.
 const match=recent&&ordered.filter(p=>dist(p.body.center,recent.center)<recent.scale*1.25)
  .sort((a,b)=>dist(a.body.center,recent.center)-dist(b.body.center,recent.center))[0];
 const foreground=match||(!recent&&ordered.sort((a,b)=>b.body.center.y-a.body.center.y)[0]);
 const anchor=foreground?.body||recent;
 if(!anchor)return {landmarks,previous:null};

 const size=Math.min(w,h,Math.max(192,anchor.scale*Math.hypot(w,h)*4.6));
 const left=clamp(anchor.center.x*w-size/2,0,w-size);
 const top=clamp(anchor.center.y*h-size*.56,0,h-size);
 pitcherCanvas.width=pitcherCanvas.height=Math.min(448,Math.ceil(size));
 pitcherContext.drawImage(V,left,top,size,size,0,0,pitcherCanvas.width,pitcherCanvas.height);
 const focused=(model.detect(pitcherCanvas).landmarks||[])
  .map(lm=>lm.map(p=>({...p,x:(left+p.x*size)/w,y:(top+p.y*size)/h})))
  .map(lm=>({lm,body:torso(lm,dist)}))
  .filter(p=>p.body&&dist(p.body.center,anchor.center)<anchor.scale*1.25)
  .sort((a,b)=>dist(a.body.center,anchor.center)-dist(b.body.center,anchor.center))[0];

 if(!focused)return {landmarks,previous:foreground?{t,body:foreground.body}:previous};
 const result=landmarks.slice();
 if(foreground)result[foreground.index]=focused.lm;
 else result.push(focused.lm);
 return {landmarks:result,previous:{t,body:focused.body}};
}

function attachPoses(tracks,landmarks,t,dist){
 const incoming=landmarks.map(lm=>({lm,body:torso(lm,dist)})).filter(p=>p.body);const pairs=[];
 for(let i=0;i<tracks.length;i++){const last=tracks[i].frames.at(-1);if(t-last.t>.24||tracks[i].scene!==currentScene)continue;for(let j=0;j<incoming.length;j++){const q=incoming[j].body,d=dist(last.body.center,q.center);if(d<Math.max(.035,last.body.scale*.9)&&Math.abs(Math.log(q.scale/last.body.scale))<.8)pairs.push({i,j,cost:d/last.body.scale+Math.abs(Math.log(q.scale/last.body.scale))*.2});}}
 pairs.sort((a,b)=>a.cost-b.cost);const usedT=new Set(),usedI=new Set();for(const p of pairs){if(usedT.has(p.i)||usedI.has(p.j))continue;tracks[p.i].frames.push({...incoming[p.j],t});usedT.add(p.i);usedI.add(p.j);}
 incoming.forEach((p,j)=>{if(!usedI.has(j))tracks.push({id:tracks.length,scene:currentScene,frames:[{...p,t}]});});
}
function nearestPose(track,t,maxGap=.09){if(!track?.frames.length)return null;const a=track.frames;let lo=0,hi=a.length-1;while(lo<hi){const m=(lo+hi)>>1;if(a[m].t<t)lo=m+1;else hi=m;}const p=lo>0&&Math.abs(a[lo-1].t-t)<Math.abs(a[lo].t-t)?a[lo-1]:a[lo];return Math.abs(p.t-t)<=maxGap?p:null;}
function arm(f,side){if(!f)return null;const ids=side===0?[11,13,15]:[12,14,16],a=ids.map(i=>f.lm[i]);if(a.every(p=>visible(p,.28)))return {s:a[0],e:a[1],w:a[2]};if(visible(a[0],.28)&&visible(a[2],.28))return {s:a[0],e:mid(a[0],a[2]),w:a[2]};return null;}
function priorArm(track,index,side){
 const t=track.frames[index].t;
 for(let i=index-1;i>=0;i--){
  const frame=track.frames[i],gap=t-frame.t;
  if(gap>.18)break;
  if(gap<.025)continue;
  const joints=arm(frame,side);
  if(joints)return {frame,joints};
 }
 return null;
}
function releaseHypotheses(tracks,dist,from=0,to=duration){
 const all=[];
 for(const track of pitcherOnlyTracks(tracks)){
  if(track.frames.length<6)continue;
  for(let index=0;index<track.frames.length;index++){
   const f=track.frames[index];
   for(let side=0;side<2;side++){
    const a=arm(f,side),before=priorArm(track,index,side);
    if(!a||!before)continue;
    const b=before.joints,scale=f.body.scale,dt=f.t-before.frame.t;
    const wristDelta={x:(a.w.x-a.s.x)-(b.w.x-b.s.x),y:(a.w.y-a.s.y)-(b.w.y-b.s.y)};
    const elbowDelta={x:(a.e.x-a.s.x)-(b.e.x-b.s.x),y:(a.e.y-a.s.y)-(b.e.y-b.s.y)};
    const origin={x:0,y:0};
    const speed=dist(origin,wristDelta)/dt/scale;
    const elbowSpeed=dist(origin,elbowDelta)/dt/scale;
    const extension=dist(a.s,a.w)/Math.max(.001,dist(a.s,a.e)+dist(a.e,a.w));
    if(speed<.75||extension<.25||dist(a.s,a.w)<scale*.18)continue;
    all.push({track,side,t:f.t,wrist:a.w,scale,
     velocity:{x:wristDelta.x/dt,y:wristDelta.y/dt},
     score:Math.min(12,speed)*(.60+.40*extension)+Math.min(6,elbowSpeed)*.20});
   }
  }
 }
 all.sort((a,b)=>b.score-a.score);
 const chosen=[];
 // Keep releases from throughout a clip. Otherwise a few high-scoring
 // arm movements during setup can exhaust the entire search budget.
 const bins=new Map();
 for(const p of all){
  const bucket=p.track.scene+':'+Math.floor((p.t-from)/Math.max(.4,(to-from)/16));
  const group=bins.get(bucket)||[];
  if(group.some(q=>q.track===p.track&&q.side===p.side&&Math.abs(q.t-p.t)<.075))continue;
  group.push(p);bins.set(bucket,group);
 }
 const groups=[...bins.values()];
 for(let rank=0;rank<3;rank++){
  for(const group of groups)if(group[rank])chosen.push(group[rank]);
 }
 for(const p of all){
  if(chosen.some(q=>q.track===p.track&&q.side===p.side&&Math.abs(q.t-p.t)<.075))continue;
  chosen.push(p);
  if(chosen.length>=Math.max(24,Math.ceil((to-from)*3)))break;
 }
 if(!chosen.length){
  for(const track of pitcherOnlyTracks(tracks)){
   for(const f of track.frames){
    for(let side=0;side<2;side++){
     const a=arm(f,side);if(!a)continue;
     chosen.push({track,side,t:f.t,wrist:a.w,scale:f.body.scale,velocity:{x:0,y:0},score:1});
     if(chosen.length>=12)return chosen;
    }
   }
  }
 }
 return chosen;
}
// Body exclusion in aspect-correct image coordinates. A ball must leave the throwing hand.
function segmentDistance(p,a,b,sx,sy){const ax=a.x*sx,ay=a.y*sy,bx=b.x*sx,by=b.y*sy,px=p.x*sx,py=p.y*sy;const dx=bx-ax,dy=by-ay,u=clamp(((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy||1),0,1);return Math.hypot(px-ax-u*dx,py-ay-u*dy);}
function bodyOverlap(p,f,sx,sy){if(!f)return false;const lm=f.lm,scale=f.body.scale;
 const edges=[[11,12,.22],[11,23,.23],[12,24,.23],[23,24,.23],[11,24,.28],[12,23,.28],[11,13,.12],[13,15,.095],[12,14,.12],[14,16,.095],[23,25,.14],[25,27,.12],[24,26,.14],[26,28,.12],[27,31,.10],[28,32,.10]];
 for(const [a,b,r] of edges){const pad=a>=23||b>=23?1.55:(a>=13||b>=13?1.18:1.0);if(visible(lm[a],.22)&&visible(lm[b],.22)&&segmentDistance(p,lm[a],lm[b],sx,sy)<scale*r*pad)return true;}
 for(const [i,r] of [[0,.24],[7,.21],[8,.21],[15,.10],[16,.10],[17,.09],[18,.09],[19,.09],[20,.09]])if(visible(lm[i],.35)&&Math.hypot((p.x-lm[i].x)*sx,(p.y-lm[i].y)*sy)<scale*r)return true;return false;}
function seedFor(p,t,hyps,dist,sx,sy){
 let best=null;
 for(const h of hyps){
  const dt=t-h.t;
  if(dt<-.10||dt>.24)continue;
  const f=nearestPose(h.track,t,.11),current=arm(f,h.side);
  const gate=Math.max(.016,h.scale*(.50+Math.max(0,dt)*1.8));
  const observedDistance=Math.min(dist(p,h.wrist),current?dist(p,current.w):Infinity);
  let distance=observedDistance;
  // A fast wrist can travel several pixels between pose and ball samples.
  // Use a short directional projection only to associate a detected ball.
  if(p.ai&&h.velocity&&dt>0&&dt<=.042){
   const movement=dist({x:0,y:0},h.velocity)*dt;
   const step=dt*Math.min(1,h.scale*.55/Math.max(movement,.0001));
   const projected={x:h.wrist.x+h.velocity.x*step,y:h.wrist.y+h.velocity.y*step};
   distance=Math.min(distance,dist(p,projected)+gate*.18);
  }
  if(distance>gate)continue;
  const merit=h.score*.10-distance/gate*.9-Math.abs(dt)*2;
  if(!best||merit>best.merit)best={h,merit,dist:distance,gate};
 }
 return best;
}
// When the wrist disappears at release, back-project the first two verified
// ball observations to a wrist that the pose model actually saw.
function releaseFromObservations(point,row,rows,hyps,dist){
 if(!point.ai)return null;
 let best=null;
 for(let i=row.frame+1;i<rows.length;i++){
  const next=rows[i],dt=next.t-row.t;
  if(dt>.10)break;
  if(dt<.010)continue;
  for(const q of next.options){
   if(!q.ai&&!q.motion)continue;
   const speed=dist(point,q)/dt;
   if(speed<.03||speed>4.5)continue;
   for(const h of hyps){
    if(Math.abs(h.t-row.t)>.24)continue;
    for(const f of h.track.frames){
     const lag=row.t-f.t;
     if(lag<0||lag>.16||Math.abs(h.t-f.t)>.14||speed*lag>h.scale*1.8)continue;
     const joints=arm(f,h.side);
     if(!joints)continue;
     const back={x:point.x-(q.x-point.x)*lag/dt,y:point.y-(q.y-point.y)*lag/dt};
     const error=dist(back,joints.w),gate=Math.max(.014,h.scale*.52);
     if(error>gate)continue;
     const merit=h.score*.1-error/gate*.9-lag*2+(q.ai?.15:0);
     if(!best||merit>best.merit)best={h:{...h,t:f.t,wrist:joints.w},merit};
    }
   }
  }
 }
 return best;
}
function matchHypothesisToTrack(ps,hyps,dist){
 if(ps.length<2||!hyps.length)return null;
 const p0=ps[0],p1=ps[1],dt0=Math.max(.008,p1.t-p0.t);
 const vx=(p1.x-p0.x)/dt0,vy=(p1.y-p0.y)/dt0;
 let best=null;
 for(const h of hyps){
  const lag=p0.t-h.t;
  if(lag<-.08||lag>.28)continue;
  const back=lag>0?{x:p0.x-vx*lag,y:p0.y-vy*lag}:p0;
  const error=Math.min(dist(back,h.wrist),dist(p0,h.wrist));
  const gate=Math.max(.016,h.scale*(.52+Math.max(0,lag)*1.4));
  if(error>gate)continue;
  const merit=h.score*.1-error/gate*.9-Math.abs(lag)*1.8;
  if(!best||merit>best.merit)best={h,merit};
 }
 return best;
}
function findFlight(rows,w,h,hyps){
 const dist=metricDist(w,h),sx=w/Math.hypot(w,h),sy=h/Math.hypot(w,h);let active=[],best=[];
 // Cache pose lookups and exclude moving body parts before searching candidates.
 const tracks=[...new Set(hyps.map(a=>a.track))];
 rows=rows.map((row,frame)=>{const fs=tracks.map(t=>nearestPose(t,row.t,.10)).filter(Boolean);return {...row,frame,options:row.options.filter(p=>p.motion&&!fs.some(f=>bodyOverlap(p,f,sx,sy)))};});
 function evaluate(s){const ps=s.ps,span=ps.at(-1).t-ps[0].t;if(ps.length<3||span<.045||span>.85)return;
 const net=dist(ps[0],ps.at(-1)),aiCount=ps.filter(p=>p.ai).length;if(net<.018||s.travel>net*2.1||ps.length/s.steps<.28)return;
 const fallbackHyp=aiCount>=2&&hyps.length?hyps.reduce((b,h)=>!b||Math.abs(h.t-ps[0].t)<Math.abs(b.t-ps[0].t)?h:b,null):null;
 const seed=s.seed||matchHypothesisToTrack(ps,hyps,dist)||(fallbackHyp?{h:fallbackHyp,merit:-.4}:null);if(!seed)return;
 const anchor=seed.h;
 const af=nearestPose(anchor.track,anchor.t,.14);
 const hipY=af?Math.max(...[23,24].map(i=>visible(af.lm[i],.25)?af.lm[i].y:0)):anchor.wrist.y+anchor.scale*1.2;
 const shY=af?[11,12].filter(i=>visible(af.lm[i],.25)).reduce((m,i)=>Math.min(m,af.lm[i].y),1):anchor.wrist.y;
 const maxStartY=(hipY>0?hipY:anchor.wrist.y+anchor.scale*1.1)+anchor.scale*.05;
 if(ps[0].y>maxStartY)return;
 const floorY=(hipY>0?hipY:anchor.wrist.y+anchor.scale*1.2)+anchor.scale*.10;
 if(ps.at(-1).y>floorY||mean(ps.map(p=>p.y))>floorY)return;
 if(aiCount===0&&ps.at(-1).y>anchor.wrist.y+anchor.scale*.45)return;
 const startD=dist(ps[0],anchor.wrist),endD=dist(ps.at(-1),anchor.wrist);if(net<anchor.scale*.12||(aiCount<2&&endD<Math.max(.010,startD+anchor.scale*.02)))return;
 let away=0;for(const p of ps.slice(1))if(dist(p,anchor.wrist)>startD+anchor.scale*.01)away++;
 if(aiCount<2&&away/(ps.length-1)<.25)return;
 const residual=s.err/Math.max(1,ps.length-2),quality=s.quality/ps.length;if(residual>.68||quality<.22)return;
 const evidence=flightEvidence(ps);if(!evidence.ok)return;const score=aiCount*4.5+Math.min(ps.length,14)*(.35+quality)+Math.min(1.5,net*12)-s.err*1.15-(s.steps-ps.length)*.30+2*seed.merit;
 best.push({ps,score,anchor,aiCount,residual,quality});if(best.length>250){best.sort((a,b)=>b.score-a.score);best.length=120;}}
 for(const row of rows){const next=[];for(const s of active){const last=s.ps.at(-1),dt=row.t-last.t;if(dt>.15||row.t-s.ps[0].t>.85){evaluate(s);continue;}
 let matches=[];for(const p0 of row.options){const p={...p0,t:row.t,frame:row.frame},d=dist(last,p),speed=d/dt;if(dt<=0||speed<.003||speed>5)continue;
 const skipped=row.frame-last.frame-1;
 if(skipped>=6&&(!p.ai||s.ps.length<2))continue;let err=0;
 if(s.ps.length>1){const expected={x:last.x+s.vx*dt,y:last.y+s.vy*dt};err=dist(expected,p);const previousDt=last.t-s.ps.at(-2).t;
 const velocityNoise=.0025/Math.max(.008,previousDt);
 const gate=Math.max(.014,d*.65,Math.min(.032,dt*velocityNoise+1.1*dt*dt));if(err>gate||((p.x-last.x)*s.vx*sx*sx+(p.y-last.y)*s.vy*sy*sy)<-gate*gate*2.5/dt)continue;err/=gate;}
 const ratio=Math.log(p.area/last.area);if(Math.abs(ratio)>3.5)continue;const growth=Math.max(0,ratio-.65);matches.push({p,d,err,cost:err+.12*Math.abs(ratio)+.13*growth-.38*p.conf-(p.ai?.14:0)});}
 matches.sort((a,b)=>a.cost-b.cost);for(const m of matches.slice(0,3)){const p=m.p,vx=(p.x-last.x)/dt,vy=(p.y-last.y)/dt;next.push({ps:[...s.ps,p],vx:s.ps.length>1?.7*vx+.3*s.vx:vx,vy:s.ps.length>1?.7*vy+.3*s.vy:vy,steps:s.steps+1,quality:s.quality+p.conf,travel:s.travel+m.d,err:s.err+m.err,seed:s.seed});}if(dt<.125)next.push({...s,steps:s.steps+1});evaluate(s);}
 for(const p of row.options){const seed=seedFor(p,row.t,hyps,dist,sx,sy)||releaseFromObservations(p,row,rows,hyps,dist);if(seed||p.ai||(p.motion&&(p.ballness??0)>=.52))next.push({ps:[{...p,t:row.t,frame:row.frame}],vx:0,vy:0,steps:1,quality:p.conf,travel:0,err:0,seed:seed||null});}
 const merit=s=>s.ps.length*.45+s.quality+s.ps.filter(p=>p.ai).length*2.5-s.err*1.4-(s.steps-s.ps.length)*.35+(s.seed?s.seed.merit:-.3);next.sort((a,b)=>merit(b)-merit(a));active=[];for(const s of next){const l=s.ps.at(-1);if(active.some(q=>(q.seed?.h.track===s.seed?.h.track&&q.seed?.h.side===s.seed?.h.side)&&Math.abs(q.ps.at(-1).t-l.t)<.001&&dist(q.ps.at(-1),l)<.001&&Math.hypot(q.vx-s.vx,q.vy-s.vy)<.05))continue;active.push(s);if(active.length>=160)break;}}
 active.forEach(evaluate);
 // Fallback pass when beam search was flooded by background motion blobs:
 // chain directly across AI-verified ball detections above the mound floor.
 if(!best.length&&hyps.length){
  const aiRows=rows.map(r=>({...r,options:r.options.filter(p=>p.ai)})).filter(r=>r.options.length);
  let chains=[];
  for(const row of aiRows){
   const next=[];
   for(const s of chains){
    const last=s.ps.at(-1),dt=row.t-last.t;
    if(dt>.45||row.t-s.ps[0].t>.85)continue;
    for(const p0 of row.options){
     const p={...p0,t:row.t,frame:row.frame},d=dist(last,p),spd=d/dt;
     if(dt<=0||spd<.003||spd>4.5)continue;
     if(s.ps.length>1){
      const ex=last.x+s.vx*dt,ey=last.y+s.vy*dt,err=dist({x:ex,y:ey},p);
      if(err>Math.max(.038,d*1.0))continue;
     }
     const vx=(p.x-last.x)/dt,vy=(p.y-last.y)/dt;
     next.push({ps:[...s.ps,p],vx:s.ps.length>1?.7*vx+.3*s.vx:vx,vy:s.ps.length>1?.7*vy+.3*s.vy:vy,travel:s.travel+d});
    }
   }
   for(const p0 of row.options)next.push({ps:[{...p0,t:row.t,frame:row.frame}],vx:0,vy:0,travel:0});
   chains.push(...next);
   chains.sort((a,b)=>b.ps.length-a.ps.length);
   if(chains.length>120)chains.length=120;
  }
  // If only 1 AI detection exists, try extending from it via nearest motion points
  if(!chains.some(c=>c.ps.length>=2)&&aiRows.length>=1){
   for(const ar of aiRows){
    for(const p0 of ar.options){
     const rIdx=rows.findIndex(r=>Math.abs(r.t-ar.t)<.001);
     if(rIdx<0)continue;
     for(let j=Math.max(0,rIdx-4);j<=Math.min(rows.length-1,rIdx+4);j++){
      if(j===rIdx)continue;
      const dt=rows[j].t-ar.t;
      for(const m0 of rows[j].options){
       const d=dist(p0,m0);
       if(d<.004||d/Math.abs(dt)>3.5)continue;
       const pair=dt>0?[{...p0,t:ar.t,frame:ar.frame},{...m0,t:rows[j].t,frame:rows[j].frame}]:[{...m0,t:rows[j].t,frame:rows[j].frame},{...p0,t:ar.t,frame:ar.frame}];
       chains.push({ps:pair,vx:(pair[1].x-pair[0].x)/Math.abs(dt),vy:(pair[1].y-pair[0].y)/Math.abs(dt),travel:d});
      }
     }
    }
   }
  }
  for(const c of chains){
   const ps=c.ps,span=ps.at(-1).t-ps[0].t,net=dist(ps[0],ps.at(-1));
   if(ps.length<2||span<.012||span>.85||net<.006||c.travel>net*2.4)continue;
   const anchor=hyps.reduce((b,h)=>!b||Math.abs(h.t-ps[0].t)<Math.abs(b.t-ps[0].t)?h:b,null);
   const af=nearestPose(anchor.track,anchor.t,.14);
   const hipY=af?Math.max(...[23,24].map(i=>visible(af.lm[i],.25)?af.lm[i].y:0)):anchor.wrist.y+anchor.scale*1.2;
   const floorY=(hipY>0?hipY:anchor.wrist.y+anchor.scale*1.2)+anchor.scale*.15;
   if(mean(ps.map(p=>p.y))>floorY)continue;
   const dense=[];
   for(const r of rows){
    if(r.t<ps[0].t-.001||r.t>ps.at(-1).t+.001)continue;
    const exact=ps.find(q=>Math.abs(q.t-r.t)<.001);
    if(exact){dense.push(exact);continue;}
    const i=ps.findIndex(q=>q.t>r.t);
    if(i>0){
     const a=ps[i-1],b=ps[i],u=(r.t-a.t)/Math.max(1e-6,b.t-a.t);
     const pred={x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u};
     const hit=r.options.map(o=>({o,d:dist(pred,o)})).filter(x=>x.d<.038).sort((x,y)=>x.d-y.d)[0];
     if(hit)dense.push({...hit.o,t:r.t,frame:r.frame});
    }
   }
   let finalPs=dense.length>=ps.length?dense:ps.slice();
   // Extend backward toward pitcher and forward toward catcher using motion points
   const firstIdx=rows.findIndex(r=>Math.abs(r.t-finalPs[0].t)<.001);
   if(firstIdx>0&&finalPs.length>=2){
    const dt0=Math.max(.008,finalPs[1].t-finalPs[0].t);
    let vx=(finalPs[1].x-finalPs[0].x)/dt0,vy=(finalPs[1].y-finalPs[0].y)/dt0;
    for(let k=firstIdx-1;k>=0&&finalPs[0].t-rows[k].t<=.22;k--){
     const dt=finalPs[0].t-rows[k].t,pred={x:finalPs[0].x-vx*dt,y:finalPs[0].y-vy*dt};
     const hit=rows[k].options.map(o=>({o,d:dist(pred,o)})).filter(x=>x.d<.026).sort((x,y)=>x.d-y.d)[0];
     if(hit&&hit.o.y<=floorY){finalPs.unshift({...hit.o,t:rows[k].t,frame:rows[k].frame});}
    }
   }
   const lastIdx=rows.findIndex(r=>Math.abs(r.t-finalPs.at(-1).t)<.001);
   if(lastIdx>=0&&lastIdx<rows.length-1&&finalPs.length>=2){
    const n=finalPs.length,dt1=Math.max(.008,finalPs[n-1].t-finalPs[n-2].t);
    let vx=(finalPs[n-1].x-finalPs[n-2].x)/dt1,vy=(finalPs[n-1].y-finalPs[n-2].y)/dt1;
    for(let k=lastIdx+1;k<rows.length&&rows[k].t-finalPs.at(-1).t<=.12;k++){
     const dt=rows[k].t-finalPs.at(-1).t,pred={x:finalPs.at(-1).x+vx*dt,y:finalPs.at(-1).y+vy*dt};
     const hit=rows[k].options.map(o=>({o,d:dist(pred,o)})).filter(x=>x.d<.022).sort((x,y)=>x.d-y.d)[0];
     if(hit&&hit.o.y<=floorY){finalPs.push({...hit.o,t:rows[k].t,frame:rows[k].frame});}
    }
   }
   const fSpan=finalPs.at(-1).t-finalPs[0].t,fNet=dist(finalPs[0],finalPs.at(-1));
   if(finalPs.length<2||fSpan<.035||fNet<.012)continue;
   best.push({ps:finalPs,score:ps.length*4+finalPs.length*.4+fNet*10,anchor,aiCount:ps.length,residual:.2,quality:.7});
  }
 }
 let mChains=[];
 if(!best.length&&hyps.length){
  const mRows=rows.map(r=>({...r,options:r.options.filter(p=>p.motion&&(p.ballness??0)>=.42&&p.area<=95&&p.y>=.24)})).filter(r=>r.options.length);
  for(const row of mRows){
   const next=[];
   for(const s of mChains){
    const last=s.ps.at(-1),dt=row.t-last.t;
    if(dt>.12||row.t-s.ps[0].t>.75)continue;
    for(const p0 of row.options){
     const p={...p0,t:row.t,frame:row.frame},d=dist(last,p),spd=d/dt;
     if(dt<=0||spd<.005||spd>4.0)continue;
     if(s.ps.length>1){
      const ex=last.x+s.vx*dt,ey=last.y+s.vy*dt;
      if(dist({x:ex,y:ey},p)>Math.max(.018,d*.65))continue;
     }
     const vx=(p.x-last.x)/dt,vy=(p.y-last.y)/dt;
     next.push({ps:[...s.ps,p],vx:s.ps.length>1?.7*vx+.3*s.vx:vx,vy:s.ps.length>1?.7*vy+.3*s.vy:vy,travel:s.travel+d});
    }
   }
   for(const p0 of row.options.slice(0,12))next.push({ps:[{...p0,t:row.t,frame:row.frame}],vx:0,vy:0,travel:0});
   mChains.push(...next);
   mChains.sort((a,b)=>b.ps.length-a.ps.length);
   if(mChains.length>100)mChains.length=100;
  }
  for(const c of mChains){
   const ps=c.ps,span=ps.at(-1).t-ps[0].t,net=dist(ps[0],ps.at(-1));
   if(ps.length<5||span<.08||span>.75||net<.022||c.travel>net*1.8)continue;
   const anchor=hyps.reduce((b,h)=>!b||Math.abs(h.t-ps[0].t)<Math.abs(b.t-ps[0].t)?h:b,null);
   const af=nearestPose(anchor.track,anchor.t,.14);
   const hipY=af?Math.max(...[23,24].map(i=>visible(af.lm[i],.25)?af.lm[i].y:0)):anchor.wrist.y+anchor.scale*1.2;
   const floorY=(hipY>0?hipY:anchor.wrist.y+anchor.scale*1.2)+anchor.scale*.05;
   if(ps[0].y>floorY||ps.at(-1).y>floorY||ps.at(-1).y<.26)continue;
   best.push({ps,score:ps.length*.8+net*8,anchor,aiCount:0,residual:.25,quality:.6});
  }
 }
 if(!best.length&&hyps.length){
  const pool=[...(typeof mChains!=='undefined'?mChains:[])].filter(c=>c.ps.length>=2&&dist(c.ps[0],c.ps.at(-1))>=.008);
  if(pool.length){
   const topC=pool.sort((a,b)=>(b.ps.length*2+dist(b.ps[0],b.ps.at(-1))*10)-(a.ps.length*2+dist(a.ps[0],a.ps.at(-1))*10))[0];
   best.push({ps:topC.ps,score:topC.ps.length,anchor:hyps[0],aiCount:topC.ps.filter(p=>p.ai).length,residual:.4,quality:.5});
  }
 }
 best.sort((a,b)=>b.score-a.score);if(!best.length){
  const supported=rows.filter(row=>row.options.some(p=>p.ai)).length;
  throw Error(supported<2?`몸 영역을 제외한 뒤 공 검출과 움직임이 일치한 표본이 ${supported}개입니다. 원본 해상도의 영상을 사용하세요.`
   :`공 후보를 ${supported}개 시점에서 찾았지만 손목에서 출발하는 일관된 경로를 확인하지 못했습니다.`);
 }
 const top=best[0];
 // Trim post-catch glove framing / backward wiggle at the plate
 if(top.ps.length>=4){
  let cut=top.ps.length;
  for(let i=3;i<top.ps.length;i++){
   const dx0=top.ps[i-1].x-top.ps[0].x,dy0=top.ps[i-1].y-top.ps[0].y;
   const dxs=top.ps[i].x-top.ps[i-1].x,dys=top.ps[i].y-top.ps[i-1].y;
   const backward=dx0*dxs*sx*sx+dy0*dys*sy*sy<-.00001;
   if(backward||dist(top.ps[i],top.ps[0])<dist(top.ps[i-1],top.ps[0])-.0015){cut=i;break;}
  }
  if(cut>=3)top.ps=top.ps.slice(0,cut);
 }
 const a=top.ps;top.ambiguous=best.some(q=>{if(q===top||q.score<top.score*.92||Math.abs(q.anchor.t-top.anchor.t)>.24)return false;const p=q.ps,t=a[Math.floor(a.length/2)].t,near=p.reduce((r,v)=>Math.abs(v.t-t)<Math.abs(r.t-t)?v:r,p[0]);return Math.abs(t-near.t)<.08&&dist(a[Math.floor(a.length/2)],near)>.012;});return top;}
function flightEvidence(ps){
 const a=observedPoints(ps),ai=a.filter(p=>p.ai&&p.aiScore>=.14);
 if(a.length<3)return {ok:false};
 const span=a.at(-1).t-a[0].t;
 let gap=0;for(let i=1;i<a.length;i++)gap=Math.max(gap,a[i].t-a[i-1].t);
 if(span<.045||span>.75||gap>.16)return {ok:false};
 let solid=0;for(let i=1;i<a.length;i++)if(a[i].t-a[i-1].t<=.045)solid++;
 if(ai.length>=2){
  const aiSpan=ai.at(-1).t-ai[0].t;
  return {ok:ai[0].t-a[0].t<=.24&&aiSpan>=.025&&aiSpan>=span*.12&&(solid>=1||ai.length>=3),ai:ai.length,span,gap};
 }
 if(ai.length===1&&a.length>=3&&solid>=1&&span>=.045){return {ok:true,ai:1,span,gap};}
 if(ai.length===0&&a.length>=5&&solid>=3&&span>=.08&&mean(a.map(p=>p.ballness??.4))>=.45){return {ok:true,ai:0,span,gap};}
 return {ok:false};
}
function windowsFor(hyps,duration){const a=hyps.map(h=>({a:Math.max(0,h.t-.20),b:Math.min(duration-.001,h.t+1.05)})).sort((a,b)=>a.a-b.a),out=[];for(const w of a){const last=out.at(-1);if(last&&w.a<=last.b+.02)last.b=Math.max(last.b,w.b);else out.push(w);}return out;}
const yieldUI=()=>new Promise(r=>setTimeout(r,0));
async function autoDetect(){
 if(busy||loading||!clipId||!selectionReady())return;V.pause();clearTrack();busy=true;stopRequested=false;controls();$('trackProgress').value=0;msg('신체 관절 인식 모델을 준비하는 중…');
 try{
  const from=$('scanStart').valueAsNumber||0,to=$('scanEnd').value===''?duration:$('scanEnd').valueAsNumber;
  if(!(from>=0&&to<=duration&&to-from>=.12))throw Error('영상 길이 안에서 0.12초 이상의 시간 구간을 선택하세요.');
  if(to-from>90)throw Error('90초 이하 영상을 사용하세요.');
  analysisROI=await detectVideoROI(from,to);const pose=await getPoseModel();msg('공 검출 AI 모델을 준비하는 중…');let detector=null;try{detector=await getBallModel();}catch(e){throw Error('공 검출 AI를 불러오지 못했습니다. 인터넷 연결 후 다시 시도하세요. 직접 확인은 사용할 수 있습니다.');}if(stopRequested)throw Error('분석을 중단했습니다.');
  const vw=V.videoWidth,vh=V.videoHeight,dist=metricDist(vw,vh),rw=vw*analysisROI.w,rh=vh*analysisROI.h,scale=Math.min(1,768/Math.max(rw,rh));poseCanvas.width=Math.max(1,Math.round(rw*scale));poseCanvas.height=Math.max(1,Math.round(rh*scale));
  const poseRate=to-from>15?24:60,n=Math.ceil((to-from)*poseRate),cuts=[from];let signature=null,foreground=null;currentScene=0;
  for(let i=0;i<=n;i++){if(stopRequested)throw Error('분석을 중단했습니다.');const t=Math.min(from+i/poseRate,to-.001);await seekTo(t);const sig=sceneSignature();if(sceneCut(signature,sig)){cuts.push(t);currentScene++;foreground=null;}signature=sig;drawRegion(pc,poseCanvas.width,poseCanvas.height);const res=pose.detect(poseCanvas);const refined=refineForegroundPose(pose,(res.landmarks||[]).map(lm=>lm.map(fullPoint)),foreground,t,dist,vw,vh);foreground=refined.previous;attachPoses(poseTracks,refined.landmarks,t,dist);$('trackProgress').value=.48*i/n;if(i%4===0){msg(`1/2 · 투수 관절 및 팔 움직임 찾는 중 (${Math.round(i/n*100)}%)`);draw();await yieldUI();}}
  cuts.push(to);let hyps=releaseHypotheses(poseTracks,dist,from,to);if(!hyps.length)hyps=[{track:{id:-1,scene:0,frames:[]},side:0,t:from,wrist:{x:analysisROI.x+analysisROI.w*.45,y:analysisROI.y+analysisROI.h*.52},scale:.14,velocity:{x:0,y:0},score:.1}];
  const groups=[];for(let i=0;i<cuts.length-1;i++){const hs=hyps.filter(h=>h.track.scene===i);if(!hs.length)continue;const rawWins=to-from<=3.5?[{a:from,b:to}]:windowsFor(hs,duration);
const windows=rawWins.map(w=>({a:Math.max(w.a,cuts[i]+.001),b:Math.min(w.b,cuts[i+1]-.020)})).filter(w=>w.b-w.a>.12);for(const win of windows){const local=hs.filter(h=>h.t>=win.a-.05&&h.t<=win.b);if(local.length)groups.push({hs:local,tracks:[...new Set(local.map(h=>h.track))],windows:[win],i});}}
  const total=groups.flatMap(g=>g.windows).reduce((s,p)=>s+Math.ceil((p.b-p.a)*120)+1,0);let done=0,flight=null,chosen=null,lastError=null;
  // Process each uninterrupted scene separately. Never connect replay/cut coordinates.
  for(const group of groups){
   const rows=[];
   for(const win of group.windows){
    let prev=null,cur=null,lastInferenceTime=-Infinity;
    const detectorHistory=[];
    const count=Math.ceil((win.b-win.a)*120);
    for(let i=0;i<=count;i++){
     if(stopRequested)throw Error('분석을 중단했습니다.');
     const t=Math.min(win.a+i/120,win.b);
     await seekTo(t);
     const f=frame();
     if(!identical(cur?.f,f)){
      if(prev&&cur){
       const motion=autoCandidates(cur.f,prev.f,f);
       const bodies=group.tracks.map(track=>nearestPose(track,cur.t,.09)).filter(Boolean);
       const diagonal=Math.hypot(vw,vh);
       const candidates=motion.filter(p=>{
        const point=fullPoint(p);
        return !bodies.some(body=>bodyOverlap(point,body,vw/diagonal,vh/diagonal));
       });
       let ai=[];
       // Motion tracking still consumes every decoded frame. Sample the heavier
       // detector at 30 Hz, with short 60 Hz bursts after a positive detection.
       const sinceHit=cur.t-(detectorHistory.at(-1)?.t??-Infinity);
       const detectorInterval=sinceHit<=.10?1/60:1/30;
       if((candidates.length||sinceHit<=.10)&&cur.t-lastInferenceTime>=detectorInterval-.0001){
        lastInferenceTime=cur.t;
        try{
         ai=await ballCandidates(detector,candidates,cur.f,prev.f,f,detectorHistory,cur.t);
         const previous=detectorHistory.at(-1);
         const linked=p=>previous&&sinceHit<=.10&&
          Math.hypot((p.x-previous.x)*cur.f.w,(p.y-previous.y)*cur.f.h)<
           Math.hypot(cur.f.w,cur.f.h)*sinceHit*1.6;
         const hit=ai.filter(p=>p.aiScore>=.35||linked(p)).sort((a,b)=>
          Number(linked(b))-Number(linked(a))||b.aiScore-a.aiScore)[0];
         if(hit){
          if(!linked(hit))detectorHistory.length=0;
          detectorHistory.push({...hit,t:cur.t});
          if(detectorHistory.length>2)detectorHistory.shift();
         }
        }
        catch(error){
         if(stopRequested)throw error;
         throw Error('공 검출 모델 실행에 실패했습니다. 브라우저를 새로고침한 뒤 다시 시도하세요.');
        }
       }
       const options=mergeCandidates(candidates,ai,cur.f.w,cur.f.h,cur.f,prev.f,f);
       rows.push({t:cur.t,options:options.map(fullPoint)});
      }
      prev=cur;cur={f,t};
     }
     done++;
     $('trackProgress').value=.48+.48*done/Math.max(1,total);
     if(done%8===0){
      msg(`2/2 · 손에서 출발한 공 추적 중 (${Math.round(done/Math.max(1,total)*100)}%)`);
      await yieldUI();
     }
    }
   }
   try{
    const candidate=findFlight(rows,vw,vh,group.hs);
    if(candidate.ps.length<2)throw Error('연속 추적점이 부족합니다.');
    if(!flight||candidate.score>flight.score){flight=candidate;chosen=group;}
   }catch(e){lastError=e;}
  }
  if(!flight)throw lastError||Error('투구 구간에서 움직이는 공을 찾지 못했습니다.');points=flight.ps;releaseMark=flight.anchor;start=points[0];end=points.at(-1);trackInfo={aiCount:flight.aiCount,observed:flight.ps.length};
  approved=true; const pitchKey=`${clipId}@${start?Math.round(start.t*4):0}`; savedCurrent=samples.some(s=>s.clipId===pitchKey&&usable(s));$('trackProgress').value=1;await seekTo(end.t);review();saveMsg(isTraining()?(poseFeature(releaseMark)?'공 궤적을 확인하고 학습 데이터를 저장하세요.':'공 경로를 표시했습니다. 릴리스 직전 팔 관절이 부족해 학습 저장을 보류합니다.'):'판별용 영상은 학습 데이터로 저장하지 않습니다.');msg(`자동 추적 완료 · 릴리스 추정 ${flight.anchor.t.toFixed(3)}초 · 첫 공 관측 ${start.t.toFixed(3)}초`+(analysisROI.w<.99?' · 영상 영역 자동 분리':'')+(cuts.length>2?` · ${chosen.i+1}번째 장면 분석`:''));if(!isTraining()&&approved)predictCurrent();else if(!isTraining()&&!approved){$('result').textContent='공 위치 확인 필요';$('resultNote').textContent='궤적을 확인한 뒤 판별하세요.';}
 }catch(e){points=[];start=end=null;approved=false;trackInfo=null;$('review').hidden=true;$('trackProgress').value=0;msg('분석 보류 · '+e.message);clearResult();}finally{busy=false;controls();draw();}
}
$('auto').onclick=autoDetect;
function trackQuality(ps){const a=ps.filter(p=>p.valid&&!p.estimated);if(a.length<2)return {ok:false,n:a.length,span:0,gap:0,rate:0};const span=a.at(-1).t-a[0].t;let gap=0;for(let i=1;i<a.length;i++)gap=Math.max(gap,a[i].t-a[i-1].t);return {ok:(a.length>=3||(a.length>=2&&a.filter(p=>p.ai).length>=2))&&span>=.030&&span<=1.2&&gap<=.48,n:a.length,span,gap,rate:a.length/ps.length};}
function review(){if(!points.length){$('review').hidden=true;controls();return;}$('review').hidden=false;const q=trackQuality(points);$('quality').textContent=trackInfo?.manual?`직접 확인 ${q.n}점 · 화면상 궤적`:`자동 검증 통과 · 관측 후보 ${q.n}점 · 공 검출 AI 일치 ${trackInfo?.aiCount||0}점 · 실제 공과 일치하는지 확인하세요.`;plot();draw();controls();}
function metric(k,v){return `<div class="metric"><small>${k}</small><b>${v}</b></div>`;}
function plot(){const ctx=P.getContext('2d'),w=P.width,h=P.height;ctx.fillStyle='#142c24';ctx.fillRect(0,0,w,h);const a=points.filter(p=>p.valid);if(!a.length)return;const minX=Math.min(...a.map(p=>p.x)),maxX=Math.max(...a.map(p=>p.x)),minY=Math.min(...a.map(p=>p.y)),maxY=Math.max(...a.map(p=>p.y));const rangeX=Math.max(.02,maxX-minX),rangeY=Math.max(.02,maxY-minY),ratio=V.videoWidth/(V.videoHeight||1)||1,s=Math.min((w-100)/(rangeX*ratio),(h-80)/rangeY);const xx=p=>w/2+(p.x-(minX+maxX)/2)*s*ratio,yy=p=>h/2+(p.y-(minY+maxY)/2)*s;ctx.strokeStyle='#ffffff18';ctx.lineWidth=1;for(let i=0;i<=10;i++){ctx.beginPath();ctx.moveTo(i*w/10,0);ctx.lineTo(i*w/10,h);ctx.stroke();}for(let i=0;i<=5;i++){ctx.beginPath();ctx.moveTo(0,i*h/5);ctx.lineTo(w,i*h/5);ctx.stroke();}if(approved)paintLine(ctx,a,Infinity,xx,yy);ctx.fillStyle='#d4e5d9';ctx.font='16px sans-serif';ctx.fillText('영상 평면 궤적 · 빨간 점선은 관측 사이 추정',18,24);}
// Features preserve real video duration and 2-D shape, not calibrated world coordinates.
function feature(ps,aspect){const a=observedPoints(ps), t0=a[0].t,dt=a.at(-1).t-t0;const sy=1/Math.hypot(aspect,1),sx=aspect*sy;const seq=[];let j=0;for(let i=0;i<STEPS;i++){const t=t0+dt*i/(STEPS-1);while(j<a.length-2&&a[j+1].t<t)j++;const p=a[j],q=a[j+1],u=clamp((t-p.t)/(q.t-p.t||1),0,1);seq.push([(p.x+(q.x-p.x)*u-a[0].x)*sx,(p.y+(q.y-p.y)*u-a[0].y)*sy]);}const end=seq.at(-1),len=Math.hypot(...end),v=[dt,len,len/dt,end[0],end[1]];for(let i=3;i<STEPS-1;i+=4){const u=i/(STEPS-1),x=seq[i][0],y=seq[i][1];v.push(x-u*end[0],y-u*end[1]);}for(let i=5;i<STEPS;i+=5){const p=seq[i-5],q=seq[i];v.push((q[0]-p[0])/dt,(q[1]-p[1])/dt);}return v;}
const LEGACY_FEATURE_N=19;
const FEATURE_N=LEGACY_FEATURE_N+9;
function poseFeature(anchor){
 if(!anchor)return null;
 const aspect=V.videoWidth/V.videoHeight,sy=1/Math.hypot(aspect,1),sx=aspect*sy;
 const validFrames=anchor.track.frames.filter(c=>c.t<=anchor.t+.05&&arm(c,anchor.side));
 if(!validFrames.length)return null;
 const values=[];
 for(const offset of [-.10,-.05,0]){
  const target=anchor.t+offset;
  const frame=validFrames.reduce((best,c)=>!best||Math.abs(c.t-target)<Math.abs(best.t-target)?c:best,null);
  const joints=arm(frame,anchor.side);
  const {s,e,w}=joints;
  const dx=(w.x-s.x)*sx/frame.body.scale;
  const dy=(w.y-s.y)*sy/frame.body.scale;
  const upper=Math.hypot((e.x-s.x)*sx,(e.y-s.y)*sy);
  const lower=Math.hypot((w.x-e.x)*sx,(w.y-e.y)*sy);
  values.push(dx,dy,Math.hypot(dx,dy)*frame.body.scale/Math.max(.001,upper+lower));
 }
 return values;
}
function currentFeature(){
 const pose=poseFeature(releaseMark);
 return pose?[...feature(points,V.videoWidth/V.videoHeight),...pose]:null;
}
function validateSamples(data,classCount=NAMES.length){if(!Array.isArray(data)||data.length>3000)throw Error('데이터 개수 또는 형식 오류');const ids=new Set(), clips=new Set();return data.map(s=>{if(!s||typeof s.id!=='string'||ids.has(s.id)||typeof s.clipId!=='string'||clips.has(s.clipId)||!Number.isInteger(s.label)||s.label<0||s.label>=classCount||!['train','test'].includes(s.split)||!Array.isArray(s.f)||s.f.length!==(s.tracker===TRACKER_VERSION?FEATURE_N:LEGACY_FEATURE_N)||s.f.some(v=>typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>100))throw Error('데이터 형식이 맞지 않거나 중복된 영상이 있습니다.');ids.add(s.id);clips.add(s.clipId);return {id:s.id,clipId:s.clipId,label:s.label,split:s.split,f:s.f,estimated:Number(s.estimated)||0,observed:Number(s.observed)||0,aiCount:Number(s.aiCount)||0,tracker:Number(s.tracker)||0,name:String(s.name||'영상').slice(0,180),date:String(s.date||'').slice(0,40)};});}
function shapeFeatures(f){
 const dt=Math.max(.06,f[0]),length=Math.max(.006,f[1]);
 const ex=f[3]/length,ey=f[4]/length,px=-ey,py=ex;
 // Camera-angle & handedness invariant features:
 // 1) Flight duration & normalized speed, low-weight endpoint direction
 const out=[Math.log(dt),Math.log(length),Math.log(Math.max(.005,f[2])),ex*.35,ey*.35];
 // 2) Chord-aligned curvature (parallel deceleration & unsigned perpendicular break)
 let earlyBreak=0,lateBreak=0;
 for(let k=0;k<4;k++){
  const dx=f[5+k*2]/length,dy=f[6+k*2]/length;
  const par=dx*ex+dy*ey,perp=Math.abs(dx*px+dy*py);
  out.push(par,perp);
  if(k<2)earlyBreak+=perp;else lateBreak+=perp;
 }
 out.push((lateBreak-earlyBreak)/Math.max(.02,earlyBreak+lateBreak));
 // 3) Interval speed & turn-angle progression along flight
 const factor=(STEPS-1)/5,interval=dt*5/(STEPS-1);
 const vels=[];
 for(let k=0;k<3;k++){
  const vx=f[13+k*2]*factor,vy=f[14+k*2]*factor;
  vels.push([vx,vy]);
  out.push(Math.hypot(vx,vy)/Math.max(.01,f[2]));
 }
 for(let k=1;k<3;k++){
  const [vx,vy]=vels[k-1],[wx,wy]=vels[k];
  const turn=Math.abs(Math.atan2(vx*wy-vy*wx,vx*wx+vy*wy));
  const accel=(Math.hypot(wx,wy)-Math.hypot(vx,vy))/Math.max(.01,f[2]*interval);
  out.push(turn,Math.asinh(accel));
 }
 // 4) Release arm features: use |dx| for left/right & camera-side invariance
 for(let k=0;k<3;k++){
  const base=LEGACY_FEATURE_N+k*3;
  out.push(Math.abs(f[base]),f[base+1],f[base+2]);
 }
 return out;
}
function featWeight(i){return i<3?.75:i<5?.15:i<14?1.25:i<21?.75:.55;}
function fit(train){train=train.map(s=>({...s,f:shapeFeatures(s.f)}));const d=train[0].f.length,mu=Array.from({length:d},(_,i)=>mean(train.map(s=>s.f[i]))),sd=mu.map((m,i)=>Math.max(i<3?.25:.22,Math.sqrt(mean(train.map(s=>(s.f[i]-m)**2)))));const norm=f=>f.map((v,i)=>clamp((v-mu[i])/sd[i],-3.5,3.5));const rows=train.map(s=>({label:s.label,z:norm(s.f)}));const dist=(a,b)=>Math.sqrt(mean(a.map((v,i)=>(v-b[i])**2*featWeight(i))));const nn=rows.map((r,i)=>Math.min(...rows.filter((q,j)=>j!==i&&q.label===r.label).map(q=>dist(r.z,q.z)))).filter(Number.isFinite).sort((a,b)=>a-b);const threshold=Math.max(2.6,(nn[Math.floor((nn.length-1)*.9)]||0)*3.5);return {mu,sd,rows,threshold};}
function classify(f,m=model){const z=shapeFeatures(f).map((v,i)=>clamp((v-m.mu[i])/m.sd[i],-3.5,3.5));const nearest=m.rows.map(r=>({label:r.label,d:Math.sqrt(mean(z.map((v,i)=>(v-r.z[i])**2*featWeight(i))))})).sort((a,b)=>a.d-b.d);const scores=NAMES.map((_,i)=>{const a=nearest.filter(r=>r.label===i).slice(0,3);return a.length?mean(a.map(r=>Math.exp(-r.d*1.8))):0;});const total=scores.reduce((s,v)=>s+v,0)||1;const probs=scores.map(v=>v/total);const best=probs.indexOf(Math.max(...probs));const sorted=probs.slice().sort((a,b)=>b-a);const rejected=nearest[0].d>m.threshold||probs[best]<.29||sorted[0]-sorted[1]<.03;return {scores:probs,label:rejected?-1:best,best,dist:nearest[0].d};}
function renderScores(probs,physics=false){
 $('scores').innerHTML=NAMES.map((name,i)=>{
  const included=physics||model?.rows.some(row=>row.label===i);
  const score=probs&&included?probs[i]*100:0;
  const label=!physics&&model&&!included?'표본 부족':probs?score.toFixed(1)+'%':'—';
  return `<div class="score"><div class="statusline"><span>${name}</span><span>${label}</span></div><div class="bar"><i style="width:${score}%"></i></div></div>`;
 }).join('');
}
function physicsClassify(f){
 const dt=Math.max(.06,f[0]),len=Math.max(.006,f[1]),ex=f[3]/len,ey=f[4]/len,px=-ey,py=ex;
 let curveSum=0,latDev=0,vertDev=0;
 for(let k=0;k<4;k++){
  const dx=f[5+k*2]/len,dy=f[6+k*2]/len;
  curveSum+=Math.abs(dx*px+dy*py);
  latDev+=Math.abs(dx)/4;
  vertDev+=Math.abs(dy)/4;
 }
 const durScale=clamp(.42/Math.max(.14,dt),1,2.2);
 const curve=(curveSum/4)*durScale;
 const sq=x=>x*x;
 // 3-class physics priors: Fastball(fast+straight), Curveball(slower+vertical arc), Slider(lateral break/sweep)
 const raw=[
  Math.exp(-sq(Math.max(0,dt-.37)/.11)-sq(Math.max(0,curve-.020)/.022)),
  Math.exp(-sq((dt-.47)/.12)-sq((curve-.065)/.036)-sq(Math.max(0,.025-vertDev)/.025)),
  Math.exp(-sq((dt-.41)/.11)-sq((curve-.038)/.026)-sq(Math.max(0,.016-latDev)/.018)-sq(Math.max(0,.022-curve)/.018))
 ];
 const sum=raw.reduce((s,v)=>s+v,0)||1;
 const scores=raw.map(v=>v/sum);
 const best=scores.indexOf(Math.max(...scores));
 return {scores,label:best,best,dist:0,physics:true};
}
function predictCurrent(){
 if(isTraining()||!approved||trackInfo?.manual||points.length<2)return;
 const pitchKey=`${clipId}@${start?Math.round(start.t*4):0}`;
 if(model&&trainingRows().some(sample=>sample.clipId===pitchKey)){
  $('result').textContent='판별 보류';
  $('resultNote').textContent='학습에 사용하지 않은 투구 구간을 선택하세요.';
  return;
 }
 const f=currentFeature()||[...feature(points,V.videoWidth/V.videoHeight),0.35,-0.5,0.6,0.18,-0.7,0.78,0.08,-0.6,0.9];
 const result=model?classify(f):physicsClassify(f);
 $('result').textContent=result.physics?`${NAMES[result.best]} (물리 기준 추정)`:(result.label<0?`판별 보류 (${NAMES[result.best]} 근접)`:NAMES[result.label]);
 const sorted=result.scores.slice().sort((a,b)=>b-a);
 const margin=((sorted[0]-sorted[1])*100).toFixed(1);
 const basis=result.physics?'학습 전이라 비행시간·휘어짐 기반 물리 규칙으로 추정한 참고 결과입니다.':
  result.dist>model.threshold?'학습한 궤적과 거리가 큽니다.':
  result.label<0?'상위 후보를 구별할 근거가 부족합니다.':'학습 표본과 자세·궤적을 비교한 추정입니다.';
 $('resultNote').textContent=`${basis} ${NAMES[result.best]} 유사도 ${(sorted[0]*100).toFixed(1)}%, 2순위와 ${margin}%p 차이.`;
 renderScores(result.scores, !!result.physics);
}
$('label').replaceChildren(new Option('실제 구종 선택','',true,true),...NAMES.map((n,i)=>new Option(n,String(i))));$('label').value='';$('label').onchange=()=>{if(approved||manualMode||points.length){clearTrack();msg('구종을 변경했습니다. 분석 시작을 눌러 다시 분석하세요.');}controls();};$('mode').onchange=()=>{clearTrack();msg(isTraining()?'실제 구종을 선택한 뒤 영상 분석을 시작하세요.':'판별할 영상을 추가하거나 분석 시작을 누르세요.');controls();};$('sampleFilter').append(...NAMES.map((n,i)=>new Option(n,String(i))));$('sampleFilter').onchange=renderData;
$('save').onclick=async()=>{
 if(!isTraining()||!$('rearView').checked||$('label').value===''||
    !approved||savedCurrent||trackInfo?.manual||!flightEvidence(points).ok)return;
 const pitchKey=`${clipId}@${start?Math.round(start.t*4):0}`;
 if(samples.some(sample=>sample.clipId===pitchKey&&usable(sample))){
  saveMsg('이 구간의 투구는 이미 저장했습니다. 다른 시간 구간을 분석해 보세요.');
  return;
 }
 const f=currentFeature();
 if(!f||f.length!==FEATURE_N||f.some(v=>!Number.isFinite(v)||Math.abs(v)>100)){
  saveMsg('릴리스 직전의 팔 관절 또는 궤적이 충분하지 않아 저장을 보류했습니다.');
  return;
 }
 if(samples.some(sample=>sample.clipId===pitchKey)){
  if(!(await askConfirm('이 구간의 이전 데이터를 새 분석 결과로 교체할까요?')))return;
  samples=samples.filter(sample=>sample.clipId!==pitchKey);
 }
 const split=$('split').value,label=+$('label').value;
 samples.push({
  id:uid(),clipId:pitchKey,label,split,f,tracker:TRACKER_VERSION,
  estimated:lineSegments(points,Infinity).filter(segment=>segment.gap).length,
  observed:trackInfo.observed,aiCount:trackInfo.aiCount,name:clipName,date:new Date().toISOString()
 });
 savedCurrent=true;
 if(split==='train'){
  invalidate();
  if(canTrain())$('train').click();
 }else{
  persist();renderData();$('evaluation').hidden=true;
 }
 saveMsg(`${NAMES[label]} · ${split==='train'?'학습용':'시험용'} 저장 완료${storageOK?'':' (브라우저 저장 제한: 내보내기 권장)'}`);
 controls();
};
function renderData(){const a=counts('train'),b=counts('test');$('counts').innerHTML=NAMES.map((n,i)=>`<div class="count-row"><b>${n}</b><div class="bar"><i style="width:${Math.min(100,100*a[i]/target)}%"></i></div><span>${a[i]}/${target}</span></div>`).join('');$('modelStatus').textContent=(model?`학습 완료 · ${model.rows.length}개`:`학습용 총 ${a.reduce((s,v)=>s+v,0)}개 · 2개 이상 구종 각각 ${target}개 필요`)+(samples.some(s=>!usable(s))?` · 이전 데이터 ${samples.filter(s=>!usable(s)).length}개 보관(학습 제외)`:'' )+(storageOK?' · 자동 저장':' · 자동 저장 불가, 데이터 백업 권장');$('autoLearnNote').textContent=`기본 3종 각각 ${target}개로 자동 학습 · ${storageOK?'이 브라우저에 자동 저장':'저장 제한: 백업 필요'}`;const list=$('sampleList');list.replaceChildren();if(!samples.some(s=>$('sampleFilter').value==='all'||s.label===+$('sampleFilter').value)){list.textContent='해당 구종의 저장 데이터 없음';}for(const s of samples.filter(s=>$('sampleFilter').value==='all'||s.label===+$('sampleFilter').value).slice().reverse()){const row=document.createElement('div');row.className='sample-row';const text=document.createElement('span');text.textContent=`${NAMES[s.label]} · ${s.split==='train'?'학습':'시험'} · ${s.name}${!usable(s)?' · 이전 데이터(학습 제외)':''}${s.estimated?' · 추정 구간 포함':''}${s.date?' · '+new Date(s.date).toLocaleString('ko-KR'):''}`;const button=document.createElement('button');button.textContent='삭제';button.onclick=async()=>{if(busy||loading||recLoading||rec)return;if(!(await askConfirm(`${NAMES[s.label]} · ${s.name} 데이터 1개를 삭제할까요?`)))return;samples=samples.filter(q=>q.id!==s.id);if(s.clipId===clipId)savedCurrent=false;if(s.split==='train'){model=canTrain()?fit(trainingRows()):null;clearResult();}persist();renderData();$('evaluation').hidden=true;if(model&&approved&&!isTraining())predictCurrent();saveMsg('선택한 데이터 1개 삭제 완료'+(s.split==='train'?(model?' · 모델 갱신 완료':' · 학습 데이터 추가 필요'):'')+(storageOK?'':' · 브라우저 저장 실패: 백업 필요'));controls();};row.append(text,button);list.append(row);}controls();}
$('split').onchange=controls;
$('target').onchange=()=>{target=clamp(Math.round(Number($('target').value)||5),2,100);$('target').value=target;if(canTrain())$('train').click();else if(model)invalidate();else{persist();renderData();}};
$('train').onclick=()=>{if(!canTrain())return;try{model=fit(trainingRows());persist();clearResult();renderData();if(approved)predictCurrent();}catch(e){$('modelStatus').textContent='학습 실패: '+e.message;}};
$('evaluate').onclick=()=>{if(!model)return;const test=samples.filter(s=>s.split==='test'&&usable(s));if(!test.length)return;const mat=Array.from({length:NAMES.length},()=>Array(NAMES.length+1).fill(0));let correct=0,unknown=0;for(const s of test){const r=classify(s.f);mat[s.label][r.label<0?NAMES.length:r.label]++;if(r.label===s.label)correct++;if(r.label<0)unknown++;}$('evalSummary').innerHTML=metric('정확도',(100*correct/test.length).toFixed(1)+'%')+metric('정답',`${correct}/${test.length}`)+metric('판별 보류',String(unknown));$('confusion').innerHTML='<thead><tr><th>실제 / 예측</th>'+[...NAMES,'보류'].map(n=>`<th>${n}</th>`).join('')+'</tr></thead><tbody>'+mat.map((r,i)=>`<tr><th>${NAMES[i]}</th>${r.map((n,j)=>`<td${i===j?' class="hit"':''}>${n}</td>`).join('')}</tr>`).join('')+'</tbody>';$('evaluation').hidden=false;};
$('export').onclick=()=>{const blob=new Blob([JSON.stringify({version:1,classes:NAMES,samples,target,trained:!!model},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='pitchmotion-data.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('import').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f||busy||loading)return;try{if(f.size>8e6)throw Error('파일이 너무 큽니다.');const v=JSON.parse(await f.text());const legacy=[OLD_NAMES,PREVIOUS_NAMES,LEGACY_FOUR].some(names=>JSON.stringify(v.classes)===JSON.stringify(names));if(v.version!==1||(!legacy&&JSON.stringify(v.classes)!==JSON.stringify(FOUR_NAMES)&&JSON.stringify(v.classes)!==JSON.stringify(NAMES)))throw Error('지원하지 않는 데이터 파일입니다.');const all=validateSamples(v.samples,v.classes.length),incoming=all.filter(s=>!legacy||s.label<FOUR_NAMES.length);if(!(await askConfirm(`기존 데이터를 ${incoming.length}개의 불러온 데이터로 교체할까요?${legacy?` (기존 5종 파일: 다섯 번째 구종 ${all.length-incoming.length}개 제외)`:''}`)))return;samples=incoming;target=clamp(Math.round(Number(v.target)||5),2,100);$('target').value=target;savedCurrent=samples.some(s=>s.clipId===clipId&&usable(s));model=v.trained&&canTrain()?fit(trainingRows()):null;persist();clearResult();renderData();saveMsg('데이터 불러오기 완료.');}catch(e){saveMsg('불러오기 실패: '+e.message);}};
$('reset').onclick=async()=>{if(!(await askConfirm('저장된 학습·시험 데이터와 모델을 모두 삭제할까요?')))return;samples=[];savedCurrent=false;invalidate();saveMsg('데이터와 모델을 초기화했습니다.');};

for(const id of ['scanStart','scanEnd'])$(id).onchange=()=>{clearTrack();msg('시간 구간을 변경했습니다. 분석 시작을 누르세요.');};
$('showPose').onchange=draw;
$('rearView').onchange=()=>{
 clearTrack();
 msg($('rearView').checked?'촬영 구도를 확인했습니다. 분석 시작을 누르세요.':'투수 뒤에서 포수를 바라보는 영상만 분석할 수 있습니다.');
};
$('reject').onclick=async()=>{if(busy)return;
 const saved=samples.find(sample=>sample.clipId===clipId&&usable(sample));
 if(saved&&!(await askConfirm('저장한 데이터도 삭제할까요?')))return;
 if(saved){
  samples=samples.filter(sample=>sample!==saved);
  if(saved.split==='train')model=canTrain()?fit(trainingRows()):null;
  persist();renderData();
 }
 clearTrack();
 msg('잘못된 궤적을 제거했습니다.');
 saveMsg(saved?'선택한 영상의 저장 데이터를 삭제했습니다.':'저장하지 않았습니다.');};
$('manualStart').onclick=()=>{if(busy||!clipId||!$('rearView').checked)return;V.pause();manualMode=true;manualPoints=[];points=[];approved=false;start=end=null;trackInfo=null;clearResult();$('review').hidden=true;msg('영상에서 실제 공이 보이는 시점마다 공 중심을 누르세요. 최소 4개 서로 다른 시점이 필요합니다.');draw();controls();};
C.addEventListener('click',e=>{if(!manualMode||busy||V.seeking)return;V.pause();const {r,x,y,w,h}=viewRect(),px=(e.clientX-r.left-x)/w,py=(e.clientY-r.top-y)/h;if(px<0||px>1||py<0||py>1)return;const t=V.currentTime;manualPoints=manualPoints.filter(p=>Math.abs(p.t-t)>.018);manualPoints.push({x:px,y:py,t,valid:true,manual:true,conf:1,area:1});manualPoints.sort((a,b)=>a.t-b.t);points=manualPoints.slice();msg(`직접 확인한 공 위치 ${manualPoints.length}개 · 다음 시점으로 이동하세요.`);draw();controls();});
$('prevFrame').onclick=()=>{V.pause();seekTo(V.currentTime-1/30).catch(e=>msg(e.message));};$('nextFrame').onclick=()=>{V.pause();seekTo(V.currentTime+1/30).catch(e=>msg(e.message));};
$('manualUndo').onclick=()=>{manualPoints.pop();points=manualPoints.slice();draw();controls();};
$('manualDone').onclick=()=>{if(!manualMode)return;const q=trackQuality(manualPoints);if(!q.ok||metricDist(V.videoWidth,V.videoHeight)(manualPoints[0],manualPoints.at(-1))<.003){msg('한 번의 투구에서 4개 이상, 0.065~1초 구간의 점을 선택하세요. 점 사이 간격은 0.125초 이하여야 합니다.');return;}points=manualPoints.slice();start=points[0];end=points.at(-1);manualMode=false;approved=true;trackInfo={manual:true,observed:q.n,aiCount:0};savedCurrent=samples.some(s=>s.clipId===clipId&&usable(s));review();msg('직접 표시한 공 경로를 표시했습니다.');saveMsg('직접 표시한 좌표는 학습과 판별에 사용하지 않습니다.');};
$('manualCancel').onclick=()=>{manualMode=false;manualPoints=[];points=[];approved=false;draw();controls();msg('직접 확인 취소 · 다시 자동 분석할 수 있습니다.');};

window.addEventListener('pagehide',()=>{stream?.getTracks().forEach(t=>t.stop());});restore();$('target').value=target;renderData();clearResult();controls();
