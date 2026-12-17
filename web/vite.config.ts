import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Base relativa: a mesma build funciona em /ProjetoAI-LPO/ no GitHub
// Pages e em qualquer subpasta, sem acoplar ao nome do repositório.
export default defineConfig({
  base: './',
  plugins: [react()],
});
