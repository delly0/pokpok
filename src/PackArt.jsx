import React, { useState } from "react";

function hash(s) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

function wrap(text, max = 11) {
  const words = text.replace(/[:()]/g, "").split(/\s+/);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > max && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = (cur + " " + w).trim();
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}

function crimp(y0, y1, reverse) {
  const pts = [];
  for (let i = 0; i <= 20; i++) pts.push([i * 6, i % 2 ? y0 : y1]);
  if (reverse) pts.reverse();
  return pts.map(([x, y]) => `L${x} ${y}`).join(" ");
}

// A generated, original foil-pack illustration. If release.image is set,
// that picture is shown instead.
export default function PackArt({ release, width = 120 }) {
  const [broken, setBroken] = useState(false);
  if (release.image && !broken) {
    return <img className="pack-img" src={release.image} alt={release.name} width={width} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  }
  const h = hash(release.id) % 360;
  const h2 = (h + 55) % 360;
  const lines = wrap(release.name);
  const gid = `pk-${release.id}`;
  const height = (width * 170) / 120;
  const body = `M0 8 ${crimp(2, 8, false)} L120 162 ${crimp(168, 162, true)} Z`;
  return (
    <svg className="pack" width={width} height={height} viewBox="0 0 120 170" role="img" aria-label={`${release.name} pack illustration`}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={`hsl(${h} 85% 70%)`} />
          <stop offset="1" stopColor={`hsl(${h2} 80% 60%)`} />
        </linearGradient>
      </defs>
      <path d={body} fill={`url(#${gid})`} />
      <path d="M-10 120 L70 -10 L110 -10 L20 170 Z" fill="#fff" opacity=".16" />
      <path d="M96 24l2.4 6.2L105 32.6l-6.6 2.4L96 41.2l-2.4-6.2L87 32.6l6.6-2.4z" fill="#fff" opacity=".9" />
      <path d="M18 134l1.6 4.2L24 140l-4.4 1.6L18 146l-1.6-4.4L12 140l4.4-1.8z" fill="#fff" opacity=".8" />
      {lines.map((line, i) => (
        <text key={i} x="60" y={64 + i * 16 - (lines.length - 1) * 6} textAnchor="middle" fill="#fff" fontSize="13" fontWeight="800" fontFamily="Nunito, system-ui, sans-serif">
          {line}
        </text>
      ))}
      <text x="60" y="154" textAnchor="middle" fill="#fff" opacity=".85" fontSize="8" fontWeight="800" fontFamily="Nunito, system-ui, sans-serif" letterSpacing="1.5">
        {release.type.toUpperCase()}
      </text>
    </svg>
  );
}
