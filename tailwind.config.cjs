/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#121216',
        panel: '#1B1B22',
        panel2: '#23232C',
        line: '#2E2E3A',
        ink: '#ECECF3',
        mute: '#8B8B9C',
        accent: '#7C5CFF',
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
