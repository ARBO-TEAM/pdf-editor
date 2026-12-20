import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { APP_ROUTES } from "../src/routes";

interface ManifestIcon {
  src: string;
  sizes?: string;
  type?: string;
  purpose?: string;
}

interface ManifestShortcut {
  name: string;
  short_name?: string;
  description?: string;
  url: string;
  icons?: ManifestIcon[];
}

interface WebManifest {
  id?: string;
  name?: string;
  short_name?: string;
  lang?: string;
  display?: string;
  background_color?: string;
  theme_color?: string;
  icons: ManifestIcon[];
  shortcuts: ManifestShortcut[];
}

const PUBLIC_DIR = resolve(import.meta.dir, "../public");
const MANIFEST_PATH = resolve(PUBLIC_DIR, "manifest.json");
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function readManifest(): WebManifest {
  return JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as WebManifest;
}

function resolvePublicAsset(src: string): string {
  const cleanPath = src.split(/[?#]/)[0] ?? src;
  return resolve(PUBLIC_DIR, cleanPath.replace(/^\/+/, ""));
}

function readPngDimensions(filePath: string): {
  width: number;
  height: number;
} {
  const bytes = readFileSync(filePath);
  expect(bytes.length).toBeGreaterThanOrEqual(24);
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    expect(bytes[i]).toBe(PNG_SIGNATURE[i]);
  }
  const chunkType = bytes.subarray(12, 16).toString("ascii");
  expect(chunkType).toBe("IHDR");
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

describe("PWA manifest", () => {
  test("defines required core metadata and theme fields", () => {
    const manifest = readManifest();
    expect(typeof manifest.id).toBe("string");
    expect(manifest.id?.length).toBeGreaterThan(0);
    expect(typeof manifest.name).toBe("string");
    expect(manifest.name?.length).toBeGreaterThan(0);
    expect(typeof manifest.short_name).toBe("string");
    expect(manifest.short_name?.length).toBeGreaterThan(0);
    expect(manifest.lang).toBe("id");
    expect(manifest.display).toBe("standalone");
    expect(manifest.background_color).toBe("#f6f5f1");
    expect(manifest.theme_color).toBe("#f6f5f1");
  });

  test("references existing public icon files and valid PNG IHDR dimensions", () => {
    const manifest = readManifest();
    expect(manifest.icons.length).toBeGreaterThan(0);

    for (const icon of manifest.icons) {
      const iconPath = resolvePublicAsset(icon.src);
      expect(existsSync(iconPath)).toBe(true);
      if (icon.type === "image/png" && icon.sizes) {
        const match = /^(\d+)x(\d+)$/.exec(icon.sizes);
        expect(match).not.toBeNull();
        if (match) {
          const dims = readPngDimensions(iconPath);
          expect(dims.width).toBe(Number(match[1]));
          expect(dims.height).toBe(Number(match[2]));
        }
      }
    }

    const expectedPngAssets: Array<{
      file: string;
      width: number;
      height: number;
    }> = [
      { file: "icon-192.png", width: 192, height: 192 },
      { file: "icon-512.png", width: 512, height: 512 },
      { file: "icon-maskable-512.png", width: 512, height: 512 },
      { file: "apple-touch-icon.png", width: 180, height: 180 },
      { file: "og-image.png", width: 1200, height: 630 },
    ];

    for (const asset of expectedPngAssets) {
      const filePath = resolve(PUBLIC_DIR, asset.file);
      expect(existsSync(filePath)).toBe(true);
      expect(readPngDimensions(filePath)).toEqual({
        width: asset.width,
        height: asset.height,
      });
    }
  });

  test("maps every shortcut pathname to an existing APP_ROUTES entry", () => {
    const manifest = readManifest();
    const validPaths = new Set(APP_ROUTES.map((route) => route.path));
    expect(manifest.shortcuts.length).toBeGreaterThan(0);

    for (const shortcut of manifest.shortcuts) {
      const parsed = new URL(shortcut.url, "https://pdf-studio.local");
      expect(validPaths.has(parsed.pathname)).toBe(true);
      for (const icon of shortcut.icons ?? []) {
        expect(existsSync(resolvePublicAsset(icon.src))).toBe(true);
      }
    }
  });
});
