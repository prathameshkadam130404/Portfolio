// Artwork is authored in display space. Do the illustrated light mixing in that same space.
export const vertex = `
attribute vec3 pigment,detail,decal;
varying vec3 w,n,localP,pal,meta,stamp;
void main(){
  localP=position;meta=detail;pal=pigment;stamp=decal;
  vec4 at=modelMatrix*vec4(position,1.);
  n=mat3(modelMatrix)*normal;
  w=at.xyz;
  gl_Position=projectionMatrix*viewMatrix*at;
}`;
export const cast = `
void main(){gl_FragColor=vec4(1.);}`;
export const fragment = `
varying vec3 w,n,localP,pal,meta,stamp;
uniform mat4 sunMatrix;
uniform sampler2D artwork,brushes,depthPlate;
uniform float texel,clock;
uniform float response[14];
float hash(vec2 p){
 vec3 u=fract(p.xyx*.1031);
 u+=dot(u,u.yzx+33.33);
 return fract((u.x+u.y)*u.z);
}
float noise(vec2 p){
 vec2 f=fract(p),i=floor(p); f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float shadow(vec3 p,float slope){
 vec3 uv=(sunMatrix*vec4(p,1.)).xyz*.5+.5;
 if(any(greaterThan(abs(uv.xy-.5),vec2(.495))))return .68;
 float sum=0.;
 float bias=.00033+.00042*(1.-slope);
 for(int j=0;j<8;j++){
   float a=2.4*float(j);
   vec2 shift=vec2(cos(a),sin(a))*sqrt(float(j))*.65*texel;
   sum+=step(uv.z-bias,texture2D(depthPlate,uv.xy+shift).r);
 }
 float border=max(abs(uv.x-.5),abs(uv.y-.5));
 return mix(sum*.125,.68,smoothstep(.42,.495,border));
}
float rule(vec2 p,vec2 a,vec2 b,float s){
 vec2 ab=b-a;float t=clamp(dot(p-a,ab)/max(.000001,dot(ab,ab)),0.,1.);
 return 1.-smoothstep(s*.55,s,length(p-mix(a,b,t)));
}
vec3 marks(vec3 col,int k,vec2 p,float act){
 float mark=0.;
 if(k==0){
   float t=min(1.,act*1.42);
   mark=rule(p,vec2(.882,.52),vec2(.882,.52-.202*t),.006);
   mark+=rule(p,vec2(.882,.318),vec2(.882-.355*smoothstep(.42,1.,act),.318),.006)*step(.42,act);
 } else if(k==1){
   float x=.64+act*.26;
   float y=.76+.125*pow(max(0.,act),.7);
   mark=rule(p,vec2(x,.738),vec2(x,.91),.003)+1.-smoothstep(.009,.017,length((p-vec2(x,y))*vec2(1.5,1.)));
   return col+vec3(1.,.41,.13)*mark*act;
 } else if(k==2){
   float a=3.14159*(1.-(.23+.745*act));
   mark=rule(p,vec2(.497,.582),vec2(.497,.582)+vec2(cos(a)*.361,-sin(a)*.207),.011);
   return mix(col,vec3(.72,.076,.046),mark);
 } else if(k==3){
   vec2 q=(p*vec2(518,275)-vec2(118,191));
   if(q.x>0.&&q.x<floor(16.1*act)*20.&&q.y>0.&&q.y<25.&&mod(q.x,20.)<13.)mark=1.;
 } else if(k==4){
   mark=rule(p,vec2(.11,.882),vec2(.11+.78*act,.87),.009);
 } else if(k==5){
   mark=rule(p,vec2(.04,.488),vec2(.04+.419*act,.488),.034)+rule(p,vec2(.54,.563),vec2(.54+.41*act,.563),.029);
   return col*(1.-vec3(.71,.48,.05)*act*mark);
 } else if(k==6){
   vec2 q=(p-vec2(.408,.754))*vec2(.813,1.);
   mark=1.-smoothstep(.004,.009,abs(length(q)-.078));
 } else if(k==13){
   // SkyFall circles what it talks about.
   vec2 q=(p-vec2(.62,.6))*vec2(1.,1.6);
   mark=1.-smoothstep(.006,.013,abs(length(q)-.15*min(1.,act*1.35)));
 }
 return mix(col,vec3(.86,.11,.043),clamp(mark*act,0.,1.));
}
void main(){
 vec3 N=normalize(n)*(gl_FrontFacing?1.:-1.),V=normalize(cameraPosition-w);
 vec3 L=normalize(vec3(-1330.,1280.,1570.));
 vec3 R=reflect(-V,N);
 vec2 p=meta.xy;
 int k=int(floor(meta.z+.5)),id=int(floor(stamp.z+.5));
 vec2 q=localP.xy+localP.z*vec2(.31,.83);
 if(k==5||k==6||k==9)q=localP.xz+localP.y*vec2(.26,.54);
 vec2 size=fwidth(q);
 float detailFade=1.-smoothstep(1.3,4.,max(size.x,size.y));
 vec3 br=texture2D(brushes,q/472.).rgb-.5;
 vec3 br2=texture2D(brushes,mat2(.61,.79,-.79,.61)*q/215.).rgb-.5;
 vec3 etched=texture2D(brushes,q*vec2(.0016,.014)).rgb-.5;
 vec3 ink=texture2D(artwork,stamp.xy).rgb;
 float daub=dot(br,vec3(.77,.3,.58))+.44*br2.r;
 float stroke=br.g+.62*br2.g;
 float rough=(noise(q*.88)-.5)*detailFade;
 float nm=max(dot(N,L),0.);
 float occ=shadow(w+N*.46,nm);
 vec2 field=(w.xy-vec2(-423.,424.))+w.z*vec2(-.38,.27);
 float pool=exp(-dot(field/vec2(632.,595.),field/vec2(632.,595.)));
 float side=smoothstep(-500.,756.,w.x);
 float reflectSide=max(dot(normalize(vec3(.75,.56,.49)),N),0.);
 vec3 cold=mix(vec3(.22,.22,.39),vec3(.375,.49,.97),side);
 vec3 warm=mix(vec3(1.,.683,.34),vec3(.99,.65,.47),side);
 float facing=clamp(abs(dot(N,V)),0.,1.);
 float rim=pow(1.-facing,3.);
 float halfKey=max(0.,dot(normalize(V+L),N));
 float highlight=R.y-.32*R.x+.047*br.r;
 float strip=1.-smoothstep(.044,.15,abs(highlight-.44));
 float stripe=1.-smoothstep(.012,.032,abs(highlight-.38));
 float direct=nm*occ;
 vec3 b=pal;vec3 spec=vec3(0.);
 float paint=.15,edge=.04,action=0.;
 float hatch=sin(dot(q,vec2(1.22,.8))+.97*br.g);
 float dots=length(fract(mat2(.8,-.6,.6,.8)*q/6.)-.5);
 if(k==0){
   float scratch=smoothstep(.27,.49,stroke+br.b*.49+.16*rough);
   b*=1.+daub*.62+rough*.12;
   b+=vec3(.35,.165,.054)*scratch*(.15+pool*.51);
   b+=vec3(.034,.044,.113)*max(0.,br.b-daub);
   b*=1.-.27*smoothstep(.65,.94,hatch)*detailFade*(1.-direct);
   b*=1.-.28*(1.-smoothstep(.14,.26,dots))*detailFade*smoothstep(.14,.5,daub+.37*side);
   edge=.24;paint=.55;
   spec=.124*strip*cold+pow(halfKey,16.)*warm*.23*occ;
 }else if(k==1||k==2||k==12){
   bool brass=k==2;
   float patina=brass?smoothstep(.12,.43,br.r-br2.r):0.;
   b=mix(b,vec3(.19,.36,.35),.55*patina);
   b*=.71+.38*etched.r+.35*etched.g+.14*rough;
   float gloss=brass?42.:(k==1?23.:86.);
   vec3 shine=brass?vec3(1.,.73,.35):vec3(.91,.94,1.);
   spec=shine*(warm*occ*pow(halfKey,gloss)*1.2+
    (mix(cold,warm,pool)*(.16+.59*strip+.41*stripe+.22*max(0.,R.y)))*(1.-patina*.8))*(.92+.33*etched.b);
   edge=.68;
 }else if(k==3||k==11){
   float flake=smoothstep(.27,.455,stroke+.25*br.b);
   b=mix(b*(1.+.49*br.r),vec3(.76,.47,.27),flake);
   b*=1.-.47*detailFade*(1.-smoothstep(.19,.29,dots))*smoothstep(.04,.59,1.-direct);
   edge=.32;paint=.37;
   spec=occ*pow(halfKey,49.)*.69*warm+.18*stripe*cold;
 }else if(k==4){
   b*=.8+.34*br2.g+.19*rough;edge=.14;spec=.06*pow(halfKey,7.)*warm;
 }else if(k==5){
   float bend=noise(q*vec2(.004,.027));
   float fibre=sin(q.y*.84+5.*bend+etched.r*1.3);
   b*=1.+.38*etched.g+.56*(bend-.5)-.21*smoothstep(.4,.9,fibre)*detailFade;
   spec=.11*warm*pow(halfKey,11.);
 }else if(k==6){
   vec2 grid=abs(fract(q/25.+.5)-.5)*25.;
   float cut=smoothstep(.34,.46,br2.g+br.g*.21);
   float guide=abs(fract((q.x+q.y)/200.+.5)-.5)*200.;
   float width=.32+max(size.x,size.y)*.48;
   float tick=1.-smoothstep(.07,width,min(grid.x,grid.y));
   b*=.93+.21*daub+.11*rough;
   b=mix(b,vec3(.84,.746,.55),(tick*.42+.18*(1.-smoothstep(.05,width,guide))+.27*cut)*min(1.,1.24/width));
 }else if(k==7||k==8){
   if(id>=0)b=ink;
   if(id>=0&&id<7||id==13){
     // Let the drawings move in inked steps while the camera stays fluid.
     action=floor(12.*response[id]+.5)/12.;
     b=marks(b,id,p,action);
     // Overprint only the paper margin. Keep the printed diagrams legible.
     float gutter=min(min(p.x,p.y),min(1.-p.x,1.-p.y));
     float fieldInk=(1.-smoothstep(.006,.06,gutter)) * detailFade;
     float stipple=1.-smoothstep(.16,.31,dots);
     b*=1.-fieldInk*stipple*(.18+.46*action);
     float pull=smoothstep(.0,.25,action)*(1.-smoothstep(.42,.74,action));
     float slip=step(.46,hash(floor(vec2(p.y*23.,action*8.))));
     vec3 pigment=p.x+p.y<1.?vec3(.005,.54,.66):vec3(.98,.025,.115);
     b=mix(b,pigment,fieldInk*pull*slip*(1.-smoothstep(.003,.016,gutter))*.84);
   }
   float lip=1.-smoothstep(.0,.052,min(min(p.x,p.y),min(1.-p.x,1.-p.y)));
   b*=1.+.105*rough+.088*etched.g+(.118+.18*lip)*daub;
   b*=1.-.075*lip;
   if(id==1)b+=vec3(.012,.03,.082)*(.55+br.r);
   if(k==8)b*=.97+.21*etched.g;
   edge=.014;paint=.078;
 }else if(k==9){
   b*=.8+br.b*.37;spec=.18*strip*warm;
 }
 if(id==9||id==12)b=ink;
 float keyLevel=(.31+.88*pool)*(.09+.91*occ)*clamp(nm*1.34+daub*paint,.0,1.);
 vec3 bounced=vec3(.174,.14,.17)+cold*(.17+.56*reflectSide)+warm*pool*.115;
 vec3 light=bounced+keyLevel*warm;
 if(k==7||k==8){
   light=mix(light,vec3(.66,.58,.63)+.40*warm*keyLevel,.49);
   if(id==1)light=mix(light,vec3(.88,.92,1.1),.65);
   if(id>=7&&id<13)light=mix(light,vec3(1.,.92,.86),.38);
 }
 vec3 col=b*light+spec*(.42+.58*occ)+edge*rim*(cold+.51*warm*pool);
 col+=vec3(.008,.008,.029);
 // A narrow warm reflection from the work light runs up the left rail.
 float wall=exp(-abs(w.x+814.)/110.)*smoothstep(60.,680.,w.y)*(1.-smoothstep(800.,1480.,w.y));
 col+=vec3(.51,.182,.026)*wall*(.45+occ*.65)*(1.+daub*.52);
 col+=vec3(.08,.061,.19)*side*max(0.,N.y)*smoothstep(0.,360.,w.y);
 if(k==1||k==2||k==12)col+=.16*warm*pool+.075*cold;
 if(k==10)col=pal*(.9+.19*sin(3.*clock));
 if(id>=0&&id<7||id==13)col+=b*vec3(.095,.077,.031)*action;
 col+=vec3(.14,.043,.004)*pool*max(0.,1.-w.z/550.)*smoothstep(0.,520.,w.y);
 // Fade the unlit plaster and floor into the room beyond the lamp.
 if(w.z < -60.)col=mix(col,vec3(.029,.037,.076),.9*smoothstep(850.,2120.,length(w.xy-vec2(0.,360.))));
 if(w.y < -45.)col=mix(col,vec3(.028,.035,.066),.92*smoothstep(-45.,830.,-w.y));
 col-=.65*max(col-.84,vec3(0.));
 gl_FragColor=vec4(col,1.);
}`;
export const quad = `varying vec2 v;
void main(){v=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}`;
export const finish = `
varying vec2 v;
uniform sampler2D surface,depthMap;
uniform vec2 pixel;
uniform float velocity;
float depth(vec2 uv){return 7./(1.-texture2D(depthMap,uv).r*(1.-7./9000.));}
void main(){
 vec3 col=texture2D(surface,v).rgb;
 float d=depth(v),line=0.,ao=0.;
 vec2 dir=vec2(1.,0.);
 for(int i=0;i<8;i++){
    float delta=d-depth(v+dir*pixel);
    line=max(line,smoothstep(5.,22.,delta));
    float gap=d-depth(v+dir*pixel*5.);
    ao+=smoothstep(2.,14.,gap)*(1.-smoothstep(24.,115.,gap));
    dir=mat2(.707,.707,-.707,.707)*dir;
 }
 float fringe=1.3+velocity*2.9;
 vec2 off=vec2(pixel.x*fringe,0.);
 float r=smoothstep(28.,95.,depth(v+off)-d);
 float l=smoothstep(28.,95.,depth(v-off)-d);
 col*=1.-.061*ao;
 col=mix(col,vec3(.025,.014,.055),line*.68);
 col+=(r*vec3(.0,.29,.39)+l*vec3(.56,.01,.18))*(.28+.63*velocity);
 col=(col-.32)*1.056+.32;
 col*=1.-.53*dot(v-.5,v-.5);
 gl_FragColor=vec4(col,1.);
}`;
