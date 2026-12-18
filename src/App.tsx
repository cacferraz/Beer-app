import { useCallback, useEffect, useRef, useState } from "react";
import { BeerEngine } from "./beer";

type Mode = "pending" | "sensor" | "touch";

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<BeerEngine | null>(null);
  const modeRef = useRef<Mode>("pending");
  const gotSensorRef = useRef(false);
  const wakeRef = useRef<any>(null);
  const hudTimer = useRef<number>(0);
  const drag = useRef<{ x: number; moved: boolean } | null>(null);

  const [started, setStarted] = useState(false);
  const [mode, setMode] = useState<Mode>("pending");
  const [level, setLevel] = useState(0);
  const [filling, setFilling] = useState(false);
  const [hud, setHud] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);

  const setModeBoth = (m: Mode) => {
    modeRef.current = m;
    setMode(m);
  };

  /* ---------------------------- motor da cerveja --------------------------- */
  useEffect(() => {
    const engine = new BeerEngine(canvasRef.current!);
    engineRef.current = engine;
    engine.onLevel = (l, f) => {
      setLevel(l);
      setFilling(f);
    };
    engine.start();
    const onResize = () => engine.resize();
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    setCanFullscreen(!!document.documentElement.requestFullscreen);
    return () => {
      engine.stop();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);

  /* ------------------------------ tela sempre ligada ----------------------- */
  const requestWake = useCallback(async () => {
    try {
      const nav: any = navigator;
      if (nav.wakeLock && document.visibilityState === "visible") {
        wakeRef.current = await nav.wakeLock.request("screen");
      }
    } catch {
      /* ignorado */
    }
  }, []);

  useEffect(() => {
    if (!started) return;
    const onVis = () => {
      if (document.visibilityState === "visible") requestWake();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [started, requestWake]);

  /* ------------------------------- HUD ------------------------------------- */
  const showHud = useCallback((keep = false) => {
    setHud(true);
    window.clearTimeout(hudTimer.current);
    if (!keep) hudTimer.current = window.setTimeout(() => setHud(false), 5000);
  }, []);

  useEffect(() => {
    if (started && level === 0 && !filling) showHud(true);
  }, [level, filling, started, showHud]);

  /* ------------------------------ sensores --------------------------------- */
  const onOrientation = useCallback((e: DeviceOrientationEvent) => {
    if (e.beta == null || e.gamma == null) return;
    gotSensorRef.current = true;
    if (modeRef.current !== "sensor") setModeBoth("sensor");
    const b = (e.beta * Math.PI) / 180;
    const g = (e.gamma * Math.PI) / 180;
    // direção "para baixo" no referencial da tela
    engineRef.current?.setGravity(Math.cos(b) * Math.sin(g), Math.sin(b));
  }, []);

  const onMotion = useCallback((e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) return;
    const mag = Math.hypot(a.x, a.y, a.z);
    const eng = engineRef.current;
    // sacudir o celular vazio = encher de novo
    if (mag > 30 && eng && eng.level < 0.05) eng.refill();
  }, []);

  const start = async () => {
    let allowed = true;
    try {
      const DOE: any = (window as any).DeviceOrientationEvent;
      if (DOE && typeof DOE.requestPermission === "function") {
        const r = await DOE.requestPermission();
        allowed = r === "granted";
        const DME: any = (window as any).DeviceMotionEvent;
        if (allowed && DME && typeof DME.requestPermission === "function") {
          await DME.requestPermission().catch(() => null);
        }
      }
    } catch {
      allowed = false;
    }

    if (allowed) {
      window.addEventListener("deviceorientation", onOrientation);
      window.addEventListener("devicemotion", onMotion);
      window.setTimeout(() => {
        if (!gotSensorRef.current) setModeBoth("touch");
      }, 1500);
    } else {
      setModeBoth("touch");
    }

    try {
      await (screen.orientation as any)?.lock?.("portrait");
    } catch {
      /* nem todo navegador permite */
    }
    requestWake();
    engineRef.current?.refill();
    setStarted(true);
    showHud();
  };

  useEffect(
    () => () => {
      window.removeEventListener("deviceorientation", onOrientation);
      window.removeEventListener("devicemotion", onMotion);
    },
    [onOrientation, onMotion]
  );

  /* ------------------- modo toque/mouse: arraste para inclinar ------------- */
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("[data-ui]")) return;
    drag.current = { x: e.clientX, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !started) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 8) d.moved = true;
    if (d.moved && modeRef.current !== "sensor") {
      const a = Math.PI / 2 + dx / 110;
      engineRef.current?.setGravity(Math.cos(a), Math.sin(a));
    }
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || !started) return;
    if (!d.moved) {
      if (hud) setHud(false);
      else showHud();
    } else if (modeRef.current !== "sensor") {
      engineRef.current?.setGravity(0, 1); // volta para "em pé"
    }
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => null);
  };

  const pct = Math.round(level * 100);
  const empty = started && level === 0 && !filling;

  return (
    <div
      className="fixed inset-0 overflow-hidden bg-black text-white select-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <canvas ref={canvasRef} className="absolute inset-0 block" />

      {/* mensagem de copo vazio */}
      {empty && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 px-8 text-center">
          <div className="animate-pulse text-6xl drop-shadow-lg">🍻</div>
          <p className="text-2xl font-extrabold tracking-wide drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
            Saúde! Acabou.
          </p>
          <p className="text-sm text-amber-100/80 drop-shadow">Toque em “Encher” ou sacuda o celular</p>
        </div>
      )}

      {/* HUD */}
      <div
        data-ui
        className={`absolute inset-x-0 bottom-0 z-10 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-10 transition-all duration-300 ${
          started && hud ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0"
        }`}
        style={{ background: "linear-gradient(to top, rgba(0,0,0,0.75), rgba(0,0,0,0))" }}
      >
        <div className="mx-auto flex max-w-md flex-col gap-3">
          <div className="flex items-center justify-between text-sm text-amber-100/90">
            <span className="font-semibold">Nível do copo</span>
            <span className="tabular-nums">{pct}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-yellow-300 transition-[width] duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="flex gap-3">
            <button
              data-ui
              onClick={() => engineRef.current?.refill()}
              className="flex-1 rounded-2xl bg-gradient-to-b from-amber-400 to-amber-600 px-4 py-3 text-base font-bold text-amber-950 shadow-lg shadow-amber-900/40 active:scale-95"
            >
              🍺 Encher
            </button>
            {canFullscreen && (
              <button
                data-ui
                onClick={toggleFullscreen}
                className="rounded-2xl bg-white/15 px-4 py-3 text-base font-semibold backdrop-blur active:scale-95"
              >
                ⛶ Tela cheia
              </button>
            )}
          </div>
          <p className="text-center text-xs text-amber-100/60">
            {mode === "sensor"
              ? "Incline o celular para derramar • vire de ponta-cabeça para beber"
              : "Sem sensor de movimento: arraste o dedo/mouse para a lateral para inclinar o copo"}
          </p>
        </div>
      </div>

      {/* tela inicial */}
      {!started && (
        <div
          data-ui
          className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-6 bg-black/55 px-8 text-center backdrop-blur-md"
        >
          <div className="text-7xl drop-shadow-xl">🍺</div>
          <div>
            <h1 className="text-4xl font-black tracking-tight text-amber-300 drop-shadow-lg">Chopp na Tela</h1>
            <p className="mt-3 max-w-xs text-base leading-relaxed text-amber-50/85">
              Sua tela vira um copo de cerveja gelada. Incline para derramar… ou vire o celular e <b>beba tudo!</b>
            </p>
          </div>
          <button
            data-ui
            onClick={start}
            className="rounded-full bg-gradient-to-b from-amber-300 to-amber-500 px-10 py-4 text-lg font-extrabold text-amber-950 shadow-xl shadow-amber-500/30 transition active:scale-95"
          >
            Encher o copo
          </button>
          <p className="max-w-xs text-xs text-amber-100/50">
            Vamos pedir acesso ao sensor de movimento. Toque na tela a qualquer momento para ver as opções.
          </p>
        </div>
      )}
    </div>
  );
}
