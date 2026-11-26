import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, open: false },
  build: {
    rollupOptions: {
      output: {
        manualChunks: { ethers: ["ethers"], xlsx: ["xlsx"], react: ["react", "react-dom"] },
      },
    },
  },
});
