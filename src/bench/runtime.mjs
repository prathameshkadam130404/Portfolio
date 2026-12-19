import * as T from 'three';
import { build } from './scene.mjs';
import { makeKey, lens, framing, aim, between, sheetBounds } from './camera.mjs';
import { order, art } from './layout.mjs';
const N = order.length;
import { gouache } from './gouache.mjs';
import { vertex, fragment, cast, quad, finish } from './paint.mjs';

const field = (value) => ({ value });
function buffer(w, h) {
  const depthTexture = new T.DepthTexture(w, h, T.UnsignedIntType);
  depthTexture.minFilter = depthTexture.magFilter = T.NearestFilter;
  return new T.WebGLRenderTarget(w, h, { depthTexture });
}
export async function start(wall, small, articles, startPoint, onLoss, placePins) {
  const canvas = wall.querySelector('canvas');
  const atlas = await new T.TextureLoader().loadAsync(wall.dataset.art);
  atlas.flipY = false;
  atlas.needsUpdate = true;
  const gpu = new T.WebGLRenderer({ canvas, alpha: false, powerPreference: 'high-performance' });
  let failed = false;
  gpu.debug.onShaderError = (gl, program, vs, fs) => {
    failed = true;
    console.error(
      'Workbench',
      gl.getProgramInfoLog(program),
      gl.getShaderInfoLog(vs),
      gl.getShaderInfoLog(fs),
    );
  };
  atlas.anisotropy = Math.min(4, gpu.capabilities.getMaxAnisotropy());
  const scene = new T.Scene(),
    camera = lens(1),
    key = makeKey(),
    post = new T.Scene();
  scene.background = new T.Color(0.035, 0.04, 0.085);
  const size = Math.min(gpu.capabilities.maxTextureSize, small.matches ? 1536 : 2048),
    light = buffer(size, size),
    screen = buffer(2, 2);
  const texture = new T.DataTexture(gouache(), 512, 512, T.RGBAFormat);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = T.LinearMipMapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  const response = new Float32Array(14);
  const mat = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    side: T.DoubleSide,
    uniforms: {
      depthPlate: field(light.depthTexture),
      sunMatrix: field(key.projectionMatrix.clone().multiply(key.matrixWorldInverse)),
      texel: field(1 / size),
      response: field(response),
      artwork: field(atlas),
      brushes: field(texture),
      clock: field(0),
    },
  });
  const shadow = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: cast,
    side: T.DoubleSide,
    colorWrite: false,
  });
  const { root, sheets, parts } = build(mat);
  scene.add(root);
  const pixel = new T.Vector2();
  const press = new T.ShaderMaterial({
    vertexShader: quad,
    fragmentShader: finish,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      surface: field(screen.texture),
      depthMap: field(screen.depthTexture),
      pixel: field(pixel),
      velocity: field(0),
    },
  });
  const plane = new T.Mesh(new T.PlaneGeometry(2, 2), press);
  plane.frustumCulled = false;
  post.add(plane);
  const grain = new T.BufferGeometry(),
    motes = [];
  for (let i = 0; i < 116; i++)
    motes.push(Math.random() * 1420 - 820, Math.random() * 850, Math.random() * 355 + 62);
  grain.setAttribute('position', new T.Float32BufferAttribute(motes, 3));
  const dust = new T.Points(
    grain,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time: field(0) },
      vertexShader: `uniform float time;varying float intensity;
  void main(){vec3 p=position;
    p.x+=12.*sin(time*.37+p.y);p.y=mod(p.y+time*(1.5+fract(p.x)*3.),850.);
    vec4 mv=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mv;
    gl_PointSize=clamp(2950./max(1.,-mv.z),1.,6.);
    intensity=smoothstep(80.,530.,-mv.z)*(.14+.1*sin(p.x+time))*(1.-smoothstep(-240.,485.,p.x));
  }`,
      fragmentShader: `varying float intensity;void main(){gl_FragColor=vec4(1.,.78,.4,intensity*(1.-smoothstep(.04,.49,length(gl_PointCoord-.5))));}`,
    }),
  );
  scene.add(dust);
  const ray = new T.Raycaster(),
    pointer = new T.Vector2();
  const targets = [...sheets];
  for (const [name, action] of [
    ['Page -1', N],
    ['Page 1', N],
    ['Pocket notes', N + 1],
    ['Contact card', N + 2],
  ]) {
    const o = parts[name].children.find((o) => o.isMesh);
    o.userData.section = action;
    targets.push(o);
  }
  const trials = articles.map((el) => el.querySelector('details'));
  const sliders = articles.map((el) => el.querySelector('input'));
  const controller = new AbortController(),
    opts = { signal: controller.signal };
  let time = 0,
    last = 0,
    frame = 0,
    paused = false,
    disposed = false,
    hover = -1,
    cur = startPoint,
    target = startPoint,
    entry = -1,
    arrival = 0;
  let mouseX = 0,
    mouseY = 0,
    x = 0,
    y = 0,
    zoom = 1,
    views = [],
    shadowDirty = true,
    slow = 0;
  let scale = Math.min(devicePixelRatio, 1.55);
  function schedule() {
    if (!frame && !disposed && !document.hidden) frame = requestAnimationFrame(draw);
  }
  function resize() {
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight),
      ratio = Math.min(scale, Math.sqrt(2100000 / (w * h)));
    const sw = Math.round(w * ratio),
      sh = Math.round(h * ratio);
    gpu.setSize(sw, sh, false);
    screen.setSize(sw, sh);
    pixel.set(1 / sw, 1 / sh);
    camera.aspect = w / h;
    views = framing(w / h, small.matches, small.matches || h <= 500);
    schedule();
  }
  function draw(now) {
    frame = 0;
    if (disposed || document.hidden) return;
    const elapsed = now - last;
    const dt = Math.min(0.075, Math.max(0.001, elapsed * 0.001));
    last = now;
    if (!paused && elapsed > 54 && elapsed < 200 && ++slow > 25 && scale > 0.78) {
      scale *= 0.82;
      slow = 0;
      resize();
    }
    if (!paused) time += dt;
    const damping = paused ? 1 : 1 - Math.exp(-dt * 9);
    const diff = target - cur;
    cur += diff * (paused ? 1 : 1 - Math.exp(-dt * 13));
    if (Math.abs(target - cur) < 0.001) cur = target;
    const index = Math.floor(cur);
    const active = cur > 0.6 && cur < N + 0.46 ? Math.round(cur) - 1 : -1;
    x += (mouseX - x) * damping;
    y += (mouseY - y) * damping;
    arrival = entry < 0 ? 0 : Math.min(1, arrival + dt / 0.305);
    const t = arrival * arrival * (3 - 2 * arrival);
    zoom = 1 + 0.26 * t;
    camera.zoom = zoom;
    const current = between(views[index], views[Math.min(views.length - 1, index + 1)], cur - index);
    if (entry >= 0) {
      const goal = views[entry + 1];
      for (let j = 0; j < current.length; j++)
        current[j] += ((j === 6 || j === 7 ? 0 : goal[j]) - current[j]) * t;
    }
    aim(camera, current, time, x, y, paused ? 0 : active < 0 ? 1 : 0.22);
    mat.uniforms.clock.value = time;
    press.uniforms.velocity.value = paused ? 0 : Math.min(1, Math.abs(diff) * 4 + (zoom - 1) * 2);
    for (let j = 0; j < N; j++) {
      const i = order[j],
        trial = trials[j].open;
      const targetValue = trial
        ? Number(sliders[j].value) / Number(sliders[j].max)
        : hover === j
          ? 1
          : active === j
            ? 0.78
            : 0;
      response[art(i)] += (targetValue - response[art(i)]) * damping;
      const leaf = parts['Print ' + i];
      const rot = paused ? 0 : -(j === hover ? 0.023 : active === j ? 0.012 : 0);
      const previous = leaf.rotation.x;
      leaf.rotation.x += (rot - previous) * damping;
      if (Math.abs(previous - leaf.rotation.x) > 0.00008) shadowDirty = true;
    }
    parts['Cooling fan'].rotation.y = time * 1.4;
    // A small lift about the spine keeps the paper attached to the binding.
    for (const side of [-1, 1]) {
      const leaf = parts['Page ' + side];
      const curl = paused ? 0 : 0.006 + 0.005 * Math.sin(time * 0.93 + side) + (hover === N ? 0.023 : 0);
      leaf.rotation.y = -side * curl;
      leaf.position.z = 22 + 105 * Math.sin(curl);
    }
    dust.material.uniforms.time.value = time;
    if (shadowDirty) {
      dust.visible = false;
      scene.overrideMaterial = shadow;
      gpu.setRenderTarget(light);
      gpu.render(scene, key);
      dust.visible = true;
      scene.overrideMaterial = null;
      shadowDirty = false;
    }
    gpu.setRenderTarget(screen);
    gpu.render(scene, camera);
    gpu.setRenderTarget(null);
    gpu.render(post, camera);
    placePins(cur, (i) => sheetBounds(camera, i, sheets[i]), entry >= 0);
    if (failed) {
      dispose();
      onLoss();
      return;
    }
    if (!paused) schedule();
  }
  function pick(px, py) {
    pointer.set((2 * px) / canvas.clientWidth - 1, 1 - (2 * py) / canvas.clientHeight);
    ray.setFromCamera(pointer, camera);
    const [hit] = ray.intersectObjects(targets, false);
    return hit ? (hit.object.userData.section ?? order.indexOf(hit.object.userData.index)) : -1;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    controller.abort();
    cancelAnimationFrame(frame);
    for (const item of [
      screen,
      light,
      atlas,
      texture,
      mat,
      shadow,
      press,
      plane.geometry,
      dust.material,
      grain,
    ])
      item.dispose();
    root.traverse((o) => o.geometry?.dispose());
    gpu.dispose();
  }
  window.addEventListener('resize', resize, opts);
  document.addEventListener('visibilitychange', schedule, opts);
  document.addEventListener('input', schedule, opts);
  for (const trial of trials) trial.addEventListener('toggle', schedule, opts);
  canvas.addEventListener(
    'webglcontextlost',
    (e) => {
      e.preventDefault();
      dispose();
      onLoss();
    },
    opts,
  );
  resize();
  cancelAnimationFrame(frame);
  draw(performance.now());
  if (failed) throw new Error('Could not compile the workbench shaders');
  return {
    pick,
    dispose,
    go(t) {
      if (t !== target) hover = -1;
      target = t;
      schedule();
    },
    pause(value) {
      paused = value;
      schedule();
    },
    enter(value) {
      entry = value;
      arrival = 0;
      schedule();
    },
    hover(i, px, py) {
      hover = i;
      mouseX = (px / innerWidth) * 2 - 1;
      mouseY = 1 - (py / innerHeight) * 2;
      schedule();
    },
  };
}
