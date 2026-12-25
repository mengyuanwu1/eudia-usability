import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === 'production' ? '/eudia-usability/' : '/',
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'firebase': ['firebase/app', 'firebase/auth', 'firebase/functions'],
          'study-surveys': ['./src/ExitSurvey.tsx', './src/ComparativeFeedback.tsx'],
          'philosopher-profiles': ['./src/philosopherIntroductions.ts', './src/philosopherPortraits.ts'],
        },
      },
    },
  },
}));
