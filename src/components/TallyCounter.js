"use client";
import { useEffect, useRef, useState } from "react";

/**
 * A register filling up, drawn the way a register has always been drawn:
 * four strokes and a slash through them, five at a time.
 *
 * This is the product in one picture — a class checking in, one scan at a
 * time — and it is the reason the product is called Tally. It animates only
 * while it is on screen, and holds still for anyone who has asked for less
 * motion.
 */
export default function TallyCounter({ total = 30, label = "students checked in" }) {
  const [count, setCount] = useState(0);
  const ref = useRef(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;

    const stillPreferred = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (stillPreferred) {
      setCount(total);
      return undefined;
    }

    let timer = null;
    const stop = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    // Students do not arrive on a metronome, so neither does the count.
    const step = () => {
      setCount((n) => (n >= total ? 0 : n + 1));
      timer = setTimeout(step, 160 + Math.random() * 280);
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          if (!timer) timer = setTimeout(step, 400);
        } else {
          stop();
        }
      },
      { threshold: 0.25 },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      stop();
    };
  }, [total]);

  const fullGroups = Math.floor(count / 5);
  const remainder = count % 5;
  const groups = [];
  for (let i = 0; i < fullGroups; i++) groups.push(5);
  if (remainder) groups.push(remainder);

  return (
    <div className="tally-counter" ref={ref}>
      <div className="tally-counter-head">
        <span className="tally-counter-value">
          {String(count).padStart(2, "0")}
          <i>/{total}</i>
        </span>
        <span className="tally-counter-label">{label}</span>
      </div>
      <div
        className="tally-counter-marks"
        role="img"
        aria-label={`${count} of ${total} students checked in`}
      >
        {groups.map((n, g) => (
          <span className="tally-group" key={g}>
            {Array.from({ length: Math.min(n, 4) }, (_, i) => (
              <i className="tally-stroke" key={i} />
            ))}
            {n === 5 ? <i className="tally-slash" /> : null}
          </span>
        ))}
        {count === 0 ? <span className="tally-empty">Waiting for the first scan…</span> : null}
      </div>
    </div>
  );
}
