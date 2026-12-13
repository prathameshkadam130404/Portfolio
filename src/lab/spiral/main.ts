/**
 * Lit Spiral look test: ACR, the Grade stage (docs/3D-JOURNEYS.md section 9).
 *
 * One glowing spiral in a dark void. A glowing nib draws it: lit behind, pencil ahead.
 * The traveller (the question slip) rides behind the nib into the grading press,
 * which stamps it AMBIGUOUS. The line is the only light.
 * Objects move on twos (12 fps); the camera moves on ones.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as S from './shaders';
import { href } from '../../lib/url';

export const HIT = 21;
const STILL_FRAME = 23;
const TWOS = 1 / 12;

// the spiral: one descending turn
const R = 5.2;
const TURNS = 1;
const Y0 = 1.3;
const Y1 = -1.3;
const TH0 = 0.6;
const U_PRESS = 0.5;
const U_START = 0.12;
const U_END = 0.88;
const NIB_LEAD = 0.03; // the nib runs just ahead of the slip
const LIFT = 0.05; // the slip rides this far above the line

// colours (hex is sRGB; THREE.Color stores linear)
const c = (hex: string) => new THREE.Color(hex);
const VOID = c('#0b0a0f');
const LIGHT = c('#ffd68a');
const CORE = c('#fff4d6');
const EDGE = c('#e0a033');
const GRAPHITE = c('#2e2a37');
const INK = c('#040306');
const GLOW = c('#f4bd55');
const CYAN = c('#38c3e6');
const MAGENTA = c('#e6458c');
const SLIP_INK = c('#1a1620');
const STAMP_RED = c('#c8262c');

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();

const theta = (u: number) => TH0 + u * TURNS * Math.PI * 2;
function point(u: number, out: THREE.Vector3) {
  const th = theta(u);
  return out.set(R * Math.cos(th), Y0 + (Y1 - Y0) * u, R * Math.sin(th));
}
function tangent(u: number, out: THREE.Vector3) {
  const th = theta(u);
  const w = TURNS * Math.PI * 2;
  return out.set(-R * Math.sin(th) * w, Y1 - Y0, R * Math.cos(th) * w).normalize();
}
function outward(u: number, out: THREE.Vector3) {
  const th = theta(u);
  return out.set(Math.cos(th), 0, Math.sin(th));
}

/** The spiral, or a strand braided around it (off = radius, twists = turns along the whole line). */
class Line extends THREE.Curve<THREE.Vector3> {
  constructor(private off = 0, private phase = 0, private twists = 0) {
    super();
  }
  override getPoint(u: number, out = new THREE.Vector3()) {
    point(u, out);
    if (this.off) {
      const n = outward(u, v1).negate();
      const b = v3.crossVectors(tangent(u, v2), n).normalize();
      const a = this.phase + u * this.twists * Math.PI * 2;
      out.addScaledVector(n, Math.cos(a) * this.off).addScaledVector(b, Math.sin(a) * this.off);
    }
    return out;
  }
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Scroll progress -> where the slip is on the line and which frame of the press clip shows. */
export function timeline(p: number) {
  const A = 0.38;
  const B = 0.66;
  let u: number;
  let frame: number;
  if (p < A) {
    const k = p / A;
    u = lerp(U_START, U_PRESS, 1 - (1 - k) * (1 - k));
    frame = 1;
  } else if (p < B) {
    u = U_PRESS;
    frame = 1 + (39 * (p - A)) / (B - A);
  } else {
    const k = (p - B) / (1 - B);
    u = lerp(U_PRESS, U_END, k * k);
    frame = 40 + 8 * k;
  }
  return { u, frame: Math.min(48, Math.max(1, Math.round(frame))) };
}
const STILL_P = 0.38 + (0.28 * (STILL_FRAME - 1)) / 39;

type Maps = { lit: THREE.Texture; shadow: THREE.Texture; control: THREE.Texture };

export interface Spiral {
  setProgress(p: number): void;
  still(): void;
  start(): void;
  stop(): void;
  resize(): void;
}

export async function createSpiral(opts: { canvas: HTMLCanvasElement; onFrame?: (frame: number) => void }): Promise<Spiral> {
  const { canvas, onFrame } = opts;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setClearColor(VOID, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });

