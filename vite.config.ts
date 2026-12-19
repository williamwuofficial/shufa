import { defineConfig } from 'vite';

// Served from https://williamwuofficial.github.io/shufa/
export default defineConfig({ base: '/shufa/', build: { target: 'es2022' } });
