export type ScanPreprocessMode = "none" | "contrast" | "bw";

export async function preprocessScanPng(
  pngBytes: Uint8Array,
  mode: ScanPreprocessMode,
): Promise<Uint8Array> {
  if (mode === "none") {
    return pngBytes;
  }

  const blob = new Blob([new Uint8Array(pngBytes)], { type: "image/png" });
  const bitmap = await createImageBitmap(blob);

  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Konteks kanvas 2D tidak tersedia.");
    }

    ctx.drawImage(bitmap, 0, 0);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;

    if (mode === "contrast") {
      const factor = 1.5;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i] ?? 0;
        const g = data[i + 1] ?? 0;
        const b = data[i + 2] ?? 0;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const stretched = Math.max(
          0,
          Math.min(255, Math.round((lum - 128) * factor + 128)),
        );
        data[i] = stretched;
        data[i + 1] = stretched;
        data[i + 2] = stretched;
      }
    } else if (mode === "bw") {
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i] ?? 0;
        const g = data[i + 1] ?? 0;
        const b = data[i + 2] ?? 0;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const bw = lum >= 165 ? 255 : 0;
        data[i] = bw;
        data[i + 1] = bw;
        data[i + 2] = bw;
      }
    }

    ctx.putImageData(imageData, 0, 0);
    const outBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png"),
    );
    if (!outBlob) {
      return pngBytes;
    }
    return new Uint8Array(await outBlob.arrayBuffer());
  } finally {
    bitmap.close();
  }
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  const bytes = new Uint8Array(hashBuffer);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function generateVerificationQrDataUrl(
  payload: string,
): Promise<string> {
  const QRCode = await import("qrcode");
  return QRCode.toDataURL(payload, {
    width: 280,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#1c1f23",
      light: "#ffffff",
    },
  });
}
