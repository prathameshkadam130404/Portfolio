from pathlib import Path
Path("public/bench").mkdir(exist_ok=True,parents=True)
import json,moderngl as m, numpy as np,base64,sys
from PIL import Image
ctx=m.create_standalone_context()
data=json.load(open('.astro/board.json'));src=data['shaders']
def gl(v,f):
 vs='#version 330\nin vec3 position,normal; uniform mat4 projectionMatrix,viewMatrix,modelMatrix;\n'+src[v].replace('attribute','in').replace('varying','out')
 fs='#version 330\nuniform vec3 cameraPosition;out vec4 colorOut;\n'+src[f].replace('varying','in').replace('texture2D','texture').replace('gl_FragColor','colorOut')
 return ctx.program(vertex_shader=vs,fragment_shader=fs)
paint=gl('vertex','fragment');cast=gl('vertex','cast');finish=gl('quad','finish')
shapes=[]
for name,a,b in data['shapes']:
 vb=ctx.buffer(base64.b64decode(a));ib=ctx.buffer(base64.b64decode(b))
 shapes.append((ctx.vertex_array(cast,[(vb,'3f 48x','position')],ib),ctx.vertex_array(paint,[(vb,'3f 3f 3f 3f 3f','position','normal','pigment','detail','decal')],ib)))
plane=ctx.vertex_array(finish,[(ctx.buffer(np.array([-1,-1,0,3,-1,0,-1,3,0],'f').tobytes()),'3f','position')])
def depth(size):
 d=ctx.depth_texture(size);d.compare_func='';d.filter=m.NEAREST,m.NEAREST;return d
sw=ctx.texture((512,512),4,open('.astro/bench.bin','rb').read());sw.build_mipmaps();paint['brushes'].value=2;sw.use(2)
img=Image.open('public/bench/print.webp').convert('RGB')
printmap=ctx.texture(img.size,3,img.tobytes())
printmap.build_mipmaps();paint['artwork'].value=3
paint['texel'].value=1/2048
shadow=depth((2048,2048));light=ctx.framebuffer(depth_attachment=shadow)
for shot in data['shots']:
 key=shot['key']
 if len(sys.argv)>1 and key not in sys.argv[1:]:continue
 width=700 if shot["aspect"]<1 else 1664
 h=round(width/shot['aspect']);size=(width,h)
 ctx.enable(m.DEPTH_TEST)
 light.use();light.clear(depth=1)
 cast['projectionMatrix'].value=tuple(data['sun']);cast['viewMatrix'].write(np.eye(4,dtype='f').tobytes())
 for pair,mat in zip(shapes,data['models']):
  cast['modelMatrix'].value=tuple(mat);pair[0].render()
 c=ctx.texture(size,4);d=depth(size);surface=ctx.framebuffer([c],d);surface.use();surface.clear(.15,.23,.29)
 paint['projectionMatrix'].value=tuple(shot['proj']);paint['viewMatrix'].value=tuple(shot['view'])
 paint['cameraPosition'].value=tuple(shot['cam']);paint['sunMatrix'].value=tuple(data['sun'])
 shadow.use(0);sw.use(2);printmap.use(3)
 for pair,mat in zip(shapes,data['models']):
  paint['modelMatrix'].value=tuple(mat);pair[1].render()
 ctx.disable(m.DEPTH_TEST)
 frame=ctx.simple_framebuffer(size);frame.use();c.use(0);d.use(1);finish['depthMap'].value=1;finish['pixel'].value=1/width,1/h
 plane.render()
 im=Image.frombytes('RGB',size,frame.read()).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
 if len(sys.argv)>1:im.save('.astro/proof-'+key+'.png')
 else:im.save('public/bench/'+key+'.webp',quality=89)
 x=np.array(im)/255
 y=np.where(x<0.04045,x/12.92,((x+.055)/1.055)**2.4)@[.2126,.7152,.0722]
 print(shot['key'],np.percentile(y,[10,50,90]).round(3))
 for obj in [c,d,surface,frame]:obj.release()
