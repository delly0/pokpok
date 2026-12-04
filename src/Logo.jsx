import React from "react";

// Original logo: a foil pack with a little ghost in the middle. The tile colours follow the active theme.
export default function Logo({ size = 34 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: "var(--accent)" }} />
          <stop offset="1" style={{ stopColor: "var(--accent2)" }} />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill="url(#logo-g)" />
      <g dangerouslySetInnerHTML={{ __html: PACK }} />
    </svg>
  );
}

const PACK = `<path d="M19 8 L22 11 L25 8 L28 11 L31 8 L34 11 L37 8 L40 11 L43 8 L46 11 L46 54 L43 57 L40 54 L37 57 L34 54 L31 57 L28 54 L25 57 L22 54 L19 57 Z" fill="#6a45d6"/><path d="M19 38 L46 20 V27 L19 45 Z" fill="#fff" opacity=".12"/><path d="M24 44 V32 C24 25 28 21.5 32.5 21.5 C37 21.5 41 25 41 32 V44 Q38.9 40.8 36.75 44 Q34.6 40.8 32.5 44 Q30.4 40.8 28.25 44 Q26.1 40.8 24 44 Z" fill="#fff"/><ellipse cx="29.6" cy="31" rx="1.6" ry="2.3" fill="#4a2a7a"/><ellipse cx="35.4" cy="31" rx="1.6" ry="2.3" fill="#4a2a7a"/><ellipse cx="32.5" cy="36.2" rx="1.6" ry="1.3" fill="#4a2a7a"/><circle cx="27" cy="35" r="1.6" fill="#ff9ccb" opacity=".8"/><circle cx="38" cy="35" r="1.6" fill="#ff9ccb" opacity=".8"/><path d="M51 8l1.5 3.9 3.9 1.5-3.9 1.5L51 18.8l-1.5-3.9-3.9-1.5 3.9-1.5z" fill="#fff"/><circle cx="24" cy="50" r="1.3" fill="#ff9ccb"/><circle cx="41.5" cy="17" r="1.1" fill="#ff9ccb"/>`;
