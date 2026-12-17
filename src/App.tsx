import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { mountRoom, type RoomHandle } from './room/mountRoom';

type Axes = { f: number; s: number; run: boolean };

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lookRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const axes = useRef<Axes>({ f: 0, s: 0, run: false });
  const room = useRef<RoomHandle | null>(null);
  const looking = useRef(false);
  const stickId = useRef<number | null>(null);
  const stickOrigin = useRef({ x: 0, y: 0 });
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('Открываем модели');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [entered, setEntered] = useState(false);
  const [caption, setCaption] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [watching, setWatching] = useState(false);

  useEffect(() => {
    axes.current.run = running;
  }, [running]);

  useEffect(() => {
    if (!canvasRef.current) return;
    let gone = false;
    let handle: RoomHandle | null = null;
    handle = mountRoom(canvasRef.current, {
      onProgress: (value, text) => {
        setProgress(value);
        setStatus(text);
      },
      onReady: () => setReady(true),
      onError: (message) => setError(message),
      onTarget: (text) => setCaption(text),
      onWatch: (on) => {
        setWatching(on);
        if (on && document.pointerLockElement) document.exitPointerLock();
      },
      getAxes: () => axes.current,
    });
    room.current = handle;
    if (new URLSearchParams(window.location.search).has('qa')) {
      setEntered(true);
      handle.setActive(true);
    }
    return () => {
      gone = true;
      handle?.dispose();
      room.current = null;
      void gone;
    };
  }, []);

  function enter() {
    if (!ready) return;
    setEntered(true);
    room.current?.setActive(true);
    lookRef.current?.focus();
  }

  function lookDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!entered) return;
    if (event.target instanceof Element && event.target.closest('[data-stick], [data-run]')) return;
    looking.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (event.pointerType === 'mouse') event.currentTarget.requestPointerLock();
  }

  function lookMove(event: ReactPointerEvent<HTMLDivElement>) {
    const locked = document.pointerLockElement === lookRef.current;
    if (looking.current || locked) room.current?.addLook(event.movementX, event.movementY);
  }

  function lookUp() {
    looking.current = false;
  }

  function stickDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.stopPropagation();
    stickId.current = event.pointerId;
    const rect = event.currentTarget.getBoundingClientRect();
    stickOrigin.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    event.currentTarget.setPointerCapture(event.pointerId);
    moveStick(event.clientX, event.clientY);
  }

  function moveStick(x: number, y: number) {
    const dx = x - stickOrigin.current.x;
    const dy = y - stickOrigin.current.y;
    const scale = Math.min(1, 46 / (Math.hypot(dx, dy) || 1));
    const sx = dx * scale;
    const sy = dy * scale;
    if (knobRef.current) knobRef.current.style.transform = `translate(${sx}px, ${sy}px)`;
    axes.current.s = sx / 46;
    axes.current.f = -sy / 46;
  }

  function stickMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (stickId.current === event.pointerId) moveStick(event.clientX, event.clientY);
  }

  function stickUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (stickId.current !== event.pointerId) return;
    stickId.current = null;
    axes.current.f = 0;
    axes.current.s = 0;
    if (knobRef.current) knobRef.current.style.transform = 'translate(0px, 0px)';
  }

  return (
    <main className="stage">
      <canvas ref={canvasRef} />
      <div
        ref={lookRef}
        className={entered && !watching ? 'look' : 'look is-off'}
        tabIndex={0}
        onPointerDown={lookDown}
        onPointerMove={lookMove}
        onPointerUp={lookUp}
        onPointerCancel={lookUp}
      />
      {entered && !watching ? <div className="reticle" /> : null}
      {entered && caption ? (
        <button type="button" className="caption" onClick={() => window.__controlsTest?.use()}>
          {caption}
        </button>
      ) : null}
      <div className="hud">
        <p className="hint-keys">WASD — шаг, Shift — бег, E — дверь, свет, телевизор и гардероб, V — вид. Лестница прижата к кирпичной стене и спускается вдоль стены холла.</p>
        <p className="hint-touch">Слева шаг, по экрану — взгляд</p>
      </div>
      <div
        className="stick"
        data-stick
        onPointerDown={stickDown}
        onPointerMove={stickMove}
        onPointerUp={stickUp}
        onPointerCancel={stickUp}
      >
        <div ref={knobRef} className="knob" />
      </div>
      <button type="button" className="run" data-run aria-pressed={running} onClick={() => setRunning((value) => !value)}>
        Быстрее
      </button>
      {entered ? null : (
        <div className="veil">
          <div className="card">
            <p className="eyebrow">квартира</p>
            <h1>Два этажа</h1>
            <p className="lead">
              {error ||
                'Справа от двери спальни дубовая лестница стоит вплотную к кирпичной стене и спускается вдоль стены холла на кухню.'}
            </p>
            <ul className="keys">
              <li>WASD — ходить</li>
              <li>Shift — быстрее</li>
              <li>мышь — смотреть</li>
              <li>E — дверь, свет, телевизор</li>
              <li>V — сменить вид</li>
            </ul>
            <div className="bar" aria-hidden="true">
              <span style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            <button type="button" onClick={enter} disabled={!ready || !!error}>
              {error ? 'Не вышло' : ready ? 'Войти в комнату' : status}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
