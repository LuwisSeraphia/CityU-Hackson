import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { backendProxy } from './examples/backendProxy.js';
export default defineConfig(({mode})=>({
  root:fileURLToPath(new URL('./examples/',import.meta.url)),base:'./',
  server:{host:'127.0.0.1',port:5174,proxy:backendProxy(mode)},
  build:{target:'es2022',outDir:'../dist-demo',rollupOptions:{input:{
    office:fileURLToPath(new URL('./examples/index.html',import.meta.url)),
    model:fileURLToPath(new URL('./examples/model.html',import.meta.url)),
    planet:fileURLToPath(new URL('./examples/planet-engine-demo/index.html',import.meta.url)),
  }}},
}));
