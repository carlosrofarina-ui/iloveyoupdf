"use client";
import { useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import * as THREE from "three";

/**
 * "Document lab": a loose stack of translucent PDF sheets. They fan out around the
 * brand symbol and, as the page scrolls, gather and compress back into one sheet.
 * Pointer (or device tilt) steers the whole stack.
 */
const SHEETS = 7;

type Input = { x: number; y: number; scroll: number };

function Sheet({ i, input, symbol, dark }: { i: number; input: React.RefObject<Input>; symbol: THREE.Texture; dark: boolean }) {
  const ref = useRef<THREE.Mesh>(null);
  const seed = useMemo(() => ({ a: (i / SHEETS) * Math.PI * 2, s: 0.6 + ((i * 37) % 10) / 25 }), [i]);
  const front = i === 0;
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    const t = clock.elapsedTime;
    const spread = 1 - Math.min(1, input.current.scroll * 1.6); // scroll compresses the fan
    const fan = front ? 0 : spread;
    const r = 1.9 * fan;
    const tx = Math.cos(seed.a + t * 0.12 * seed.s) * r * 1.25;
    const ty = Math.sin(seed.a + t * 0.12 * seed.s) * r * 0.62;
    const tz = front ? 0.9 : -0.4 - i * 0.42 * (0.3 + fan); // deep stack: parallax reads clearly
    m.position.x += (tx - m.position.x) * 0.06;
    m.position.y += (ty + Math.sin(t * 0.8 + i) * 0.06 - m.position.y) * 0.06;
    m.position.z += (tz - m.position.z) * 0.06;
    m.rotation.z += ((front ? 0 : Math.sin(seed.a) * 0.5 * fan) - m.rotation.z) * 0.06;
    m.rotation.y += ((front ? 0 : Math.cos(seed.a + t * 0.2) * 0.6 * fan) - m.rotation.y) * 0.06;
  });
  const color = front ? "#ffffff" : i % 2 ? "#ff6b5b" : "#ff2d46";
  return (
    <mesh ref={ref} position={[0, 0, -i * 0.2]}>
      <planeGeometry args={[1.5, 2]} />
      <meshPhysicalMaterial
        color={color}
        map={front ? symbol : null}
        transparent
        opacity={front ? 1 : dark ? 0.42 : 0.32}
        roughness={0.25}
        transmission={front ? 0 : 0.4}
        side={THREE.DoubleSide}
        emissive={front ? "#000000" : color}
        emissiveIntensity={dark ? 0.35 : 0.12}
      />
    </mesh>
  );
}

function Particles({ dark }: { dark: boolean }) {
  const pts = useRef<THREE.Points>(null);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const n = 420, a = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      a[k * 3] = (Math.random() - 0.5) * 9;
      a[k * 3 + 1] = (Math.random() - 0.5) * 6;
      a[k * 3 + 2] = (Math.random() - 0.5) * 7 - 1.5;
    }
    g.setAttribute("position", new THREE.BufferAttribute(a, 3));
    return g;
  }, []);
  useFrame((_, d) => { if (pts.current) { pts.current.rotation.y += d * 0.03; pts.current.rotation.x += d * 0.01; } });
  return (
    <points ref={pts} geometry={geo}>
      <pointsMaterial size={0.035} color={dark ? "#ff8a7d" : "#ff2d46"} transparent opacity={0.7} sizeAttenuation />
    </points>
  );
}

function Rig({ input, children }: { input: React.RefObject<Input>; children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  const { viewport } = useThree();
  const scale = Math.min(1.25, viewport.width / 4.6);
  useFrame(() => {
    const o = g.current;
    if (!o) return;
    o.rotation.y += (input.current.x * 0.7 - o.rotation.y) * 0.05;
    o.rotation.x += (-input.current.y * 0.45 - o.rotation.x) * 0.05;
    o.position.x += (input.current.x * 0.35 - o.position.x) * 0.05;
    o.position.y += (-input.current.y * 0.25 - o.position.y) * 0.05;
  });
  return <group ref={g} scale={scale}>{children}</group>;
}

function Stack({ input, dark }: { input: React.RefObject<Input>; dark: boolean }) {
  const symbol = useTexture("/brand-symbol.webp");
  symbol.colorSpace = THREE.SRGBColorSpace;
  return (
    <Rig input={input}>
      {Array.from({ length: SHEETS }, (_, i) => <Sheet key={i} i={i} input={input} symbol={symbol} dark={dark} />)}
      <Particles dark={dark} />
    </Rig>
  );
}

export default function HeroScene({ input, dark, active = true }: { input: React.RefObject<Input>; dark: boolean; active?: boolean }) {
  return (
    <Canvas frameloop={active ? "always" : "never"} dpr={[1, 1.75]} camera={{ position: [0, 0, 5], fov: 45 }} gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}>
      <ambientLight intensity={1.1} />
      <directionalLight position={[3, 4, 5]} intensity={1.4} />
      <pointLight position={[-3, -2, 2]} intensity={8} color="#ff6b5b" />
      <Stack input={input} dark={dark} />
    </Canvas>
  );
}
