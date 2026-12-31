/// <reference types="vite/client" />

import type { MuifyApi } from '../../shared/api';

declare global {
  interface Window {
    muify: MuifyApi;
  }
}

export {};
