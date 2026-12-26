import * as THREE from 'three';
import { CITY } from '../../../shared/city.ts';

/**
 * The city as a snow globe on a table. Nothing in the city is moved: the scene renders as usual, then this pass keeps the
 * pixels that lie inside a sphere and draws the glass, the turned base and a dark room around them.
 *
 * Lengths in the shader are in radii of the globe, with its centre at the origin. FLOOR is where the ground cuts the sphere.
 *
 * From Living Paris by John Kouto (https://github.com/CousinCombey/living-paris, MIT).
 */
const FLOOR = -0.5, FLAKES = 5200, TRAIL = 900;

const FS = /* glsl */ `precision highp float; precision highp sampler2D;
uniform sampler2D t,d,plate; uniform vec2 px; uniform mat4 ip; uniform vec3 eye; uniform float R,k,front,time,cone; uniform vec3 C; varying vec2 vUv;
const float FL=${FLOOR.toFixed(3)}, TB=-1.0;
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return vn(p)*.55+vn(p*2.1+7.)*.28+vn(p*4.3+3.)*.17;}
${'' /* lights a long way out of focus: flat discs, a little brighter at the edge, as a wide lens draws them */}
vec3 discs(vec2 q,float s,float seed,float dens){ vec2 g=q*s, c=floor(g); vec3 o=vec3(0.);
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 i=c+vec2(x,y); float a=h21(i+seed), b=h21(i*1.7+seed+9.); if(a>dens) continue;
    vec2 m=i+.5+(vec2(h21(i+seed+3.),h21(i+seed+5.))-.5)*.9; float r=.30+.32*b, l=length(g-m)/r; float e=smoothstep(1.,.80,l)*(.70+.30*smoothstep(.45,.85,l))*(.35+.9*h21(i+seed+17.));
    vec3 col=b<.66?vec3(1.,.60,.24):b<.80?vec3(1.,.17,.09):b<.86?vec3(.28,.80,.36):vec3(1.,.84,.58);
    o+=col*e*(.45+.55*sin(time*(.35+a*3.)+a*70.)*sin(time*.21+b*50.)+.35); }
  return o; }
vec2 way(vec3 v){ float a=atan(v.x,-v.z)-front; return vec2(mod(a+3.14159,6.28318)-3.14159,asin(clamp(v.y,-1.,1.))); }
${'' /* the room without its small lights, for surfaces they would only make sparkle */}
vec3 dim(vec3 v){ vec2 q=way(v); vec3 c=mix(vec3(.0050,.0030,.0034),vec3(.012,.0065,.0060),smoothstep(-.5,.3,q.y)); return c+vec3(.105,.038,.013)*exp(-dot((q-vec2(-.42,-.24))*vec2(2.2,3.),(q-vec2(-.42,-.24))*vec2(2.2,3.)))+vec3(.085,.050,.026)*exp(-dot((q-vec2(.3,.0))*vec2(3.,3.),(q-vec2(.3,.0))*vec2(3.,3.))); }
vec3 room(vec3 v){ vec2 q=way(v); float a=q.x;
  vec3 c=mix(vec3(.0050,.0030,.0034),vec3(.012,.0065,.0060),smoothstep(-.5,.3,q.y)); 
  c+=vec3(.105,.038,.013)*exp(-dot((q-vec2(-.42,-.24))*vec2(3.2,4.6),(q-vec2(-.42,-.24))*vec2(3.2,4.6)))*(.85+.15*sin(time*2.3)*sin(time*3.7+1.));
  ${'' /* the tree, to the right, and a string of lights across the rest */}
  vec2 p=q-vec2(.235,.13); float w=-p.y*.42, in_=smoothstep(.02,-.02,abs(p.x)-w)*step(p.y,0.); c=mix(c,vec3(.0030,.0075,.0050),in_*.85);
  c+=discs(q,46.,1.,.50)*in_*.42+discs(q+.3,30.,4.,.26)*in_*.22;
  float str=exp(-pow((q.y+.075-.05*cos(a*7.))*26.,2.)); c+=discs(q,34.,8.,.60)*str*.26*(1.-in_); c+=discs(q,15.,12.,.12)*.016;
  return c; }
float rbox(vec2 p,vec2 b,float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float body(float y){ return .905+.115*pow(smoothstep(-.60,-.90,y),1.6); }
${'' /* x: distance; y: 1 wood, 2 brass, 3 snow */}
vec2 map(vec3 p){ float r=length(p.xz); vec2 o=vec2(max((r-body(p.y))*.9,max(p.y+.555,-.90-p.y)),1.);
  float f=rbox(vec2(r,p.y+.95),vec2(1.075,.05),.028); if(f<o.x) o=vec2(f,1.);
  float b=min(rbox(vec2(r-.892,p.y+.525),vec2(.033,.036),.03),rbox(vec2(r,p.y+.893),vec2(1.035,.013),.012)); if(b<o.x) o=vec2(b,2.);
  float a=atan(p.x,p.z); float n=.5*sin(a*9.+1.)+.3*sin(a*23.)+.2*sin(a*41.+2.); 
  float s=length(vec2((r-.86)*.55,p.y-FL+.018))-(.050+.010*n); s=max(s*.8,length(p)-.988); if(s<o.x) o=vec2(s,3.); return o; }
vec3 nrm(vec3 p){ vec2 e=vec2(.004,0.); float c=map(p).x; return normalize(vec3(map(p+e.xyy).x,map(p+e.yxy).x,map(p+e.yyx).x)-c); }
vec3 solid(vec3 p,vec3 v,float m){ vec3 N=nrm(p), Rf=reflect(v,N), L=normalize(vec3(sin(front-2.2),1.1,-cos(front-2.2))); float dif=max(dot(N,L),0.), fr=pow(1.-max(dot(N,-v),0.),5.);
  float ao=smoothstep(TB-.02,TB+.16,p.y)*.75+.25; vec3 key=vec3(1.,.76,.54)*.62, glow=vec3(.30,.40,.62)*.30*max(N.y,0.);
  if(m>2.5){ float q=.86+.14*vn(p.xz*70.); return vec3(.86,.91,1.)*q*(vec3(.13,.17,.27)+key*.30*dif+vec3(.55,.36,.16)*.16*max(0.,dot(N,normalize(-p*vec3(1.,.2,1.))))); }
  if(m>1.5){ vec3 e=dim(Rf)*6.+vec3(.045,.036,.028)+key*pow(max(dot(Rf,L),0.),24.)*1.1+key*pow(max(dot(Rf,L),0.),4.)*.35; return vec3(1.,.72,.38)*e*ao*.62; }
  float a=atan(p.x,-p.z)-front-3.14159; a=mod(a+3.14159,6.28318)-3.14159; vec2 g=vec2(a*2.2,p.y*26.+vn(vec2(a*5.,p.y*7.))*2.4); float gr=fbm(g)*.7+vn(vec2(a*9.,p.y*160.))*.3; vec3 w=mix(vec3(.040,.017,.010),vec3(.120,.054,.028),gr);
  vec3 c=w*(vec3(.16,.13,.12)+key*dif*1.25+glow)*ao; c+=(dim(Rf)*1.1+key*pow(max(dot(Rf,L),0.),60.)*1.3)*(.045+.6*fr)*ao;
  ${'' /* the brass plate, facing whoever looks */}
  vec2 u=vec2(-a*.95,p.y+.715)/vec2(.40,.088); float e=max(abs(u.x),abs(u.y)); vec2 q=abs(u)*vec2(.40,.088); float pl=rbox(q,vec2(.40,.088),.016);
  if(pl<0.){ float tx=texture2D(plate,u*.5+.5).r; float br=.72+.28*vn(vec2(p.y*420.,a*3.)); vec3 b=vec3(1.,.70,.34)*(dim(Rf)*3.+key*(.30*dif+.09)+vec3(.030,.024,.017))*br; b*=mix(1.,.14,tx); b*=1.+.9*smoothstep(-.010,-.004,pl)*(1.-smoothstep(-.004,0.,pl)); c=b; } else c*=smoothstep(-.004,.012,pl)*.5+.5;
  return c; }
vec3 table(vec3 p,vec3 v,float dist){ float r=length(p.xz); vec3 f=vec3(sin(front),0.,-cos(front)), s=vec3(cos(front),0.,sin(front)); vec2 q=vec2(dot(p,s),dot(p,f));
  float far=smoothstep(1.,6.,abs(q.y)); vec2 g=vec2(q.x*.7+3.,q.y*9.); g.y+=vn(g*vec2(1.2,.35))*1.6; float gr=mix(fbm(g*vec2(1.,1.7))*.7+vn(vec2(q.x*3.,q.y*85.))*.3,.45,far);
  vec3 w=mix(vec3(.022,.011,.0075),vec3(.070,.036,.021),gr); float seam=smoothstep(.0,.012,abs(fract(q.y*.72+.21)-.5)*2.-.0)*.7+.3; w*=mix(seam,1.,far);
  float ao=smoothstep(1.00,1.55,r)*.8+.2; float sh=1.-.62*smoothstep(1.25,.7,length(q-vec2(1.05,.35))); vec3 key=vec3(1.,.70,.44)*.62*exp(-dot(q*vec2(.16,.13),q*vec2(.16,.13)));
  vec3 c=w*(key*sh+vec3(.05,.04,.04)+vec3(.35,.48,.80)*.34/(1.+r*r*.55))*ao;
  ${'' /* varnish: the room and the lit globe, mirrored and smeared */}
  vec3 rv=reflect(v,vec3(0.,1.,0.)); rv=normalize(rv+vec3(0.,.02,0.)*(gr-.5)); float fr=.04+.55*pow(1.-max(rv.y,0.),6.); float b=length(p-rv*dot(p,rv)); float hit=step(0.,-dot(p,rv)); vec3 at_=p-rv*dot(p,rv);
  vec3 refl=room(rv)*smoothstep(1.10,1.35,mix(9.,b,hit)); refl+=hit*smoothstep(1.02,.80,b)*mix(vec3(.60,.36,.15),vec3(.10,.15,.30),smoothstep(-.4,.5,at_.y))*.55; c+=refl*fr*(.7+.5*gr)*ao; return c; }
void main(){ float wk=smoothstep(.45,1.,k); /* the base comes last, once the streets under it have gone */
  vec4 a=ip*vec4(vUv*2.-1.,1.,1.); vec3 v=normalize(a.xyz/a.w-eye), o=(eye-C)/R; vec4 sc=texture2D(t,vUv); float z=texture2D(d,vUv).r; vec4 w=ip*vec4(vUv*2.-1.,z*2.-1.,1.); vec3 P=(w.xyz/w.w-C)/R; float ts=length(P-o);
  float b=dot(o,v), c0=dot(o,o)-1., h=b*b-c0, q0=length(o-v*b), aa=cone*max(-b,0.)*1.2+1e-5; bool in0=c0<0.;
  ${'' /* behind everything: the table, then the room */}
  float ball=in0?1.:smoothstep(1.+aa,1.-aa,q0)*step(0.,-b); vec3 bg=sc.rgb;
  if(ball<1.){ float tt=(TB-o.y)/v.y; vec3 tp=o+v*tt; vec2 tq=vec2(dot(tp,vec3(cos(front),0.,sin(front))),dot(tp,vec3(sin(front),0.,-cos(front)))); float edge=v.y<0.?smoothstep(5.4,4.6,tq.y):0.;
  vec3 far_=edge<1.?room(v):vec3(0.); if(edge>0.) far_=mix(far_,table(tp,v,tt),edge); bg=mix(sc.rgb,far_,k); }
  ${'' /* the base and the snow heaped at its rim */}
  float tb=1e9,m=0.,cov=0.; if(wk>0.){ float rr=1.12, A=dot(v.xz,v.xz), B=dot(o.xz,v.xz), D=B*B-A*(dot(o.xz,o.xz)-rr*rr); if(D>0.){ D=sqrt(D); float t0=max((-B-D)/A,0.), t1=(-B+D)/A, y0=(-.40-o.y)/v.y, y1=(TB-o.y)/v.y; t0=max(t0,min(y0,y1)); t1=min(t1,max(y0,y1));
    float s=t0, best=1e9; for(int i=0;i<72;i++){ if(s>t1) break; vec2 q=map(o+v*s); float e=q.x/(s*cone); if(e<best){ best=e; tb=s; m=q.y; } if(q.x<s*cone*.35) break; s+=max(q.x*.86,s*cone*.3); }
    cov=smoothstep(1.1,.2,best); } }
  vec3 col=bg; float keep=1.-k; if(m<2.5&&ts<tb&&length(P)<1.) cov=0.; /* the city hides the top of its own base */ vec3 sol=cov>0.?solid(o+v*tb,v,m):vec3(0.);
  if(ball>0.){ float hh=sqrt(max(h,0.)), te=in0?0.:-b-hh, tx=-b+hh; vec3 E=o+v*te, N=normalize(E);
    ${'' /* a ball of water turns the room upside down */}
    vec3 rf=in0?v:refract(v,N,.752), X=E+rf*(-2.*dot(E,rf)); vec3 out_=in0?v:refract(rf,-normalize(X),1.33); if(dot(out_,out_)<.1) out_=reflect(rf,-normalize(X));
    float inside=smoothstep(1.002,.992,length(P))*step(te-.004,ts), lens=smoothstep(.35,.9,q0)*smoothstep(1.,.90,q0); vec3 beh=dim(out_)*.16; if(inside<1.&&lens>0.&&!in0) beh=mix(beh,room(out_)*.22,lens); beh=mix(sc.rgb,beh+vec3(.004,.008,.018),k);
    vec3 g=mix(beh,sc.rgb*mix(1.,1.75,k),inside); /* the glass gathers light: the little city reads brighter than its room */ float kp=max(inside,1.-k);
    ${'' /* outside houses that stand between the lens and the glass */}
    if(ts<te-.004) { g=mix(sc.rgb,vec3(.10,.13,.20),k); kp=1.-k; }
    float chord=(inside>.5?min(ts,tx):tx)-te; vec3 mid=o+v*(te+chord*.5); g+=k*(vec3(.016,.034,.082)*chord*.20*(1.-.75*mid.y)+vec3(.30,.17,.06)*.022*chord*exp(-dot(mid.xz,mid.xz)*3.));
    if(m>.5&&m<2.5&&cov>0.&&!in0){ vec3 q=o+v*tb; if(q.y>-.57&&length(q.xz)<.87) { m=3.; sol=solid(q,v,3.); } } /* ground the lens cannot see is under the snow */
    if(cov>0.&&m>2.5&&(tb<ts||inside<.5)){ g=mix(g,sol,cov*wk); kp*=1.-cov*wk; }
    if(!in0){ float nv=max(dot(N,-v),0.), F=.03+.97*pow(1.-nv,5.); vec3 rd=reflect(v,N), rl=dim(rd); if(q0<.92) rl=mix(room(rd),rl,smoothstep(.70,.92,q0)); vec3 rt_=normalize(cross(v,vec3(0.,1.,0.))), up=cross(rt_,v); vec2 n2=vec2(dot(N,rt_),dot(N,up)); float ra=length(n2), an=atan(n2.y,n2.x);
      float win=smoothstep(.735,.765,ra)*smoothstep(.875,.845,ra)*smoothstep(.46,.40,abs(an-2.30))*smoothstep(.012,.022,abs(an-2.30+.02)); float low=smoothstep(.90,.93,ra)*smoothstep(.975,.95,ra)*smoothstep(.75,.1,abs(an+.72));
      float gl=smoothstep(1.,1.7,length(o)); g=mix(g,rl*2.+vec3(.022,.030,.05),min(F*1.05,.85)*gl); g+=gl*k*(vec3(1.,.90,.76)*win*.20*(.55+.45*smoothstep(1.9,2.7,an))+vec3(1.,.62,.34)*low*.20); g*=1.-.38*gl*k*smoothstep(.93,1.,ra)*smoothstep(1.,.985,ra); }
    col=mix(col,g,ball); keep=mix(keep,kp,ball); }
  if(cov>0.&&m<2.5){ col=mix(col,sol,cov*wk); keep=mix(keep,1.-wk,cov); }
  gl_FragColor=vec4(col,keep); }`;

