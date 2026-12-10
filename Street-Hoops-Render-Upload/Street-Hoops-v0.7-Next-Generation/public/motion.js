// Shared authored motion curves. All positions are in metres, all timings in seconds.
const PI=Math.PI, clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
const sample=(keys,t)=>{t=clamp(t,0,1);let i=1;while(i<keys.length-1&&t>keys[i][0])i++;let a=keys[i-1],b=keys[i],f=smooth((t-a[0])/(b[0]-a[0]||1));return a.slice(1).map((v,j)=>mix(v,b[j+1],f));};
// Ball keyframes: time, lateral (relative to starting hand), height, forward.
// Foot/body keyframes: time, lateral velocity, forward velocity, yaw, crouch, lean, lead-foot reach.
const move=(label,duration,cost,risk,swap,ball,body,cancel=.74)=>({label,duration,cost,risk,swap,ball,body,cancel});
export const MOVES={
 cross:move('Crossover',.43,5,.80,.52,[[0,.40,1.02,.36],[.23,.54,.67,.40],[.48,0,.13,.51],[.75,-.43,.57,.40],[1,-.40,1.02,.36]],[[0,0,0,0,0,0,0],[.28,.9,.1,-.20,.15,.13,.16],[.65,-2.8,.9,.23,.09,-.16,-.25],[1,-.7,.4,0,0,0,0]]),
 double:move('Double crossover',.75,9,.92,.35,[[0,.40,1.02,.36],[.20,0,.13,.51],[.36,-.45,.86,.37],[.50,-.52,.68,.41],[.67,0,.13,.51],[.83,.47,.72,.36],[1,.40,1.02,.36]],[[0,0,0,0,0,0,0],[.27,-2,.2,.24,.14,-.16,-.18],[.52,1.1,-.2,-.15,.12,.12,.16],[.80,2.4,.6,-.25,.1,.18,.27],[1,0,.2,0,0,0,0]],.82),
 legs:move('Between the legs',.55,6,.45,.56,[[0,.40,1.02,.36],[.23,.36,.53,.27],[.48,.02,.13,.04],[.70,-.31,.53,-.19],[1,-.40,1.02,.36]],[[0,0,0,0,0,0,0],[.27,.45,0,-.25,.22,.07,.45],[.62,-1.2,.35,.15,.19,-.09,.34],[1,0,.3,0,0,0,0]]),
 behind:move('Behind the back',.62,7,.38,.55,[[0,.40,1.02,.36],[.24,.54,.74,-.20],[.48,.04,.13,-.55],[.70,-.46,.65,-.26],[1,-.40,1.02,.36]],[[0,0,0,0,0,0,0],[.28,.4,.15,-.43,.10,.08,-.24],[.65,-1.7,.8,.39,.11,-.14,.20],[1,-.3,.2,0,0,0,0]]),
 spin:move('Spin move',.78,10,.33,.62,[[0,.40,1.02,.36],[.25,.49,.79,.08],[.50,.36,.13,-.35],[.72,-.45,.72,-.04],[1,-.40,1.02,.36]],[[0,0,0,0,0,0,0],[.23,.5,.5,1.5,.12,.07,.16],[.55,.7,1.5,3.8,.15,.11,-.19],[.82,-.6,1.1,5.6,.06,-.06,.17],[1,0,.3,2*PI,0,0,0]],.84),
 hesitate:move('Hesitation',.55,4,.65,0,[[0,.40,1.02,.36],[.30,.45,1.14,.34],[.51,.49,.94,.40],[.70,.47,.13,.59],[1,.40,1.02,.36]],[[0,0,0,0,0,0,0],[.35,0,-1.4,0,.03,0,-.15],[.65,.3,2.9,-.08,.16,.07,.32],[1,0,.9,0,0,0,0]]),
 inout:move('In and out',.49,5,.72,0,[[0,.40,1.02,.36],[.24,.13,.80,.48],[.44,.15,.13,.54],[.73,.67,.67,.38],[1,.40,1.02,.36]],[[0,0,0,0,0,0,0],[.25,-.85,.2,.19,.12,-.14,-.16],[.66,2.2,.9,-.32,.08,.19,.25],[1,.3,.2,0,0,0,0]]),
 shamgod:move('Shamgod',.72,10,.98,.69,[[0,.40,1.02,.36],[.28,.72,.66,.72],[.48,.75,.13,.77],[.65,.12,.45,.63],[.84,-.43,.80,.37],[1,-.40,1.02,.36]],[[0,0,0,0,0,0,0],[.27,1.1,1.0,-.37,.19,.19,.35],[.53,.1,-.4,-.14,.24,.12,.15],[.82,-2.5,.5,.33,.11,-.24,-.32],[1,-.4,.2,0,0,0,0]],.82),
 snatch:move('Snatch back',.53,7,.62,.56,[[0,.40,1.02,.36],[.27,.47,.67,.75],[.50,.02,.13,.25],[.75,-.47,.74,.36],[1,-.40,1.02,.36]],[[0,0,0,0,0,0,0],[.25,0,.6,-.12,.13,0,.28],[.55,-.4,-3.6,.1,.22,-.08,-.35],[1,0,-.6,0,0,0,0]]),
 step:move('Step back',.64,8,.35,0,[[0,.40,1.02,.36],[.23,.45,.48,.41],[.42,.43,.13,.46],[.70,.30,.83,.44],[1,.40,1.02,.36]],[[0,0,0,0,0,0,0],[.20,.3,.6,-.16,.16,.06,.33],[.48,-.4,-3.3,.16,.13,-.08,-.43],[.78,0,-1.6,0,.08,0,-.26],[1,0,0,0,0,0,0]],.68),
 halfspin:move('Half spin',.60,6,.42,0,[[0,.40,1.02,.36],[.25,.48,.68,-.08],[.47,.42,.13,-.24],[.72,.44,.77,.24],[1,.40,1.02,.36]],[[0,0,0,0,0,0,0],[.30,.5,.5,1.65,.13,.12,.15],[.52,.1,-.3,1.3,.18,.05,-.13],[.80,1.9,.8,-.25,.1,.18,.21],[1,.2,0,0,0,0,0]]),
 jab:move('Jab step',.43,3,.18,0,[[0,.40,1.02,.36],[.35,.35,1.26,.24],[.67,.33,1.12,.32],[1,.40,1.02,.36]],[[0,0,0,0,0,0,0],[.3,.55,.5,-.35,.14,.12,.55],[.68,-.5,-.45,.08,.08,-.05,-.13],[1,0,0,0,0,0,0]]),
 fake:move('Pump fake',.44,2,.48,0,[[0,.40,1.02,.36],[.36,.03,1.88,.27],[.65,.04,1.60,.31],[1,.40,1.02,.36]],[[0,0,0,0,0,0,0],[.35,0,0,0,.05,0,.04],[.65,0,0,0,.14,0,-.02],[1,0,0,0,0,0,0]],.66),
 drive:move('Fake drive',.52,5,.63,0,[[0,.40,1.02,.36],[.25,.48,.55,.55],[.48,.47,.13,.61],[.75,.39,.80,.35],[1,.40,1.02,.36]],[[0,0,0,0,0,0,0],[.25,1.2,1.1,-.43,.2,.23,.43],[.54,-1.5,-.7,.15,.15,-.14,-.14],[1,0,.15,0,0,0,0]]),
 sizeup:move('Size-up',.83,6,.57,.74,[[0,.40,1.02,.36],[.18,.53,.13,.41],[.36,.53,.89,.34],[.50,.26,.13,.46],[.65,.48,.71,.40],[.78,-.04,.13,.51],[1,-.40,1.02,.36]],[[0,0,0,0,0,0,0],[.23,.35,0,-.22,.19,.08,.11],[.48,-.4,0,.17,.12,-.07,-.12],[.73,.4,0,-.2,.18,.1,.13],[1,0,0,0,0,0,0]],.86),
 escape:move('Escape dribble',.56,6,.32,0,[[0,.40,1.02,.36],[.23,.62,.58,.21],[.50,.65,.13,.05],[.77,.57,.75,.16],[1,.40,1.02,.36]],[[0,0,0,0,0,0,0],[.28,1.1,-.4,-.24,.13,.13,-.21],[.62,2.3,-1.1,-.32,.15,.19,-.3],[1,.5,0,0,0,0,0]])
};
export function movePhase(p){let m=MOVES[p.action];return m?clamp(1-p.actionT/m.duration,0,1):0;}
export function moveBody(p){let m=MOVES[p.action];if(!m)return [0,0,0,0,0,0];let v=sample(m.body,movePhase(p)),h=p.moveHand||p.hand;return [v[0]*h,v[1],v[2]*h,v[3],v[4]*h,v[5]*h];}
export function worldToLocal(p,x,z){let c=Math.cos(p.dir),s=Math.sin(p.dir),dx=x-p.x,dz=z-p.z;return [c*dx-s*dz,s*dx+c*dz];}
export function localToWorld(p,x,z){let c=Math.cos(p.dir),s=Math.sin(p.dir);return [p.x+c*x+s*z,p.z-s*x+c*z];}
export function resetMotion(p){Object.assign(p,{gait:0,gaitSpeed:0,brake:0,slide:0,leanX:0,leanZ:0,moveHand:p.hand,moveFrom:null,buffer:'',bufferT:0,combo:0,comboT:0,exposure:0,dribblePhase:0,foot:[null,null],lastSkill:'',skillT:0,shootQueued:false,gatherLift:0,gatherDunk:false});}
export function heldBall(p){let m=MOVES[p.action],q=movePhase(p),h=p.moveHand||p.hand;if(p.charging)return [.13*p.hand,1.32+.77*clamp(p.charge/.72,0,1)+(p.gatherLift||0)+(p.gatherDunk?.18*clamp((p.charge-.42)/.30,0,1):0),p.gatherDunk?.45:.37];if(m){let v=sample(m.ball,q);v[0]*=h;let from=p.moveFrom;if(from&&q<.16){let t=smooth(q/.16);v=v.map((x,i)=>mix(from[i],x,t));}if(q>.88){let t=smooth((q-.88)/.12);let b=normalBall(p);v=v.map((x,i)=>mix(x,b[i],t));}return v;}return normalBall(p);}
function normalBall(p){let speed=Math.hypot(p.vx,p.vz),q=((p.dribblePhase%1)+1)%1,t=2*Math.min(q,1-q),peak=.97+Math.min(.11,speed*.020)-(p.slide||0)*.10;let y=.12+peak*(1-t*t);return [p.hand*(.39+speed*.014),y,.32+Math.min(.20,speed*.036)];}
const angleDelta=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
const flatDistance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export function gaitUpdate(p,dt){
 let speed=Math.hypot(p.vx,p.vz),prior=p.gaitSpeed||0,stance=p.prev?.stance&&!p.prev?.sprint?1:0;
 let filter=1-Math.exp(-dt*12);p.brake=mix(p.brake||0,clamp((prior-speed)/Math.max(dt,.001)*.027,0,.24),filter);
 p.gaitSpeed=speed;p.slide=mix(p.slide||0,stance,filter);
 const running=clamp((speed-1.6)/3.9,0,1),cycleLength=.82+1.43*running,period=clamp(cycleLength/Math.max(.7,speed),.35,.90),contact=mix(.63,.45,running),swingDuration=clamp(period*(1-contact),.14,.36);
 p.gait=(p.gait+speed*dt/cycleLength)%1;
 p.dribblePhase=(p.dribblePhase+dt*(1.55+speed*.16))%1;
 const feet=p.foot,walking=speed>.12,halfWidth=.155+(p.slide||0)*.10;
 for(let i=0;i<2;i++){
  const side=i?1:-1,q=(p.gait+i*.5)%1,base=localToWorld(p,side*halfWidth,0);
  let f=feet[i];if(!f){feet[i]={x:base[0],z:base[1],y:0,stance:true,yaw:p.dir,swing:0,duration:swingDuration,from:base,fromYaw:p.dir};continue;}
  const reach=flatDistance([f.x,f.z],base),yawError=Math.abs(angleDelta(f.yaw??p.dir,p.dir));
  if(f.stance&&((walking&&(q>=contact||reach>.54))||(!walking&&(reach>.13||yawError>1.0)))){
   // Slow walking and pivoting always leave one supporting foot on the floor.
   if(speed>3.4||feet[1-i]?.stance!==false){f.stance=false;f.swing=0;f.duration=walking?swingDuration:.23;f.from=[f.x,f.z];f.fromYaw=f.yaw??p.dir;}
  }
  if(!f.stance){
   f.swing=Math.min(f.duration,(f.swing||0)+dt);const u=clamp(f.swing/f.duration,0,1),remaining=f.duration-f.swing;
   // Aim ahead of the centre of mass by half a stance, not an instantaneous offset.
   let lead=walking?Math.min(.36,period*contact*.48):0,dx=p.vx*(remaining+lead),dz=p.vz*(remaining+lead),limit=walking?.46+speed*remaining:.0,l=Math.hypot(dx,dz);if(l>limit&&l>0){dx*=limit/l;dz*=limit/l;}
   let target=[base[0]+dx,base[1]+dz];const blend=smooth(u);
   f.x=mix(f.from[0],target[0],blend);f.z=mix(f.from[1],target[1],blend);f.y=Math.sin(PI*u)*(.085+.135*running)*(1-(p.slide||0)*.45);
   f.yaw=f.fromYaw+angleDelta(f.fromYaw,p.dir)*blend;
   if(u>=1){f.stance=true;f.y=0;f.swing=0;}
  }else f.y=0;
 }
}
export function blendMotion(out,next,k){
 for(const c of ['gaitSpeed','brake','slide','leanX','leanZ','gatherLift'])out[c]=mix(out[c]||0,next[c]||0,k);
 for(const c of ['gait','dribblePhase']){let a=out[c]||0,b=next[c]||0,d=((b-a+1.5)%1)-.5;out[c]=(a+d*k+1)%1;}
 out.foot=next.foot?.map((b,i)=>{let a=out.foot?.[i];if(!b)return null;if(!a)return {...b};return {...b,x:mix(a.x,b.x,k),z:mix(a.z,b.z,k),y:mix(a.y,b.y,k),yaw:(a.yaw??next.dir)+angleDelta(a.yaw??next.dir,b.yaw??next.dir)*k};})||[null,null];
}
// Shared procedural pose. Feet are anchored in world coordinates during stance; joints use two-segment IK.
function knee(a,b,l1,l2,hint){let d=b.map((v,i)=>v-a[i]),len=Math.hypot(...d)||.001,n=d.map(x=>x/len),l=clamp(len,.04,l1+l2-.001),along=(l1*l1-l2*l2+l*l)/(2*l),height=Math.sqrt(Math.max(0,l1*l1-along*along));let pr=hint.reduce((s,v,i)=>s+v*n[i],0),v=hint.map((x,i)=>x-pr*n[i]),vl=Math.hypot(...v)||1;return a.map((x,i)=>x+n[i]*along+v[i]/vl*height);}
export function poseFor(p,ball){let speed=Math.hypot(p.vx,p.vz),[,,yaw,crouch,sideLean,reach]=moveBody(p),q=movePhase(p),jump=p.charging?(p.gatherLift||0):p.jump>0?Math.sin(PI*clamp(p.jump/(p.jumpDur||.58),0,1))*(p.jumpHeight||.55):0;let hip=.91-crouch-(p.slide||0)*.115-(p.brake||0)*.20+Math.min(.025,speed*.006)*Math.sin(p.gait*PI*4);let [vx,vz]=worldToLocal(p,p.x+p.vx,p.z+p.vz);if(!jump){for(let i=0;i<2;i++){let f=p.foot?.[i];if(f){let [fx,fz]=worldToLocal(p,f.x,f.z),reach=Math.min(.79,Math.hypot(fx-(i?1:-1)*.14,fz));hip=Math.min(hip,.10+(f.y||0)+Math.sqrt(.937**2-reach**2));}}}hip=Math.max(.56,hip);let leanX=(p.leanX||0)*.75+sideLean+clamp(vx*.021,-.11,.11),leanZ=(p.leanZ||0)*.80+clamp(vz*.028,-.12,.15)-(p.brake||0)*.18;let cy=Math.cos(yaw),sy=Math.sin(yaw),rotate=v=>[v[0]*cy+v[2]*sy,v[1],-v[0]*sy+v[2]*cy];let points={pelvis:[0,hip,0],chest:[leanX*.38,hip+.52,leanZ*.44],neck:[leanX*.53,hip+.72,leanZ*.65],head:[leanX*.60,hip+.92,leanZ*.70]};let ballLocal=ball?.owner===p.id?worldToLocal(p,ball.x,ball.z):null;let shoot=['shoot','pullup','fadeaway','stepShot','hop','floater','layup','reverse','finger','contactLayup','dunk','twoDunk','windmill','tomahawk','reverseDunk','contactDunk'].includes(p.action);let t=1-(p.actionT||0)/(p.actionDur||.65);for(let i=0;i<2;i++){let side=i?1:-1,tag=i?'R':'L',f=p.foot?.[i],local=f?worldToLocal(p,f.x,f.z):[side*.16,0];let swing=Math.sin(PI*clamp(q,0,1));let foot=[local[0],.10+(f?.y||0),local[1]];if(MOVES[p.action]){foot[0]+=side*crouch*.40;foot[2]+=reach*side*swing;foot[1]+=.11*Math.abs(reach)*swing;}if(jump>0){foot[0]=side*(p.action==='hop'?.30:.18);foot[2]=side*(p.action==='reverse'||p.action==='reverseDunk'?-.31:p.action==='finger'||p.action==='floater'?.26:shoot?.16:.09);foot[1]=.1+Math.sin(PI*clamp(t,0,1))*(p.action==='tomahawk'?.24:.13);}let h=rotate([side*.14,hip,0]);let leg=foot.map((v,k)=>v-h[k]),len=Math.hypot(...leg);if(len>.948){foot=h.map((v,k)=>v+leg[k]*.948/len);}let sh=rotate([points.chest[0]+side*.275,hip+.59,points.chest[2]]);let armSwing=Math.sin(p.gait*PI*2+i*PI)*Math.min(.34,speed*.08),armBend=clamp(speed/4,0,1);let hand=[side*(.29+.045*armBend),hip+.03+.18*armBend+.12*armBend*Math.max(0,armSwing/.34),.09+armSwing];if(ballLocal){let v=heldBall(p),active=v[0]*side>=0;if(active||p.charging||p.action==='fake'){let y=ball.y;hand=[active?ballLocal[0]:ballLocal[0]+side*.15,Math.max(hip-.33,y+.13)-jump,ballLocal[1]-.02];if(p.charging||p.action==='fake')hand=[ballLocal[0]+side*.10,y+.05-jump,ballLocal[1]-.04];}}else if(shoot){let a=clamp(t,0,1),lift=(1-a)*.74+.34*Math.sin(PI*a);let dunk=p.action.toLowerCase().includes('dunk');let rev=p.action.toLowerCase().includes('reverse');let armX=side*(p.action==='windmill'?(.15+.40*Math.sin(a*PI*2)):.19);hand=[armX,hip+.48+lift*(dunk?.79:.65),rev?-.18:.32+(p.action==='tomahawk'?-.45*Math.cos(a*PI):0)];if(p.action==='fadeaway')hand[2]-=.25*Math.sin(a*PI);if(p.action==='floater'||p.action==='finger'){hand[2]+=.26;hand[1]-=.15;}if(p.action==='contactLayup'||p.action==='contactDunk')hand[0]+=side*.12;if(p.action==='stepShot')hand[2]-=.15;if((dunk&&p.action!=='twoDunk'||['reverse','finger','floater','contactLayup'].includes(p.action))&&side!==p.hand)hand=[side*.42,hip+.15,.05];}else if(['pass','bouncePass','lobPass'].includes(p.action)){let phase=clamp(1-p.actionT/(p.actionDur||.38),0,1),reach=Math.sin(PI*phase);hand=[side*.19,hip+(p.action==='lobPass'?.64:p.action==='bouncePass'?.18:.40),.31+.35*reach];}else if(p.action==='block'){hand=[side*.24,hip+1.18,.20];}else if(p.action==='steal'){hand=side===p.hand?[side*.30,hip+.35,.63]:[side*.48,hip+.17,.15];}else if(p.prev?.stance){hand=[side*.58,hip+.24,.24];}let dx=hand.map((v,j)=>v-sh[j]),d=Math.hypot(...dx);if(d>.67)hand=sh.map((v,j)=>v+dx[j]*.67/d);points['hip'+tag]=h;points['knee'+tag]=knee(h,foot,.48,.47,rotate([0,0,1]));points['ankle'+tag]=foot;points['shoulder'+tag]=sh;points['elbow'+tag]=knee(sh,hand,.34,.34,[side*.6,-.65,-.25]);points['hand'+tag]=hand;}for(let r of ['pelvis','chest','neck','head'])points[r]=rotate(points[r]);return {points,jump,yaw};}
