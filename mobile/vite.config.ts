import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: { fs: { allow: ['.', fileURLToPath(new URL('../src', import.meta.url))] } },
  resolve: {
    dedupe: ['react', 'react-dom', 'fflate'],
    alias: {
      '@pro': fileURLToPath(new URL('../src/shared/sound', import.meta.url)),
      '@shared/sound': fileURLToPath(new URL('../src/shared/sound', import.meta.url)),
      '@shared/visualizer': fileURLToPath(new URL('../src/shared/visualizer.ts', import.meta.url)),
      '@visualizer': fileURLToPath(new URL('../src/visualizer', import.meta.url)),
      '@viz-ui': fileURLToPath(new URL('../src/components/Visualizer', import.meta.url)),
      '@wave-ui': fileURLToPath(new URL('../src/components/Timeline/WaveformCanvas.tsx', import.meta.url)),
      '@piano-ui': fileURLToPath(new URL('../src/components/BottomDrawer/InstrumentKeyboard.tsx', import.meta.url)),
      '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)),
      '@audio': fileURLToPath(new URL('./src/audio', import.meta.url)),
    },
  },
});
