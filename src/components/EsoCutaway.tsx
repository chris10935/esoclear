"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { siteContent } from "@/data/siteContent";
import { CUTAWAY_DESC, CUTAWAY_MORPHS, CUTAWAY_SVG } from "./cutawayData";

const { illustration } = siteContent.hero;

const MAX = 200;
const BALL_R = 20;
const BALL_START_Y = 190;
const BALL_END_Y = 725;
const LUMEN_PATH_INDEX = 133;
const clamp = (n: number) => Math.max(0, Math.min(MAX, n));
const smooth = (n: number) => n * n * (3 - 2 * n);

interface Drop {
  stopY: number;
  stalled: boolean;
  centerAt: (y: number) => number;
}

/** Samples the live lumen outline to find where it first becomes narrower than the ball. */
function measureLumen(path: SVGPathElement): Drop {
  const min: Record<number, number> = {};
  const max: Record<number, number> = {};
  const total = path.getTotalLength();
  const samples = 2400;
  for (let i = 0; i <= samples; i += 1) {
    const { x, y } = path.getPointAtLength((total * i) / samples);
    const row = Math.round(y);
    min[row] = Math.min(min[row] ?? Infinity, x);
    max[row] = Math.max(max[row] ?? -Infinity, x);
  }
  const span = (y: number) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let row = Math.round(y) - 2; row <= Math.round(y) + 2; row += 1) {
      lo = Math.min(lo, min[row] ?? Infinity);
      hi = Math.max(hi, max[row] ?? -Infinity);
    }
    return { lo, hi };
  };
  const centerAt = (y: number) => {
    const { lo, hi } = span(y);
    return Number.isFinite(lo) && Number.isFinite(hi) ? (lo + hi) / 2 : 200;
  };
  for (let y = BALL_START_Y; y <= BALL_END_Y; y += 2) {
    const { lo, hi } = span(y);
    if (hi - lo < BALL_R * 2 + 2) return { stopY: y, stalled: true, centerAt };
  }
  return { stopY: BALL_END_Y, stalled: false, centerAt };
}

function applyPosition(art: HTMLElement, paths: SVGPathElement[], value: number) {
  const n = clamp(value);
  const s = n < 100 ? 0 : 1;
  const weight = n / 100 - s;
  // Fixed control points stay in the text chunks; only the changing coordinates are interpolated.
  for (const [i, chunks, values] of CUTAWAY_MORPHS) {
    const l = values[s];
    const r = values[s + 1];
    let d = chunks[0];
    for (let j = 0; j < l.length; j += 1) {
      d += String(Math.round((l[j] + weight * (r[j] - l[j])) * 100) / 100) + chunks[j + 1];
    }
    paths[i].setAttribute("d", d);
  }
  art.querySelector("#esoc-injury")?.setAttribute("opacity", String(s === 0 ? weight : 1 - weight));
  art.querySelector("#esoc-scar")?.setAttribute("opacity", String(s === 0 ? 0 : weight));
}

function valueText(pos: number) {
  if (pos % 100 === 0) return illustration.stages[pos / 100].label;
  const s = pos < 100 ? 0 : 1;
  return `Between ${illustration.stages[s].label.toLowerCase()} and ${illustration.stages[s + 1].label.toLowerCase()}`;
}

