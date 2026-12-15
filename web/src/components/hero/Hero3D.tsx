"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { canRun3D } from "@/lib/capability";

// three.js stays out of the initial bundle: fetched only after the page is idle on capable devices
const HeroScene = dynamic(() => import("./HeroScene"), { ssr: false });

type Input = { x: number; y: number; scroll: number };

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { return false; }
}

/** Static paper stack, shown first, without WebGL, with reduced motion and on weak devices. */
function Fallback() {
  return (
    <div className="paper-stack" aria-hidden>
      <span /><span /><span />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand-symbol.webp" alt="" width={120} height={120} />
    </div>
  );
}

export function Hero3D() {
  const input = useRef<Input>({ x: 0, y: 0, scroll: 0 });
  const [live, setLive] = useState(false);
  const [shown, setShown] = useState(false);
  const [dark, setDark] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [visible, setVisible] = useState(true);
  const stage = useRef<HTMLDivElement>(null);

  // pause the render loop when the hero scrolls away or the tab is hidden
  useEffect(() => {
    if (!live || !stage.current) return;
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting));
    io.observe(stage.current);
    const vis = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", vis);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", vis); };
  }, [live]);

  useEffect(() => {
    const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    const ok = canRun3D({
      webgl: hasWebGL(),
      reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      cores: nav.hardwareConcurrency,
      memoryGb: nav.deviceMemory,
      saveData: nav.connection?.saveData,
    });
    if (!ok) return;
    const start = () => setLive(true);
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const id = w.requestIdleCallback ? w.requestIdleCallback(start, { timeout: 2500 }) : window.setTimeout(start, 1200);
    return () => { if (!w.requestIdleCallback) clearTimeout(id); };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setDark(root.classList.contains("dark"));
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    if (!live) return;
    const move = (e: PointerEvent) => {
      input.current.x = (e.clientX / innerWidth) * 2 - 1;
      input.current.y = (e.clientY / innerHeight) * 2 - 1;
    };
    const tilt = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      input.current.x = Math.max(-1, Math.min(1, e.gamma / 30));
      input.current.y = Math.max(-1, Math.min(1, (e.beta - 45) / 30));
    };
    const scroll = () => { input.current.scroll = Math.min(1, scrollY / innerHeight); };
    addEventListener("pointermove", move, { passive: true });
    addEventListener("deviceorientation", tilt, { passive: true });
    addEventListener("scroll", scroll, { passive: true });
    return () => {
      removeEventListener("pointermove", move);
      removeEventListener("deviceorientation", tilt);
      removeEventListener("scroll", scroll);
    };
  }, [live]);

  useEffect(() => {
    if (!live) return;
    const id = setTimeout(() => setShown(true), 300);
    return () => clearTimeout(id);
  }, [live]);

  return (
    <div ref={stage} className="hero-stage" aria-hidden>
      <div className={`transition-opacity duration-700 ${shown ? "opacity-0" : "opacity-100"}`}><Fallback /></div>
      {live && (
        <div className={`absolute inset-0 transition-opacity duration-700 ${shown ? "opacity-100" : "opacity-0"}`}>
          <HeroScene input={input} dark={dark} active={onScreen && visible} />
        </div>
      )}
    </div>
  );
}
