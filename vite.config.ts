import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

function omitOversizedOrtWasm(): Plugin {
  return {
    name: "omit-oversized-ort-wasm",
    generateBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (fileName.includes("ort-wasm") && fileName.endsWith(".wasm")) {
          delete bundle[fileName];
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), omitOversizedOrtWasm()],
  optimizeDeps: {
    exclude: [
      "@mssio/qpdf-wasm",
      "onnxruntime-web",
      "@huggingface/transformers",
    ],
  },
  worker: {
    format: "es",
  },
  build: {
    target: "es2022",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("@mssio/qpdf-wasm")) return "qpdf-wasm";
          if (id.includes("ppu-indra-ocr") || id.includes("onnxruntime-web"))
            return "indra-ocr";
          if (id.includes("@huggingface/transformers"))
            return "hf-transformers";
          if (id.includes("pdfjs-dist")) return "pdfjs";
          if (id.includes("pdf-lib")) return "pdf-lib";
        },
      },
    },
  },
});
