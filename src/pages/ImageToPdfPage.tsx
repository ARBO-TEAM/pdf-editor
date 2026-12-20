import { ImageToPdfPanel } from "../components/ImageToPdfPanel";

export function ImageToPdfPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--c-ink)]">
          Gambar ke PDF
        </h1>
        <p className="text-sm text-[var(--c-ink-muted)]">
          Gabungkan banyak gambar PNG, JPG, atau WebP menjadi satu file PDF
          dengan kontrol ukuran kertas, margin, rotasi, dan kompresi secara
          lokal.
        </p>
      </div>

      <ImageToPdfPanel currentTool="/image-to-pdf" />
    </div>
  );
}
