import { useCallback, useEffect, useRef, useState } from "react";
import { BeerEngine } from "./beer";

type Mode = "pending" | "sensor" | "touch";

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<BeerEngine | null>(null);
  const modeRef = useRef<Mode>("pending");
  const gotSensorRef = useRef(false);
  const wakeRef = useRef<WakeLockSentinel | null>(null);
  const mountedRef = useRef(false);
  const sensorTimer = useRef<number>(0);
  const startingRef = useRef(false);
  const hudTimer = useRef<number>(0);
  const drag = useRef<{ x: number; moved: boolean } | null>(null);

  const [started, setStarted] = useState(false);
  const [starting, setStarting] = useState(false);
  const [motionAvailable, setMotionAvailable] = useState(false);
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
    mountedRef.current = true;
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
      mountedRef.current = false;
      window.clearTimeout(hudTimer.current);
      window.clearTimeout(sensorTimer.current);
      void wakeRef.current?.release();
      wakeRef.current = null;
      engineRef.current = null;
      engine.stop();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);

  useEffect(() => {
    if (started) rootRef.current?.focus();
  }, [started]);

  /* ------------------------------ tela sempre ligada ----------------------- */
  const requestWake = useCallback(async () => {
    try {
      if (navigator.wakeLock && document.visibilityState === "visible" && !wakeRef.current) {
        const lock = await navigator.wakeLock.request("screen");
        if (!mountedRef.current) {
          await lock.release();
          return;
        }
        wakeRef.current = lock;
        lock.addEventListener("release", () => {
          if (wakeRef.current === lock) wakeRef.current = null;
        });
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
    setMotionAvailable(true);
    const mag = Math.hypot(a.x, a.y, a.z);
    const eng = engineRef.current;
    // sacudir o celular vazio = encher de novo
    if (mag > 30 && eng && eng.level < 0.05) eng.refill();
  }, []);

  const start = async () => {
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    // Invoke both permission requests during the original user gesture.
    const orientation = window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {
      requestPermission?: () => Promise<string>;
    };
    const motion = window.DeviceMotionEvent as typeof DeviceMotionEvent & {
      requestPermission?: () => Promise<string>;
    };
    const ask = (request?: () => Promise<string>) => {
      try { return request ? request().catch(() => "denied") : Promise.resolve("granted"); }
      catch { return Promise.resolve("denied"); }
    };
    const orientationPermission = ask(orientation?.requestPermission?.bind(orientation));
    const motionPermission = ask(motion?.requestPermission?.bind(motion));
    const [orientationResult, motionResult] = await Promise.all([orientationPermission, motionPermission]);
    if (!mountedRef.current) return;

    if (orientation && orientationResult === "granted") {
      window.addEventListener("deviceorientation", onOrientation);
      sensorTimer.current = window.setTimeout(() => {
        if (!gotSensorRef.current) setModeBoth("touch");
      }, 1500);
    } else {
      setModeBoth("touch");
    }
    if (motion && motionResult === "granted") {
      window.addEventListener("devicemotion", onMotion);
      // Only advertise shaking after receiving an actual motion event.
    }

    try {
      await (screen.orientation as ScreenOrientation & { lock?: (orientation: string) => Promise<void> })?.lock?.("portrait");
    } catch {
      /* nem todo navegador permite */
    }
    if (!mountedRef.current) return;
    void requestWake();
    engineRef.current?.refill();
    setStarted(true);
    setStarting(false);
    startingRef.current = false;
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
    e.currentTarget.setPointerCapture(e.pointerId);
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

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!started || modeRef.current === "sensor" || (e.target as HTMLElement).closest("button")) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const angle = Math.PI / 2 + (e.key === "ArrowLeft" ? -1 : 1);
      engineRef.current?.setGravity(Math.cos(angle), Math.sin(angle));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      showHud();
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
      ref={rootRef}
      className="fixed inset-0 overflow-hidden bg-black text-white select-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={onPointerUp}
      onKeyDown={onKeyDown}
      onKeyUp={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") engineRef.current?.setGravity(0, 1);
      }}
      tabIndex={started ? 0 : -1}
      aria-label="Copo de cerveja. Use as setas para inclinar e Enter para mostrar as opções."
    >
      <canvas ref={canvasRef} className="absolute inset-0 block" />

      {/* mensagem de copo vazio */}
      {empty && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 px-8 text-center">
          <div className="animate-pulse text-6xl drop-shadow-lg">🍻</div>
          <p className="text-2xl font-extrabold tracking-wide drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
            Saúde! Acabou.
          </p>
          <p className="text-sm text-amber-100/80 drop-shadow">Toque em “Encher”{motionAvailable ? " ou sacuda o celular" : ""}</p>
        </div>
      )}

      {/* HUD */}
      <div
        data-ui
        inert={!started || !hud}
        aria-hidden={!started || !hud}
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
              : "Sem sensor de orientação: arraste ou use as setas para inclinar o copo"}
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
            disabled={starting}
            className="rounded-full bg-gradient-to-b from-amber-300 to-amber-500 px-10 py-4 text-lg font-extrabold text-amber-950 shadow-xl shadow-amber-500/30 transition active:scale-95"
          >
            {starting ? "A iniciar…" : "Encher o copo"}
          </button>
          <p className="max-w-xs text-xs text-amber-100/50">
            Vamos pedir acesso ao sensor de movimento. Toque na tela a qualquer momento para ver as opções.
          </p>
        </div>
      )}
    </div>
  );
}
