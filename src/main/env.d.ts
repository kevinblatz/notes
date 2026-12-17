/// <reference types="electron-vite/node" />

// A file read as text at build time (the TradingView indicator's code).
declare module '*?raw' {
  const text: string
  export default text
}
