/** Illustration only: intentionally not an attendance token. */
export default function DemoQR({ variant = 0 }) {
  const modules = [];
  for (let y = 0; y < 25; y++) {
    for (let x = 0; x < 25; x++) {
      if ((x < 8 && y < 8) || (x > 16 && y < 8) || (x < 8 && y > 16)) continue;
      if ((x * 13 + y * 7 + x * y * 3 + variant * (x + y)) % 11 < 5)
        modules.push(
          <rect
            key={`${x}-${y}`}
            x={x + 2}
            y={y + 2}
            width="1"
            height="1"
            rx=".12"
          />,
        );
    }
  }
  return (
    <svg
      viewBox="0 0 29 29"
      className="demo-qr"
      role="img"
      aria-label="Illustration of an attendance QR code"
    >
      <rect width="29" height="29" fill="white" />
      <g fill="currentColor">
        {modules}
        {[
          [2, 2],
          [20, 2],
          [2, 20],
        ].map(([x, y]) => (
          <g key={`${x}-${y}`}>
            <rect x={x} y={y} width="7" height="7" rx=".7" />
            <rect
              x={x + 1}
              y={y + 1}
              width="5"
              height="5"
              rx=".3"
              fill="white"
            />
            <rect x={x + 2} y={y + 2} width="3" height="3" rx=".2" />
          </g>
        ))}
      </g>
    </svg>
  );
}
