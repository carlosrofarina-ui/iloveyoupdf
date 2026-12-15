"use client";
import { useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import * as THREE from "three";

import { actAt, sheetPose } from "@/lib/hero/choreo";

/**
 * "Living document": printed PDF sheets act out the tools on a loop (fan → merge → split → compress,
 * see lib/hero/choreo), with the brand symbol floating in front. Pointer (or device tilt) steers the
 * whole scene; scrolling folds the sheets back into one stack.
 */
const SHEETS = 7;

type Input = { x: number; y: number; scroll: number };

/** A printed page drawn once on a canvas: title bar, text lines, an image block. */
function usePageTexture(dark: boolean) {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 192; c.height = 256;
    const g = c.getContext("2d")!;
    g.fillStyle = dark ? "#24304a" : "#ffffff"; g.fillRect(0, 0, 192, 256);
    g.fillStyle = "#ff2d46"; g.fillRect(18, 20, 92, 12);
    g.fillStyle = dark ? "rgba(255,255,255,.28)" : "rgba(27,37,57,.22)";
    for (let k = 0; k < 13; k++) g.fillRect(18, 48 + k * 13, k % 4 === 3 ? 96 : 156, 5);
    g.fillStyle = dark ? "rgba(255,107,91,.45)" : "rgba(255,107,91,.35)"; g.fillRect(18, 222, 70, 18);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [dark]);
}

function Sheet({ i, input, page }: { i: number; input: React.RefObject<Input>; page: THREE.Texture }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    const t = clock.elapsedTime;
    const p = sheetPose(i, SHEETS - 1, actAt(t), t, input.current.scroll);
    const k = 0.05;
    m.position.x += (p.x - m.position.x) * k;
    m.position.y += (p.y + Math.sin(t * 0.8 + i) * 0.04 - m.position.y) * k;
    m.position.z += (p.z - 0.4 - m.position.z) * k;
    m.rotation.x += (p.rx - m.rotation.x) * k;
    m.rotation.y += (p.ry - m.rotation.y) * k;
    m.rotation.z += (p.rz - m.rotation.z) * k;
    m.scale.y += (p.sy - m.scale.y) * k;
  });
  return (
    <mesh ref={ref} position={[0, 0, -i * 0.2]}>
      <planeGeometry args={[1.5, 2]} />
      <meshStandardMaterial map={page} emissive="#ffffff" emissiveMap={page} emissiveIntensity={0.45} roughness={0.55} metalness={0.05} side={THREE.DoubleSide} transparent opacity={0.94} />
    </mesh>
  );
}

/** The brand symbol, floating in front of the sheets. */
function Badge({ symbol }: { symbol: THREE.Texture }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    const t = clock.elapsedTime;
    m.position.y = 0.55 + Math.sin(t * 1.1) * 0.08;
    m.rotation.y = Math.sin(t * 0.6) * 0.35;
  });
  return (
    <mesh ref={ref} position={[0.75, 0.55, 1.1]}>
      <planeGeometry args={[0.85, 0.85]} />
      <meshStandardMaterial map={symbol} transparent roughness={0.3} side={THREE.DoubleSide} />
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
  const page = usePageTexture(dark);
  return (
    <Rig input={input}>
      {Array.from({ length: SHEETS - 1 }, (_, i) => <Sheet key={i} i={i} input={input} page={page} />)}
      <Badge symbol={symbol} />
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
      {/* coral rim light from behind: outlines the sheets as they move */}
      <pointLight position={[0, 1, -3]} intensity={dark ? 14 : 9} color="#ff2d46" />
      <Stack input={input} dark={dark} />
    </Canvas>
  );
}