  // shared uniforms
  const px = { value: 1 };
  const head = { value: U_START + NIB_LEAD };
  const lightPos = [0, 1, 2, 3].map(() => new THREE.Vector3(0, -99, 0));
  const lightInt = [0, 0, 0, 0];
  const uLP = { value: lightPos };
  const uLI = { value: lightInt };

  const toon = (maps: Maps | null, color = new THREE.Color()) =>
    new THREE.ShaderMaterial({
      vertexShader: S.toonVert,
      fragmentShader: S.toonFrag,
      uniforms: {
        uLit: { value: maps?.lit ?? null },
        uShade: { value: maps?.shadow ?? null },
        uCtrl: { value: maps?.control ?? null },
        uFlat: { value: maps ? 0 : 1 },
        uColor: { value: color },
        uLP,
        uLI,
        uLightCol: { value: LIGHT },
        uVoid: { value: VOID },
        uReach: { value: 2.3 },
        uPx: px,
      },
    });

  const hullMat = new THREE.ShaderMaterial({
    vertexShader: S.hullVert,
    fragmentShader: S.hullFrag,
    side: THREE.BackSide,
    uniforms: { uW: { value: 0.0017 }, uInk: { value: INK } },
  });
  const addHull = (mesh: THREE.Mesh) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', mesh.geometry.getAttribute('position').clone());
    const index = mesh.geometry.getIndex();
    if (index) g.setIndex(index.clone());
    const merged = mergeVertices(g, 1e-4);
    merged.computeVertexNormals();
    mesh.add(new THREE.Mesh(merged, hullMat));
  };

  const glowMat = (glow: number, tail: number) =>
    new THREE.ShaderMaterial({
      vertexShader: S.tubeVert,
      fragmentShader: S.glowFrag,
      uniforms: { uHead: head, uGlow: { value: glow }, uTail: { value: tail } },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
    });
  const flat = (color: THREE.Color) =>
    new THREE.ShaderMaterial({ vertexShader: S.flatVert, fragmentShader: S.flatFrag, uniforms: { uColor: { value: color } } });
  const litMat = (core: THREE.Color, edge: THREE.Color) =>
    new THREE.ShaderMaterial({
      vertexShader: S.tubeVert,
      fragmentShader: S.litFrag,
      uniforms: { uHead: head, uCore: { value: core }, uEdge: { value: edge } },
    });

  // ---- the line ----------------------------------------------------------
  const main = new Line();
  scene.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(main, 900, 0.016, 6),
      new THREE.ShaderMaterial({
        vertexShader: S.tubeVert,
        fragmentShader: S.pencilFrag,
        uniforms: { uHead: head, uGraphite: { value: GRAPHITE } },
      }),
    ),
    new THREE.Mesh(new THREE.TubeGeometry(main, 900, 0.038, 10), litMat(CORE, EDGE)),
    new THREE.Mesh(new THREE.TubeGeometry(new Line(0.1, 0, 14), 1400, 0.009, 5), litMat(CYAN.clone().lerp(CORE, 0.35), CYAN)),
    new THREE.Mesh(new THREE.TubeGeometry(new Line(0.1, Math.PI, 14), 1400, 0.009, 5), litMat(MAGENTA.clone().lerp(CORE, 0.35), MAGENTA)),
    new THREE.Mesh(new THREE.TubeGeometry(main, 400, 0.2, 12), glowMat(0.42, 0.1)),
  );
  const nib = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 10), flat(CORE));
  const nibGlow = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14), glowMat(0.75, 0));
  scene.add(nib, nibGlow);

  // ---- assets --------------------------------------------------------------
  const tl = new THREE.TextureLoader();
  const tex = (name: string, srgb: boolean) =>
    tl.loadAsync(href(`models/look/${name}.webp`)).then((t) => {
      t.flipY = false; // glTF UV convention
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 4;
      return t;
    });
  const [gltf, sl, ss, sc, pl, ps, pc] = await Promise.all([
    new GLTFLoader().loadAsync(href('models/look-acr.glb')),
    tex('slip-lit', true),
    tex('slip-shadow', true),
    tex('slip-control', false),
    tex('press-lit', true),
    tex('press-shadow', true),
    tex('press-control', false),
  ]);
  // The export keeps each part's pivot: the named node is the pivot (placed and animated, the
  // press clip moves Press_stamp), and the part's mesh sits inside it.
  const node = (name: string) => {
    const o = gltf.scene.getObjectByName(name);
    if (!o) throw new Error(`look-acr.glb is missing ${name}`);
    return o;
  };
  const meshOf = (o: THREE.Object3D) => {
    let m: THREE.Mesh | undefined;
    o.traverse((c) => {
      if (!m && c instanceof THREE.Mesh) m = c;
    });
    if (!m) throw new Error(`look-acr.glb: ${o.name} has no mesh`);
    return m;
  };
  const slip = node('Slip');
  const slipText = node('Slip_text');
  const slipMark = node('Slip_mark');
  const frame = node('Press_frame');
  const stamp = node('Press_stamp');

  meshOf(slip).material = toon({ lit: sl, shadow: ss, control: sc });
  meshOf(slipText).material = toon(null, SLIP_INK);
  meshOf(slipMark).material = toon(null, STAMP_RED);
  const pressMat = toon({ lit: pl, shadow: ps, control: pc });
  meshOf(frame).material = pressMat;
  meshOf(stamp).material = pressMat;
  [slip, frame, stamp].map(meshOf).forEach(addHull);

  const place = (obj: THREE.Object3D, u: number, lift: number) => {
    point(u, obj.position);
    obj.position.y += lift;
    obj.lookAt(v1.copy(obj.position).sub(tangent(u, v2)));
  };

  const pressG = new THREE.Group();
  pressG.add(frame, stamp);
  scene.add(pressG);
  place(pressG, U_PRESS, 0);

  const slipG = new THREE.Group();
  slipG.add(slip, slipText, slipMark);
  scene.add(slipG);

  const mixer = new THREE.AnimationMixer(pressG);
  const clip = gltf.animations.find((a) => a.name === 'Grade') ?? gltf.animations[0];
  mixer.clipAction(clip).play();

  // speed lines for the smear frames (19, 20)
  const speed = new THREE.Group();
  const lineGeo = new THREE.BoxGeometry(0.014, 1.1, 0.014);
  const lineMat = flat(LIGHT);
  [
    [-0.62, 0.42],
    [-0.3, -0.5],
    [0.05, 0.52],
    [0.36, -0.46],
    [0.66, 0.3],
    [-0.68, -0.2],
  ].forEach(([x, z]) => {
    const m = new THREE.Mesh(lineGeo, lineMat);
    m.position.set(x, 0, z);
    speed.add(m);
  });
  pressG.add(speed);

  // Kirby dots for the hit (21-24)
  const BURST = 26;
  const bPos = new Float32Array(BURST * 3);
  const bSize = new Float32Array(BURST);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < BURST; i++) {
    const a = (i / BURST) * Math.PI * 2 + rnd() * 0.3;
    const r = 1.05 + rnd() * 0.55;
    bPos.set([Math.cos(a) * r * 1.1, 0.02 + rnd() * 0.25, Math.sin(a) * r * 0.85], i * 3);
    bSize[i] = 0.06 + rnd() * 0.1;
  }
  const bGeo = new THREE.BufferGeometry();
  bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
  bGeo.setAttribute('aSize', new THREE.BufferAttribute(bSize, 1));
  const burstMat = new THREE.ShaderMaterial({
    vertexShader: S.burstVert,
    fragmentShader: S.burstFrag,
    uniforms: {
      uScale: { value: 1 },
      uPx: px,
      uH: { value: 500 },
      uColor: { value: CORE },
      uVoid: { value: VOID },
      uCore: { value: 0.5 },
    },
  });
  const burst = new THREE.Points(bGeo, burstMat);
  pressG.add(burst);

  // ---- post ----------------------------------------------------------------
  const postMat = new THREE.ShaderMaterial({
    vertexShader: S.postVert,
    fragmentShader: S.postFrag,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: rt.texture },
      uRes: { value: new THREE.Vector2(1, 1) },
      uFocus: { value: new THREE.Vector2(0.5, 0.5) },
      uPx: px,
      uMis: { value: 3.2 },
      uGlowCol: { value: GLOW },
    },
  });
  const postScene = new THREE.Scene();
  postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // ---- state ---------------------------------------------------------------
  let progress = 0;
  let shownFrame = -1;

  /** Objects: applied on twos. */
  const applyObjects = (p: number) => {
    const { u, frame: f } = timeline(p);
    place(slipG, u, LIFT);
    const nibU = u + NIB_LEAD;
    head.value = nibU;
    point(nibU, nib.position);
    nibGlow.position.copy(nib.position);

    point(nibU, lightPos[0]).y += 0.15;
    lightInt[0] = 0.95;
    point(u - 0.022, lightPos[1]).y += 0.2;
    lightInt[1] = 0.45;
    point(u - 0.07, lightPos[2]).y += 0.2;
    lightInt[2] = 0.3;
    lightPos[3].set(0, 0.25, 0);
    pressG.localToWorld(lightPos[3]);
    lightInt[3] = f === 21 || f === 22 ? 1.8 : f === 23 || f === 24 ? 0.7 : 0;

    mixer.setTime((f - 1) / 24);
    slipMark.visible = f >= HIT;
    speed.visible = f === 19 || f === 20;
    speed.position.y = stamp.position.y + 0.95;
    burst.visible = f >= 21 && f <= 24;
    burstMat.uniforms.uScale.value = f <= 22 ? 1 : 1.35;
    burstMat.uniforms.uCore.value = f <= 22 ? 0.42 : 0.62;
    if (f !== shownFrame) {
      shownFrame = f;
      onFrame?.(f);
    }
  };

  /** Camera: on ones, from the unstepped position. */
  const S0 = new THREE.Vector3();
  const T0 = new THREE.Vector3();
  const O0 = new THREE.Vector3();
  const look = new THREE.Vector3();
  const placeCamera = (p: number) => {
    const { u } = timeline(p);
    const w = 1 - smooth(0, 0.09, Math.abs(u - U_PRESS));
    const k = camera.aspect < 0.8 ? 1.45 : 1.1;
    point(u, S0);
    tangent(u, T0);
    outward(u, O0);
    const off = v1
      .copy(O0)
      .multiplyScalar(lerp(7.6, 8.6, w) * k)
      .addScaledVector(T0, -lerp(4.0, 3.4, w) * k)
      .applyAxisAngle(THREE.Object3D.DEFAULT_UP, (p - 0.5) * 0.5);
    camera.position.copy(S0).add(off);
    camera.position.y += lerp(3.0, 2.9, w) * k;
    look.copy(S0).addScaledVector(T0, lerp(1.4, 0.2, w));
    look.y += lerp(0.95, 1.6, w);
    camera.lookAt(look);

    // misregistration focus = the slip on screen
    v2.copy(slipG.position).project(camera);
    postMat.uniforms.uFocus.value.set(v2.x * 0.5 + 0.5, v2.y * 0.5 + 0.5);
  };

  const render = () => {
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCam);
  };

  const resize = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    rt.setSize(Math.round(w * dpr), Math.round(h * dpr));
    px.value = dpr;
    camera.aspect = w / h;
    camera.fov = camera.aspect < 0.8 ? 46 : 32;
    // composition: the subject sits clear of the caption (right on wide screens, high on phones)
    if (camera.aspect > 1.2) camera.setViewOffset(w, h, -w * 0.1, 0, w, h);
    else if (camera.aspect < 0.8) camera.setViewOffset(w, h, 0, h * 0.14, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    postMat.uniforms.uRes.value.set(Math.round(w * dpr), Math.round(h * dpr));
    burstMat.uniforms.uH.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  };

  // ---- loop ----------------------------------------------------------------
  let raf = 0;
  let running = false;
  let visible = true;
  let lastStep = -Infinity;
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    if (!visible) return;
    const t = now / 1000;
    if (t - lastStep >= TWOS - 0.002) {
      applyObjects(progress);
      lastStep = t;
    }
    placeCamera(progress);
    render();
  };
  const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
  io.observe(canvas);

  resize();
  return {
    setProgress(p: number) {
      progress = Math.min(1, Math.max(0, p));
    },
    still() {
      progress = STILL_P;
      applyObjects(STILL_P);
      placeCamera(STILL_P);
      render();
    },
    start() {
      if (running) return;
      running = true;
      lastStep = -Infinity;
      raf = requestAnimationFrame(tick);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
    resize() {
      resize();
      if (!running) {
        applyObjects(progress);
        placeCamera(progress);
        render();
      }
    },
  };
}
