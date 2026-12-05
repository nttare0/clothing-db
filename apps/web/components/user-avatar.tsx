"use client";

/**
 * Deterministic GitHub-style 5x5 symmetric identicon rendered as crisp SVG.
 * Generated purely in code from the user's id/email/username — no storage needed.
 */
function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function UserAvatar({
  seed,
  name,
  size = 32,
  className = "",
}: {
  seed: string;
  name?: string | null;
  size?: number;
  className?: string;
}) {
  const hash = hashSeed(seed || name || "clothflow");
  const hue = hash % 360;
  const fg = `hsl(${hue} 65% 48%)`;
  const bg = `hsl(${hue} 45% 94%)`;

  // 5x5 grid mirrored horizontally: 15 bits (3 columns x 5 rows)
  const cells: { x: number; y: number }[] = [];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 3; col++) {
      const bitIndex = row * 3 + col;
      if ((hash >>> bitIndex) & 1) {
        cells.push({ x: col, y: row });
        if (col < 2) {
          cells.push({ x: 4 - col, y: row });
        }
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 7 7"
      role="img"
      aria-label={name ? `${name} avatar` : "User avatar"}
      className={`shrink-0 rounded-md border border-border/60 ${className}`}
      style={{ backgroundColor: bg }}
    >
      {cells.map((c, i) => (
        <rect key={i} x={c.x + 1} y={c.y + 1} width={1} height={1} fill={fg} rx={0.15} />
      ))}
    </svg>
  );
}
