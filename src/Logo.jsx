import React from "react";

// Original logo: a sparkle over radar rings. Colours follow the active theme.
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
      <circle cx="32" cy="35" r="17" fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth="3" />
      <circle cx="32" cy="35" r="8" fill="none" stroke="#fff" strokeOpacity=".85" strokeWidth="3" />
      <path d="M32 5l3.2 8.4L44 16.6l-8.8 3.2L32 28.2l-3.2-8.4L20 16.6l8.8-3.2z" fill="#fff" />
    </svg>
  );
}
