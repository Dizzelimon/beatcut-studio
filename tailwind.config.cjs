/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'rgb(var(--bc-bg, 18 18 22) / <alpha-value>)',
        panel: 'rgb(var(--bc-panel, 27 27 34) / <alpha-value>)',
        panel2: 'rgb(var(--bc-panel2, 35 35 44) / <alpha-value>)',
        line: 'rgb(var(--bc-line, 46 46 58) / <alpha-value>)',
        ink: 'rgb(var(--bc-ink, 236 236 243) / <alpha-value>)',
        mute: 'rgb(var(--bc-mute, 139 139 156) / <alpha-value>)',
        accent: 'rgb(var(--bc-accent, 124 92 255) / <alpha-value>)',
        track: {
          beat: '#FF7A3D',
          melody: '#3D9BFF',
          vocal: '#FF4FA3',
          sfx: '#FFC93D',
          jam: '#3DDC97',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace'],
      },
      borderRadius: {
        xl2: '14px',
      },
      boxShadow: {
        clip: '0 2px 8px rgba(0,0,0,0.35)',
      },
    },
  },
  plugins: [],
};
