import * as THREE from 'three';
import { COMMON_FRAG, COMMON_VERT, U } from './env.ts';
import { CITY } from '../../../shared/city.ts';

const VERT = COMMON_VERT + /* glsl */ `
attribute vec4 pos4; attribute vec4 attr; attribute vec4 yr4; uniform float uYear; varying vec3 vW; varying vec3 vP; varying float vH; varying vec4 vA; varying vec2 vL; varying float vYr;
// yr4 holds the year a building was built, low byte then high; a tile without it reads as zero, which always shows
void main(){ vec4 w=modelMatrix*vec4(pos4.xyz,1.); vW=w.xyz; vP=pos4.xyz*2047.9375; vL=vP.xz; vH=pos4.w*4095.875; vA=floor(attr*255.+.5); gl_Position=projectionMatrix*viewMatrix*w;
  vYr=floor(yr4.x*255.+.5)+floor(yr4.y*255.+.5)*256.; if(vYr>uYear) gl_Position=vec4(2.,2.,2.,1.); }`;

// styles: 0 wood 1 brick 2 brownstone 3 stone 4 concrete 5 glass 6 industrial 7 civic 8 structure 9 modern
const FRAG = COMMON_FRAG + /* glsl */ `
varying vec3 vW; varying vec3 vP; varying float vH; varying vec4 vA; varying vec2 vL; varying float vYr; uniform float uMode,uMaskLo;
vec3 pick(vec3 a,vec3 b,vec3 c,vec3 d,float r){return r<.25?a:r<.5?b:r<.75?c:d;}
void main(){
  REFLCLIP
  if(uMode>1.5&&farMasked(vL,uMaskLo)) discard;
  vec3 N=normalize(cross(dFdx(vP),dFdy(vP))); vec3 V=normalize(cameraPosition-vW); if(dot(N,V)<0.) N=-N;
  int st=int(vA.x+.5); float r=floor(vA.y+.5)/255., H=floor(vA.z+.5); int tint=int(vA.w+.5); float r2=fract(r*7.31+.13), r3=fract(r*17.7+.41); float px=max(length(dFdx(vP)),length(dFdy(vP)));
  vec3 wall,roof; float fh=3.3, ww=2.6, wf=.46, wfh=.5; float glass=0.;
  if(st==0){ wall=pick(vec3(.72,.69,.60),vec3(.62,.64,.60),vec3(.76,.72,.65),vec3(.50,.55,.57),r); wall=mix(wall,pick(vec3(.62,.47,.36),vec3(.66,.60,.42),vec3(.44,.50,.43),vec3(.80,.79,.75),r2),step(.55,r3)); roof=pick(vec3(.30,.28,.27),vec3(.37,.33,.30),vec3(.34,.35,.36),vec3(.42,.34,.29),r2); fh=2.9; ww=2.9; wf=.3; wfh=.42; }
  else if(st==1){ wall=pick(vec3(.43,.235,.18),vec3(.50,.295,.225),vec3(.39,.225,.18),vec3(.54,.37,.29),r); roof=pick(vec3(.34,.32,.31),vec3(.46,.44,.42),vec3(.28,.27,.27),vec3(.52,.50,.47),r2); fh=3.2; ww=2.3; wf=.38; wfh=.52; }
  else if(st==2){ wall=pick(vec3(.40,.25,.20),vec3(.46,.30,.23),vec3(.52,.36,.28),vec3(.42,.22,.17),r); roof=pick(vec3(.30,.29,.29),vec3(.36,.36,.38),vec3(.41,.38,.35),vec3(.27,.26,.27),r2); fh=3.4; ww=2.2; wf=.42; wfh=.56; }
  else if(st==3){ wall=pick(vec3(.72,.67,.58),vec3(.66,.61,.53),vec3(.76,.72,.65),vec3(.60,.56,.50),r); roof=vec3(.48,.47,.45); fh=3.6; ww=2.4; wf=.42; wfh=.55; }
  else if(st==4){ wall=pick(vec3(.60,.58,.54),vec3(.66,.63,.57),vec3(.54,.53,.51),vec3(.58,.52,.46),r); roof=vec3(.50,.49,.47); fh=3.5; ww=2.2; wf=.62; wfh=.5; }
  else if(st==5){ wall=pick(vec3(.22,.30,.36),vec3(.28,.36,.40),vec3(.18,.24,.30),vec3(.34,.38,.40),r); roof=vec3(.42,.43,.44); fh=3.9; ww=1.6; wf=.88; wfh=.84; glass=1.; }
  else if(st==6){ wall=pick(vec3(.60,.59,.56),vec3(.52,.42,.35),vec3(.66,.64,.60),vec3(.48,.50,.52),r); roof=pick(vec3(.60,.60,.59),vec3(.70,.70,.69),vec3(.50,.50,.50),vec3(.44,.43,.42),r2); fh=4.6; ww=5.5; wf=.4; wfh=.28; }
  else if(st==7){ wall=pick(vec3(.70,.66,.58),vec3(.55,.31,.24),vec3(.64,.62,.58),vec3(.73,.70,.64),r); roof=pick(vec3(.40,.39,.38),vec3(.38,.46,.42),vec3(.45,.43,.41),vec3(.32,.33,.35),r2); fh=3.9; ww=3.; wf=.4; wfh=.56; }
  else if(st==8){ wall=vec3(.62,.60,.57); roof=vec3(.60,.585,.56); wf=0.; }
  else { wall=pick(vec3(.56,.55,.53),vec3(.64,.60,.55),vec3(.40,.38,.37),vec3(.58,.40,.31),r); roof=vec3(.52,.51,.49); fh=3.4; ww=2.1; wf=.6; wfh=.62; glass=.35; }
  if(tint==2){ wall=vec3(.13,.21,.30); fh=3.8; ww=1.5; wf=.97; wfh=.9; glass=1.; }
  if(tint==4){ wall=pick(vec3(.25,.27,.30),vec3(.29,.31,.33),vec3(.23,.25,.27),vec3(.27,.28,.29),r); roof=wall; wf=0.; } ${'' /* slate spire */}
  if(tint==9){ wall=vec3(.84,.84,.82); roof=vec3(.80,.80,.78); }
  wall=mix(vec3(dot(wall,vec3(.333))),wall,.92); wall*=.92+.18*r3;
  float up=N.y, spec=0.; vec3 alb; vec3 emit=vec3(0.); float ao=1.;
  #ifdef DUTCH_BRICK
  bool lowBrick=tint==0&&(st==1||st==2)&&H>4.5&&H<18.; bool plaster=false;
  if(lowBrick){
    // A soft street-scale bias plus the baked building seed: related colours next door without a repeating row.
    float district=noise(vW.xz*.011);
    // Each building period has its own brick, as Dutch streets show it: dark red before the war, yellow in the rebuilding
    // years, purple-brown in the seventies, orange-red and white render in the nineties, grey, buff and render since 2010.
    // The year comes from the BAG (0 where it is unknown); a few houses of each period are plastered or painted.
    float yr=vYr;
    vec3 brick=pick(vec3(.39,.205,.157),vec3(.50,.29,.206),vec3(.45,.27,.194),vec3(.62,.44,.29),r2);
    float render=0.;
    if(yr>1000.){
      if(yr<1920.){ brick=pick(vec3(.36,.19,.15),vec3(.44,.23,.17),vec3(.40,.24,.19),vec3(.49,.30,.22),r2); render=.14; }
      else if(yr<1946.){ brick=pick(vec3(.47,.24,.16),vec3(.53,.30,.20),vec3(.42,.22,.16),vec3(.56,.36,.25),r2); render=.06; }
      else if(yr<1971.){ brick=pick(vec3(.66,.55,.38),vec3(.60,.47,.32),vec3(.71,.62,.46),vec3(.52,.36,.26),r2); render=.08; }
      else if(yr<1991.){ brick=pick(vec3(.34,.22,.18),vec3(.40,.26,.21),vec3(.31,.21,.19),vec3(.45,.31,.24),r2); render=.04; }
      else if(yr<2011.){ brick=pick(vec3(.55,.30,.20),vec3(.62,.38,.25),vec3(.48,.28,.20),vec3(.68,.52,.38),r2); render=.22; }
      else { brick=pick(vec3(.42,.41,.40),vec3(.66,.60,.50),vec3(.30,.30,.31),vec3(.58,.44,.33),r2); render=.30; }
    }
    wall=mix(brick,vec3(.468,.287,.209),yr>1000.?.12:.40)*mix(.92,1.08,district);
    plaster=fract(r*53.7+.29)<render; if(plaster) wall=pick(vec3(.86,.85,.81),vec3(.80,.78,.72),vec3(.90,.89,.86),vec3(.74,.73,.70),r3);
    // Only on measured sloped faces. Real roof colours aren't supplied by the tiles.
    float red=(1.-smoothstep(.85,.96,up))*smoothstep(.57,.74,r3*.82+district*.18);
    roof=mix(roof*vec3(.86,.89,.94),mix(vec3(.39,.163,.098),vec3(.50,.239,.151),r2),red);
    ww=mix(2.15,2.85,r2); fh=mix(2.75,3.10,r3); wf=mix(.37,.53,r3); wfh=mix(.46,.59,r2);
  }
  #endif
  if(up>.32){ alb=roof*(.9+.2*r3); float pitched=1.-smoothstep(.93,.985,up); alb*=.94+.1*noise(vP.xz*.07+r);
    #ifdef DUTCH_BRICK
    if(lowBrick){
      if(pitched>.5&&px<.22){
        float slope=max(sqrt(max(0.,1.-up*up)),.2);
        float row=fract(vP.y/(.34*slope));
        alb*=1.-.085*(1.-smoothstep(.13,.35,row))*(1.-smoothstep(.07,.22,px));
      }
    } else
    #endif
    if(pitched>.5&&px<.5) alb*=.93+.09*step(.5,fract(vP.y*3.2));
    if(pitched<.5&&st!=0&&st!=8){ float g=h21(floor(vP.xz/5.)+r*91.); alb=mix(alb,alb*.72,step(.94,g)*smoothstep(3.,.8,px)); } ao=1.;
  } else {
    ${'' /* the facade tangent comes from a quantized bearing, so windows hold still however noisy the derivative normal is */}
    float th=floor(atan(N.x,-N.z)*162.97466+.5)/162.97466; vec2 tq=vec2(cos(th),sin(th)); float u=dot(vP.xz,tq); float v=vH; alb=wall;
    float win=0., lum=0., id=0.; float top=step(v,H-.5);
    #ifdef DUTCH_BRICK
    if(lowBrick&&!plaster&&px<.10){
      // A restrained running bond. Fade it before mortar joints become sub-pixel shimmer.
      float brickRow=v/.079, brickCol=u/.217+.5*mod(floor(brickRow),2.);
      float mortar=1.-smoothstep(.02,.13,min(fract(brickRow),fract(brickCol)));
      alb*=mix(1.,.945+.12*mortar,1.-smoothstep(.027,.10,px));
    }
    #endif
    if(wf>.01&&v>0.){
      float fu=u/ww, fv=v/fh; vec2 ce=floor(vec2(fu,fv)); vec2 fr=fract(vec2(fu,fv))-.5; float ax=px/ww, ay=px/fh; float lod=1.-smoothstep(.34,.95,max(ax,ay*.8)), lodF=1.-smoothstep(.5,1.25,ay);
      float dx=abs(fr.x), dy=abs(fr.y-.04);
      float wx=1.-smoothstep(wf*.5-ax*.5,wf*.5+ax*.5,dx), wy=1.-smoothstep(wfh*.5-ay*.5,wfh*.5+ay*.5,dy);
      if(st==5&&r2<.4) wx=1.; if(st==4&&r2>.6) wx=1.;
      ${'' /* too far to resolve windows, a facade still shows its floors as bands of glazing */}
      win=mix(mix(wf*wfh*.92,wy*wf*.96,lodF),wx*wy,lod)*top; id=h21(ce+vec2(r*311.,floor(th*20.)));
      vec3 gl=mix(vec3(.13,.15,.17),vec3(.26,.31,.35),r3); alb=mix(alb,mix(gl,wall*.55,glass*.35),win*(.86));
      #ifdef DUTCH_BRICK
      if(lowBrick&&px<.35){
        float frameX=1.-smoothstep(wf*.5+.027-ax*.5,wf*.5+.027+ax*.5,dx);
        float frameY=1.-smoothstep(wfh*.5+.018-ay*.5,wfh*.5+.018+ay*.5,dy);
        vec3 frame=pick(vec3(.59,.57,.51),vec3(.66,.62,.53),vec3(.25,.29,.26),vec3(.37,.34,.30),r2);
        alb=mix(alb,frame,max(0.,frameX*frameY-wx*wy)*top*(1.-smoothstep(.10,.35,px))*.72);
      }
      #endif
      if(st!=5&&px<.45&&lod>.5) alb*=1.-.18*smoothstep(wf*.5+.06,wf*.5,abs(fr.x))*smoothstep(wfh*.5+.02,wfh*.5+.10,-(fr.y-.04)+.02)*(1.-win);
      ${'' /* who is awake: homes peak in the evening, offices in the day with a sparse late floor */}
      float hr=uHour, home=smoothstep(16.,19.5,hr)*(1.-smoothstep(21.8,25.,hr))+(1.-smoothstep(0.,1.2,hr))*.28+smoothstep(5.2,7.,hr)*(1.-smoothstep(7.5,9.5,hr))*.6, off=smoothstep(6.,8.5,hr)*(1.-smoothstep(17.5,21.5,hr))+.11;
      bool office=H>42.||st==5||st==4||st==7||st==6; float occ=office?off*.56+.06:home*.42+.03; if(st==6) occ*=.35; if(st==3) occ*=.8;
      occ*=mix(.12,1.15,smoothstep(.12,.55,fract(r*29.3))); ${'' /* some buildings are simply dark tonight */}
      float fl=h21(vec2(ce.y,r*97.)); float oc=office?occ*(.25+1.15*step(.45,fl)*fl)*(.45+.75*r3):occ*(.5+r3); float on=step(id,oc); float flick=h21(ce+r*13.);
      vec3 lc=office?mix(vec3(1.,.83,.60),vec3(.80,.89,1.),step(.62,h21(vec2(ce.y*.37,r*71.)))*.85):mix(vec3(1.,.58,.26),vec3(1.,.77,.50),flick); if(flick>.965&&!office) lc=vec3(.45,.6,1.);
      float blk=h21(floor(vec2(u/11.,v/(fh*3.)))+r*53.); float Lf=office?step(h21(vec2(ce.y,r*191.)),oc*1.15)*(.3+.6*blk):oc*(.3+1.2*blk*blk);
      float L=mix(mix(oc*(.25+1.3*blk*blk),Lf,lodF),on*(.35+1.1*flick*flick),lod);
      #ifdef DUTCH_BRICK
      // At the distance where windows merge, let only some bays be lit. Soften the breaks to avoid aliasing.
      if(office){
        float bay=1.-smoothstep(.30,.46,abs(fract(u/13.+r2)-.5));
        float resolved=1.-smoothstep(2.5,6.5,px);
        float patches=mix(.24,1.,bay*step(.32,blk));
        L*=mix(.45,mix(.37,patches,resolved),1.-lod)*.78+.22;
      } else if(lowBrick) L*=.73;
      #endif
      lum=win*L*uLamps*(tint==2?.4:1.); emit+=lc*lum*(office?.95:1.05);
      float floorLine=smoothstep(.06,.0,abs(fract(fv)-.02))*lod; if(st==4||st==3||st==9) alb*=1.-.1*floorLine;
      ${'' /* ground-floor glow for shops */}
      if((st==1||st==3||st==9||st==5)&&v<4.&&r3>.45) emit+=vec3(1.,.78,.5)*uLamps*.3*smoothstep(.2,1.,v)*(h21(vec2(floor(u/7.),r*31.))>.45?1.:.1)*(1.-smoothstep(1.5,6.,px)*.6);
      spec=win*(.35+glass*.5);
    }
    if(st==0&&px<.25) alb*=.95+.07*step(.5,fract(v*4.));
    if(st==2&&v<1.4) alb*=.85; if(v>H-.7&&st!=0&&st!=8&&H>6.) alb*=1.1;
    ao=mix(.52,1.,smoothstep(-1.,9.,v)); if(glass>.5) ao=mix(ao,1.,.3);
  }
  if(tint==1&&H>40.&&up>.12&&up<.93&&vH>H*.72){ alb=vec3(.93,.66,.17); spec=.6; emit+=vec3(1.,.72,.28)*uLamps*.3; } ${'' /* only the curved dome is gilded */}
  if(tint==3&&vH>H*.6){ alb=vec3(.88,.87,.83); emit*=0.; spec=0.; }
  if(tint==5&&up<=.32) alb=mix(alb,vec3(.09,.23,.16),.85);
  ${'' /* a glass lantern on a tower top (set by a city's bake.json "models"): it lights up at dusk */}
  if(tint==7&&vH>H-6.5&&up<.93){ alb=vec3(.20,.25,.29); spec=.7; emit+=vec3(1.,.86,.62)*uLamps*.9*(.75+.25*noise(vP.xz*.3+uTime*.2)); }
  if(tint==6){ alb=vec3(.92,.92,.94); emit=mix(vec3(1.,.96,.92),vec3(1.,.12,.08),smoothstep(.22,.3,abs(vH/max(H,1.)-.55)))*uLamps*1.4; }
  if(st==8){ ao=.95; if(up>.93){ alb=mix(alb,vec3(.235,.235,.24),.72); emit+=vec3(1.,.72,.42)*uLamps*.12*(.6+.8*noise(vP.xz*.02)); } else emit+=vec3(1.,.8,.55)*uLamps*(tint==9?.09:.03); }
  if(uPlain>0.){ vec3 pc=up>.32?vec3(.80,.78,.73):vec3(.72,.70,.65); alb=mix(alb,pc,uPlain); spec*=1.-uPlain; }
  float sn=uSnow*smoothstep(.45,.8,up)*(st==8?.3:.94); alb=mix(alb,vec3(.88,.90,.94),sn); alb*=1.-.2*uWet*(1.-sn);
  vec3 c=lit(alb,N,vW,ao);
  if(spec>.01){ vec3 R=reflect(-V,N); float fr=.06+.82*pow(1.-max(dot(N,V),0.),4.); vec3 s=sky(vec3(R.x,max(R.y,.02),R.z)); float skyK=mix(.55,1.,smoothstep(-.1,.4,R.y)); s=mix(uGndCol*1.2,s,skyK);
    c=mix(c,s*(.75+.25*r3),spec*fr*(st==5?.95:.6)); c+=uSunCol*pow(max(dot(R,uSunDir),0.),90.)*spec*.55*(1.-uCloud); }
  c+=emit*1.15;
  ${'' /* aviation beacons on the tallest roofs */}
  if(H>120.&&vH>H-3.5&&up<.5) c+=vec3(1.,.05,.02)*uLamps*.22*(.35+.65*smoothstep(-.2,.8,sin(uTime*1.6+r*20.)));
  if(uXray>.01){ c=mix(c,c*.28+vec3(.012,.018,.026),uXray); }
  c=zone(c,vW,.92);
  gl_FragColor=vec4(fog(c,vW,cameraPosition),1.);
}`;
export function buildingMaterial(far: boolean) {
  return new THREE.ShaderMaterial({ defines: CITY.buildingFinish === 'dutch-brick' ? { DUTCH_BRICK: 1 } : {}, uniforms: { ...U, uMode: { value: far ? 2 : 0 }, uMaskLo: { value: 0 } }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide });
}

/** Depth-only material used by the shadow pass for static meshes. */
export const depthMaterial = new THREE.ShaderMaterial({
  uniforms: { uYear: U.uYear }, vertexShader: 'attribute vec4 pos4; attribute vec4 yr4; uniform float uYear; void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(pos4.xyz,1.); if(floor(yr4.x*255.+.5)+floor(yr4.y*255.+.5)*256.>uYear) gl_Position=vec4(2.,2.,2.,1.); }', fragmentShader: 'void main(){}', side: THREE.DoubleSide, colorWrite: false,
  polygonOffset: true, polygonOffsetFactor: 1.6, polygonOffsetUnits: 2,
});
