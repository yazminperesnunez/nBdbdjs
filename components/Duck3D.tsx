'use client';

import { useEffect, useRef, useState } from 'react';
import { DuckMark } from './Logo';

/**
 * Pato 3D de QuackPay: guía la experiencia y reacciona a lo que pasa.
 *  - idle:      flota, parpadea y voltea hacia donde tocas o mueves el mouse
 *  - waiting:   esperando al banco, ladea la cabeza de un lado a otro
 *  - happy:     brinquito (algo salió bien)
 *  - celebrate: salto con giro y lluvia de monedas (pago confirmado)
 * Hecho con formas simples (esferas, conos) y material "toon". Three.js se carga del CDN solo en el navegador;
 * si no hay WebGL o falla la carga, se queda el logo plano. Respeta "reducir movimiento".
 */
export type DuckMood = 'idle' | 'waiting' | 'happy' | 'celebrate';

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let threePromise: Promise<Any> | null = null;
const loadThree = () => (threePromise ??= import(/* webpackIgnore: true */ THREE_URL as string));

export default function Duck3D({ mood = 'idle', size = 220, onTap, className }: {
  mood?: DuckMood; size?: number; onTap?: () => void; className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const moodRef = useRef<DuckMood>(mood);
  const kick = useRef<number>(0); // momento en que empezó la última reacción
  const [ready, setReady] = useState(false);

  useEffect(() => { moodRef.current = mood; kick.current = performance.now(); }, [mood]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    loadThree().then((THREE: Any) => {
      if (disposed) return;
      let renderer: Any;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
      } catch { return; } // sin WebGL: se queda el logo plano
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(size, size);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      el.appendChild(renderer.domElement);
      renderer.domElement.style.display = 'block';

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
      camera.position.set(0, 0.55, 6.2);
      camera.lookAt(0, 0.35, 0);

      // Material "toon" con 3 tonos: se ve ilustrado y limpio, no plástico.
      const ramp = new Uint8Array([90, 180, 255]);
      const grad = new THREE.DataTexture(ramp, 3, 1, THREE.RedFormat);
      grad.minFilter = grad.magFilter = THREE.NearestFilter;
      grad.needsUpdate = true;
      const toon = (color: string) => new THREE.MeshToonMaterial({ color, gradientMap: grad });
      const amber = toon('#FFB800');
      const orange = toon('#FF8F0A');
      const ink = new THREE.MeshBasicMaterial({ color: '#141E46' });
      const white = new THREE.MeshBasicMaterial({ color: '#ffffff' });
      const mint = toon('#00C48C');

      scene.add(new THREE.HemisphereLight('#ffffff', '#5b6aa8', 1.4));
      const key = new THREE.DirectionalLight('#ffffff', 2.2);
      key.position.set(3, 5, 4);
      scene.add(key);

      const sphere = new THREE.SphereGeometry(1, 48, 32);
      const duck = new THREE.Group();
      scene.add(duck);

      // Cuerpo
      const body = new THREE.Mesh(sphere, amber);
      body.scale.set(1.25, 0.95, 1.05);
      duck.add(body);
      // Cola
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.7, 32), amber);
      tail.position.set(-1.15, 0.35, 0);
      tail.rotation.z = Math.PI / 2.6;
      duck.add(tail);
      // Alas
      const wingGeo = sphere;
      const wingL = new THREE.Mesh(wingGeo, amber); wingL.scale.set(0.62, 0.36, 0.16); wingL.position.set(-0.1, 0.05, 1.0); wingL.rotation.z = -0.25;
      const wingR = wingL.clone(); wingR.position.z = -1.0;
      duck.add(wingL, wingR);

      // Cabeza (grupo para voltear y ladear)
      const head = new THREE.Group();
      head.position.set(0.55, 1.15, 0);
      duck.add(head);
      const skull = new THREE.Mesh(sphere, amber); skull.scale.setScalar(0.72);
      head.add(skull);
      // Pico: dos piezas aplanadas
      const beakTop = new THREE.Mesh(sphere, orange); beakTop.scale.set(0.42, 0.11, 0.3); beakTop.position.set(0.78, -0.05, 0);
      const beakBot = new THREE.Mesh(sphere, orange); beakBot.scale.set(0.34, 0.08, 0.25); beakBot.position.set(0.72, -0.16, 0);
      head.add(beakTop, beakBot);
      // Ojos con brillo
      const eyes: Any[] = [];
      for (const z of [0.36, -0.36]) {
        const eye = new THREE.Group();
        // Ojo grande y expresivo: blanco + pupila + brillo
        const sclera = new THREE.Mesh(sphere, white); sclera.scale.set(0.13, 0.17, 0.13);
        const pupil = new THREE.Mesh(sphere, ink); pupil.scale.set(0.085, 0.115, 0.085); pupil.position.set(0.06, -0.01, z > 0 ? 0.02 : -0.02);
        const shine = new THREE.Mesh(sphere, white); shine.scale.setScalar(0.03); shine.position.set(0.12, 0.05, z > 0 ? 0.05 : -0.05);
        eye.add(sclera, pupil, shine);
        eye.position.set(0.5, 0.2, z * 1.05);
        head.add(eye);
        eyes.push(eye);
      }
      // Moño menta: el toque de "pagado"
      const bow = new THREE.Group();
      const knot = new THREE.Mesh(sphere, mint); knot.scale.setScalar(0.1);
      const lobeA = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.32, 24), mint); lobeA.rotation.x = Math.PI / 2; lobeA.position.z = 0.17;
      const lobeB = lobeA.clone(); lobeB.rotation.x = -Math.PI / 2; lobeB.position.z = -0.17;
      bow.add(knot, lobeA, lobeB);
      bow.position.set(0.98, 0.68, 0);
      duck.add(bow);

      // Sombra suave
      const sh = document.createElement('canvas'); sh.width = sh.height = 128;
      const g = sh.getContext('2d')!; const rg = g.createRadialGradient(64, 64, 4, 64, 64, 64);
      rg.addColorStop(0, 'rgba(20,30,70,0.35)'); rg.addColorStop(1, 'rgba(20,30,70,0)'); g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sh), transparent: true, depthWrite: false }));
      shadow.rotation.x = -Math.PI / 2; shadow.position.y = -1.05;
      scene.add(shadow);

      // Monedas para celebrar
      const coinGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.04, 32);
      const coinMat = toon('#FFC933');
      const coins = Array.from({ length: 14 }, () => { const c = new THREE.Mesh(coinGeo, coinMat); c.visible = false; scene.add(c); return { m: c, v: new THREE.Vector3(), spin: 0 }; });
      let coinsLive = 0;
      const burst = () => {
        coinsLive = 1;
        coins.forEach((c, i) => {
          const a = (i / coins.length) * Math.PI * 2;
          c.m.position.set(0, 0.9, 0); c.m.visible = true;
          c.v.set(Math.cos(a) * (1.2 + Math.random()), 3 + Math.random() * 1.8, Math.sin(a) * (1.2 + Math.random()));
          c.spin = 6 + Math.random() * 8;
        });
      };

      duck.rotation.y = -0.55; // tres cuartos, mirando a la derecha
      const look = { x: 0, y: 0 };
      const onMove = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        look.x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2)));
        look.y = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2)));
      };
      window.addEventListener('pointermove', onMove, { passive: true });

      let squash = 0;
      const onDown = () => { squash = 1; onTap?.(); };
      renderer.domElement.addEventListener('pointerdown', onDown);

      let visible = true;
      const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
      io.observe(el);

      let raf = 0; let last = performance.now(); let nextBlink = last + 2500; let lastMood: DuckMood | null = null;
      const loop = (now: number) => {
        raf = requestAnimationFrame(loop);
        if (!visible) { last = now; return; }
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        const t = now / 1000;
        const m = moodRef.current;
        const since = (now - kick.current) / 1000;
        if (m !== lastMood) { if (m === 'celebrate') burst(); lastMood = m; }

        // Flotar
        let y = Math.sin(t * 2) * 0.06;
        let spin = 0; let tilt = 0;
        if (m === 'happy' && since < 0.8) y += Math.sin((since / 0.8) * Math.PI) * 0.45;
        if (m === 'celebrate' && since < 1.1) { const k = since / 1.1; y += Math.sin(k * Math.PI) * 0.9; spin = k * Math.PI * 2; }
        if (m === 'waiting') tilt = Math.sin(t * 1.6) * 0.28;
        duck.position.y = reduce ? 0 : y;
        duck.rotation.y = -0.55 + spin + (reduce ? 0 : look.x * 0.35);

        // Cabeza: sigue la mirada, o ladea esperando
        head.rotation.z = (m === 'waiting' ? 0.1 : 0) - look.y * 0.18;
        head.rotation.x = tilt;
        head.rotation.y = look.x * 0.25;
        // Alas: aletean al celebrar
        const flap = m === 'celebrate' && since < 1.6 ? Math.sin(t * 28) * 0.5 : Math.sin(t * 2) * 0.05;
        wingL.rotation.x = flap; wingR.rotation.x = -flap;
        // Parpadeo
        const blinking = now > nextBlink && now < nextBlink + 120;
        if (now > nextBlink + 120) nextBlink = now + 2200 + Math.random() * 2600;
        eyes.forEach((e) => { e.scale.y = blinking ? 0.15 : 1; });
        // Apachurrón al tocarlo
        squash = Math.max(0, squash - dt * 4);
        const s = 1 + Math.sin(squash * Math.PI) * 0.12;
        duck.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s));
        shadow.scale.setScalar(1 - (duck.position.y) * 0.35);

        if (coinsLive) {
          let alive = 0;
          coins.forEach((c) => {
            if (!c.m.visible) return;
            c.v.y -= 9.8 * dt; c.m.position.addScaledVector(c.v, dt); c.m.rotation.x += c.spin * dt; c.m.rotation.z += c.spin * 0.5 * dt;
            if (c.m.position.y < -1.6) c.m.visible = false; else alive++;
          });
          if (!alive) coinsLive = 0;
        }
        renderer.render(scene, camera);
      };
      if (reduce) { renderer.render(scene, camera); } else raf = requestAnimationFrame(loop);
      setReady(true);

      cleanup = () => {
        cancelAnimationFrame(raf); io.disconnect();
        window.removeEventListener('pointermove', onMove);
        renderer.domElement.removeEventListener('pointerdown', onDown);
        renderer.dispose(); renderer.domElement.remove();
      };
    }).catch(() => { /* sin CDN: se queda el logo plano */ });

    return () => { disposed = true; cleanup(); };
  }, [size, onTap]);

  return (
    <div className={className} ref={host} style={{ width: size, height: size, position: 'relative', margin: '0 auto', cursor: onTap ? 'pointer' : undefined }}
      role="img" aria-label="Pato de QuackPay">
      {!ready && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}><DuckMark size={Math.round(size * 0.45)} bg={false} /></div>}
    </div>
  );
}