export function EsoCutaway() {
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ball, setBall] = useState<{ x: number; y: number } | null>(null);
  const [dropResult, setDropResult] = useState<"passed" | "stalled" | null>(null);
  const artRef = useRef<HTMLDivElement>(null);
  const pathsRef = useRef<SVGPathElement[]>([]);
  const frame = useRef<number | null>(null);
  const ballFrame = useRef<number | null>(null);
  const posRef = useRef(0);

  const idx = Math.round(pos / 100);
  const rounded = Math.round(pos);

  useLayoutEffect(() => {
    const art = artRef.current;
    if (!art) return;
    if (pathsRef.current.length === 0) {
      pathsRef.current = [...art.querySelectorAll<SVGPathElement>("svg path")];
    }
    applyPosition(art, pathsRef.current, pos);
  }, [pos]);

  useEffect(() => {
    const svg = artRef.current?.querySelector("svg");
    if (!svg) return;
    svg.querySelector("title")!.textContent = illustration.stages[idx].label;
    svg.querySelector("desc")!.textContent = CUTAWAY_DESC[idx];
  }, [idx]);

  const move = useCallback((value: number) => {
    posRef.current = value;
    setPos(value);
  }, []);

  const resetBall = useCallback(() => {
    if (ballFrame.current !== null) cancelAnimationFrame(ballFrame.current);
    ballFrame.current = null;
    setBall(null);
    setDropResult(null);
  }, []);

  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setPlaying(false);
    resetBall();
  }, [resetBall]);

  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const dropBall = useCallback(() => {
    stop();
    const lumen = pathsRef.current[LUMEN_PATH_INDEX];
    if (!lumen) return;
    const { stopY, stalled, centerAt } = measureLumen(lumen);
    // A stalled ball rests just above the point where it no longer fits.
    const endY = stalled ? stopY - 10 : stopY;
    const finish = () => {
      ballFrame.current = null;
      setBall({ x: centerAt(endY), y: endY });
      setDropResult(stalled ? "stalled" : "passed");
    };
    if (reduced()) {
      finish();
      return;
    }
    const distance = endY - BALL_START_Y;
    const fall = 450 + Math.sqrt(Math.max(distance, 0)) * 42;
    const rebound = stalled ? 380 : 0;
    const epoch = performance.now();
    const step = (now: number) => {
      const elapsed = now - epoch;
      if (elapsed < fall) {
        const t = elapsed / fall;
        const y = BALL_START_Y + distance * t * t;
        setBall({ x: centerAt(y), y });
        ballFrame.current = requestAnimationFrame(step);
      } else if (elapsed < fall + rebound) {
        const u = (elapsed - fall) / rebound;
        const y = endY - 14 * Math.sin(Math.PI * u) * (1 - u);
        setBall({ x: centerAt(y), y });
        ballFrame.current = requestAnimationFrame(step);
      } else {
        finish();
      }
    };
    ballFrame.current = requestAnimationFrame(step);
  }, [stop]);

  const go = useCallback(
    (target: number) => {
      stop();
      const start = posRef.current;
      if (reduced() || start === target) {
        move(target);
        return;
      }
      const duration = Math.abs(start - target) > 105 ? 860 : 490;
      const epoch = performance.now();
      const advance = (now: number) => {
        const t = Math.min(1, Math.max(0, now - epoch) / duration);
        move(start + (target - start) * smooth(t));
        frame.current = t < 1 ? requestAnimationFrame(advance) : null;
      };
      frame.current = requestAnimationFrame(advance);
    },
    [move, stop],
  );

  const play = useCallback(() => {
    stop();
    setPlaying(true);
    move(0);
    const epoch = performance.now();
    const tick = (now: number) => {
      const t = (now - epoch) / 1000;
      const up = (s: number) =>
        reduced() ? Number(t >= s + 0.6) : smooth(Math.min(1, Math.max(0, (t - s) / 1.2)));
      const next = 100 * (up(1.6) + up(5.1));
      if (next !== posRef.current) move(next);
      if (t < 6.31) {
        frame.current = requestAnimationFrame(tick);
      } else {
        frame.current = null;
        setPlaying(false);
      }
    };
    frame.current = requestAnimationFrame(tick);
  }, [move, stop]);

  useEffect(() => {
    const id = requestAnimationFrame(play);
    return () => {
      cancelAnimationFrame(id);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      if (ballFrame.current !== null) cancelAnimationFrame(ballFrame.current);
    };
  }, [play]);

  const scrub = (value: number) => {
    stop();
    move(value);
  };

  return (
    <div className="eso">
      <section aria-label={illustration.ariaLabel}>
        <div className="eso-card">
          <div className="eso-row">
            <div className="eso-visual">
              <div
                ref={artRef}
                className="eso-anatomy"
                dangerouslySetInnerHTML={{ __html: CUTAWAY_SVG }}
              />
              <svg className="eso-overlay" aria-hidden="true" viewBox="0 0 400 820">
                <defs>
                  <radialGradient id="esoc-ball" cx="0.35" cy="0.3" r="0.75">
                    <stop offset="0" stopColor="#ffffff" />
                    <stop offset="0.35" stopColor="#7fd6d3" />
                    <stop offset="1" stopColor="#0b6b6a" />
                  </radialGradient>
                </defs>
                {ball ? (
                  <>
                    <circle cx={ball.x} cy={ball.y} r={BALL_R + 3} fill="#fff" opacity="0.55" />
                    <circle
                      cx={ball.x}
                      cy={ball.y}
                      r={BALL_R}
                      fill="url(#esoc-ball)"
                      stroke="#08504f"
                      strokeWidth="1.5"
                    />
                  </>
                ) : null}
              </svg>
              <svg className="eso-pin" aria-hidden="true" viewBox="0 0 106 36">
                <path d="M6 18H87" stroke="#126869" strokeWidth="1.7" strokeDasharray="2 3" />
                <circle cx="7" cy="18" r="5.5" fill="#087777" stroke="white" strokeWidth="2.5" />
                <circle cx="88" cy="18" r="15" fill="#087777" stroke="white" strokeWidth="2" />
                <text
                  x="88"
                  y="18"
                  fill="white"
                  fontWeight="700"
                  fontSize="15"
                  textAnchor="middle"
                  dy=".35em"
                >
                  {idx + 1}
                </text>
              </svg>
            </div>

            <div>
              <div className="eso-stages" role="group" aria-label={illustration.stageGroupLabel}>
                {illustration.stages.map((stage, i) => (
                  <button
                    key={stage.label}
                    type="button"
                    className="eso-stage"
                    aria-pressed={idx === i}
                    onClick={() => go(i * 100)}
                  >
                    <b>{i + 1}</b>
                    <span>
                      {stage.label}
                      <small>{stage.detail}</small>
                    </span>
                  </button>
                ))}
              </div>
              <div className="eso-actions">
                <button type="button" className="eso-trace" onClick={dropBall}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="5" cy="5" r="2.4" />
                    <circle cx="19" cy="19" r="2.4" />
                    <path d="M8 5 H16 A3.5 3.5 0 0 1 16 12 H8 A3.5 3.5 0 0 0 8 19 H16" />
                  </svg>
                  {illustration.traceLabel}
                </button>
                <span className="eso-status">{illustration.lumenStatus[idx]}</span>
                <p className="eso-note" aria-live="polite">
                  {dropResult ? illustration.traceMessages[dropResult] : ""}
                </p>
              </div>
            </div>
          </div>

          <div className="eso-controls">
            <div className="eso-guide">
              <strong>{illustration.sliderLabel}</strong>
              <span>{illustration.sliderHint}</span>
            </div>
            <input
              type="range"
              min={0}
              max={MAX}
              step={1}
              value={rounded}
              onChange={(event) => scrub(Number(event.target.value))}
              onPointerDown={stop}
              style={{ "--pos": `${pos / 2}%` } as React.CSSProperties}
              aria-label={illustration.sliderAriaLabel}
              aria-valuetext={valueText(rounded)}
            />
            <div className="eso-ticks" aria-hidden="true">
              {illustration.tickLabels.map((label, i) => (
                <span key={label} className={idx === i ? "on" : undefined}>
                  {label}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="eso-caption">
          <span>{illustration.caption}</span>
          <button type="button" className="eso-replay" onClick={playing ? stop : play}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 5v6h6M4 11a8.1 8.1 0 1 1 1.2 6" />
            </svg>
            <span>{playing ? "Stop" : "Replay"}</span>
          </button>
        </div>
      </section>
    </div>
  );
}