/** Points that test themselves against the scene's depth, because by now its depth buffer is a texture. */
const POINT_FS = `precision highp float; precision highp sampler2D; uniform sampler2D d; uniform vec2 px; uniform float useD; varying vec4 vC; void main(){ vec2 p=gl_PointCoord*2.-1.; float l=dot(p,p); if(l>1.||(useD>.5&&gl_FragCoord.z>texture2D(d,gl_FragCoord.xy*px).r)) discard; gl_FragColor=vec4(vC.rgb,vC.a*smoothstep(1.,.15,l)); }`;

export class Globe {
  /** how much of the room has replaced the world outside the glass, 0 to 1; at 0 the pass does not run */
  k = 0; centre = new THREE.Vector3(); radius = 700; /** compass bearing the finished shot looks toward, degrees */ az = 0;
  /** how hard it was last shaken; it settles by itself */
  shake = 0; private phase = 0; private fallen = 0;
  readonly trail: THREE.Points; readonly trailMat: THREE.ShaderMaterial; private after = new THREE.Scene(); private flakeMat: THREE.ShaderMaterial; private out: THREE.WebGLRenderTarget | null = null; readonly mat: THREE.ShaderMaterial;
  constructor() {
    this.mat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: FS, depthTest: false, depthWrite: false, toneMapped: false, uniforms: Object.fromEntries(Object.entries({ t: null, d: null, plate: plate(), px: new THREE.Vector2(), ip: new THREE.Matrix4(), eye: new THREE.Vector3(), R: 1, C: this.centre, k: 0, front: 0, time: 0, cone: 0.001 }).map(([k, v]) => [k, { value: v }])) });
    const seed = new Float32Array(FLAKES * 4).map(() => Math.random()), g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(FLAKES * 3), 3)).setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    const common = { transparent: true, depthWrite: false, fragmentShader: POINT_FS };
    this.flakeMat = new THREE.ShaderMaterial({ ...common, depthTest: false, uniforms: { d: { value: null }, px: { value: new THREE.Vector2() }, useD: { value: 1 }, C: { value: this.centre }, R: { value: 1 }, k: { value: 0 }, ph: { value: 0 }, fl: { value: 0 }, sh: { value: 0 }, scale: { value: 1 } },
      vertexShader: `attribute vec4 seed; uniform vec3 C; uniform float R,k,ph,fl,sh,scale; varying vec4 vC; void main(){ float top=.93, y=fract(seed.y-fl*(.6+.8*seed.w)); y=mix(${(FLOOR + 0.02).toFixed(2)},top,y);
        y+=sh*.10*sin(ph*3.+seed.w*40.); float lim=sqrt(max(0.,.94-y*y)), r=lim*sqrt(seed.x), a=seed.z*6.2832+ph*(1.5-.9*seed.x)*(.7+.6*seed.w); r+=.03*sin(ph*2.+seed.w*30.); r=min(r,lim);
        vec4 w=vec4(C+R*vec3(cos(a)*r,y,sin(a)*r),1.); vec4 mv=viewMatrix*w; gl_Position=projectionMatrix*mv; float s=R*(.0045+.0065*seed.w*seed.w)*scale/max(-mv.z,1.); gl_PointSize=clamp(s,1.4,26.); float near=smoothstep(R*.12,R*.5,-mv.z);
        vC=vec4(vec3(.62,.70,.88)*(.55+.6*seed.w),.85*k*near*min(1.,s/1.4+.25)); }` });
    const f = new THREE.Points(g, this.flakeMat); f.frustumCulled = false; this.after.add(f);
    this.trailMat = new THREE.ShaderMaterial({ ...common, blending: THREE.AdditiveBlending, uniforms: { d: { value: null }, px: { value: new THREE.Vector2() }, useD: { value: 0 }, scale: { value: 1 } }, vertexShader: 'attribute vec2 info; uniform float scale; varying vec4 vC; void main(){ vec4 mv=viewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; float s=info.x*scale/max(-mv.z,1.); gl_PointSize=clamp(s,1.5,40.); vC=vec4(vec3(1.,.66,.26)*3.2*info.y,min(1.,s/1.5)); }' });
    this.trail = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 3), 3)).setAttribute('info', new THREE.BufferAttribute(new Float32Array(TRAIL * 2), 2)), this.trailMat); this.trail.frustumCulled = false; this.trail.renderOrder = 80; this.trail.visible = false;
  }
  /** Put the ground at `y` metres under the globe's floor. */
  place(x: number, y: number, z: number, r: number, az: number) { this.radius = r; this.az = az; this.centre.set(x, y - FLOOR * r, z); }
  /** Camera distance that frames the globe and its base, whatever the shape of the window. */
  fit(cam: THREE.PerspectiveCamera, radius = this.radius) { const th = Math.tan((cam.fov * Math.PI) / 360); return radius * Math.max(1.46 / th, 1.24 / (th * cam.aspect)); }
  tick(dt: number) { this.shake *= Math.exp(-dt * 0.45); this.phase += dt * (0.10 + 1.5 * this.shake); this.fallen += dt * (0.028 + 0.05 * this.shake); }
  /** The spark trail belongs to the scene until the glass is there, and is drawn after it from then on, or the room would paint over it. */
  private adopt(scene: THREE.Scene) { const on = this.k > 0, home = on ? this.after : scene; if (this.trail.parent !== home) home.add(this.trail); this.trailMat.uniforms.useD.value = on ? 1 : 0; this.trailMat.depthTest = !on; }
  prepare(scene: THREE.Scene, h: number, cam: THREE.PerspectiveCamera) { this.adopt(scene); const s = h / (2 * Math.tan((cam.fov * Math.PI) / 360)); this.trailMat.uniforms.scale.value = this.flakeMat.uniforms.scale.value = s; }
  /** With the room all around, only the part of the picture the ball covers needs the city drawn: x, y, width and height in pixels. */
  window(cam: THREE.PerspectiveCamera, w: number, h: number): [number, number, number, number] | null {
    if (this.k < 1) return null; const v = this.centre.clone().applyMatrix4(cam.matrixWorldInverse), d = Math.hypot(v.x, v.y, v.z); if (d < this.radius * 1.5) return null;
    const f = h / (2 * Math.tan((cam.fov * Math.PI) / 360)), r = (this.radius / Math.sqrt(d * d - this.radius ** 2)) * f * 1.06 + 4, x = w / 2 + (v.x / -v.z) * f, y = h / 2 + (v.y / -v.z) * f, x0 = Math.max(0, Math.floor(x - r)), y0 = Math.max(0, Math.floor(y - r));
    return [x0, y0, Math.min(w, Math.ceil(x + r)) - x0, Math.min(h, Math.ceil(y + r)) - y0];
  }
  draw(r: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget, cam: THREE.PerspectiveCamera, time: number, pass: (m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget) => void) {
    if (this.out?.width !== rt.width || this.out.height !== rt.height) { this.out?.dispose(); this.out = new THREE.WebGLRenderTarget(rt.width, rt.height, { type: THREE.HalfFloatType, depthBuffer: false }); }
    const u = this.mat.uniforms, D = rt.depthTexture; u.t.value = rt.texture; u.d.value = D; u.px.value.set(1 / rt.width, 1 / rt.height); u.ip.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse); u.eye.value.setFromMatrixPosition(cam.matrixWorld); u.R.value = this.radius; u.k.value = this.k; u.front.value = (this.az * Math.PI) / 180; u.time.value = time % 3600; u.cone.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / rt.height;
    pass(this.mat, this.out);
    for (const m of [this.flakeMat, this.trailMat]) { m.uniforms.d.value = D; m.uniforms.px.value.set(1 / rt.width, 1 / rt.height); } const f = this.flakeMat.uniforms; f.R.value = this.radius; f.k.value = this.k; f.ph.value = this.phase; f.fl.value = this.fallen; f.sh.value = this.shake;
    r.setRenderTarget(this.out); r.render(this.after, cam); return this.out;
  }
  /** Give the memory back when the film is over. */
  rest(scene: THREE.Scene) { this.k = 0; this.trail.visible = false; this.adopt(scene); this.out?.dispose(); this.out = null; }
}

/** The name on the brass plate. */
function plate() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 224; const g = c.getContext('2d')!; g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 224); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let s = 118; const font = () => `500 ${s}px "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif`; g.font = font(); while (g.measureText(CITY.title).width > 880 && s > 30) { s -= 4; g.font = font(); } g.fillText(CITY.title, 512, 118);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
