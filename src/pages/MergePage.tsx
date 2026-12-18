import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FileText,
  FolderPlus,
  Layers,
  Loader2,
  PackageCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import { useActiveDocument } from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import {
  checkLpseSizeCompliance,
  formatBatesLabel,
  formatFileSizeMb,
  INDONESIAN_PHO_FHO_PACK_SLOTS,
  INDONESIAN_TENDER_PACK_SLOTS,
  LPSE_LIMITS_MB,
} from "../lib/indonesian-standards";
import { dataPackConfigSchema, pdfFileSchema } from "../lib/schemas";
import { applyPdfOutlines } from "../lib/pdf-outlines";
import { buildTenderPackPdf, type PackSlotInputItem } from "../lib/tender-pack";

type MergeTab = "free" | "pack";

interface MergeItem extends PackSlotInputItem {
  id: string;
  sizeKb: number;
}

async function readPdfEntries(
  entries: Array<{ name: string; buffer: ArrayBuffer }>,
): Promise<MergeItem[]> {
  const nextItems: MergeItem[] = [];
  for (const entry of entries) {
    const doc = await PDFDocument.load(entry.buffer);
    nextItems.push({
      id: `${entry.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: entry.name,
      buffer: entry.buffer,
      pageCount: doc.getPageCount(),
      sizeKb: Math.max(1, Math.round(entry.buffer.byteLength / 1024)),
    });
  }
  return nextItems;
}

export function MergePage() {
  const { confirm } = useConfirm();
  const { activeDoc } = useActiveDocument();
  const [activeTab, setActiveTab] = useState<MergeTab>("free");

  const [items, setItems] = useState<MergeItem[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [freeAddOutlines, setFreeAddOutlines] = useState(true);
  const [packAddOutlines, setPackAddOutlines] = useState(true);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);
  const [mergedPageCount, setMergedPageCount] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [slotFiles, setSlotFiles] = useState<Record<string, MergeItem[]>>({});
  const [loadingSlotId, setLoadingSlotId] = useState<string | null>(null);
  const [isBuildingPack, setIsBuildingPack] = useState(false);
  const [packOutputBytes, setPackOutputBytes] = useState<Uint8Array | null>(
    null,
  );
  const [packPageCount, setPackPageCount] = useState<number>(0);

  const packForm = useZodForm(dataPackConfigSchema, {
    packType: "lpse",
    batesPrefix: "LELANG",
    batesStart: 1,
    addToc: true,
    addDividers: true,
    addPageNumbers: true,
    lpseLimitMb: LPSE_LIMITS_MB.strict,
  });

  const activeSlots = useMemo(
    () =>
      packForm.values.packType === "lpse"
        ? INDONESIAN_TENDER_PACK_SLOTS
        : INDONESIAN_PHO_FHO_PACK_SLOTS,
    [packForm.values.packType],
  );

  const appendBuffers = async (
    entries: Array<{ name: string; buffer: ArrayBuffer }>,
  ) => {
    setIsAdding(true);
    setErrorMsg(null);
    setOutputBytes(null);
    try {
      const nextItems = await readPdfEntries(entries);
      setItems((prev) => [...prev, ...nextItems]);
      toast.success(`${nextItems.length} file PDF ditambahkan ke daftar.`);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Salah satu file PDF tidak dapat dibaca atau terenkripsi.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsAdding(false);
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    const entries = await Promise.all(
      files.map(async (file) => ({
        name: file.name,
        buffer: await file.arrayBuffer(),
      })),
    );
    await appendBuffers(entries);
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) {
      return;
    }
    setOutputBytes(null);
    setItems((prev) => {
      const copy = [...prev];
      const current = copy[index];
      const swapped = copy[target];
      if (!current || !swapped) {
        return prev;
      }
      copy[index] = swapped;
      copy[target] = current;
      return copy;
    });
  };

  const removeItem = (id: string) => {
    setOutputBytes(null);
    setItems((prev) => prev.filter((item) => item.id !== id));
    toast.info("File dihapus dari daftar.");
  };

  const handleClearList = async () => {
    if (items.length === 0) {
      return;
    }
    const confirmed = await confirm({
      title: "Kosongkan daftar dokumen?",
      description: `Hapus ${items.length} file PDF dari antrean penggabungan?`,
      confirmLabel: "Kosongkan",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    setItems([]);
    setOutputBytes(null);
    setErrorMsg(null);
    toast.info("Daftar dokumen dikosongkan.");
  };

  const handleMerge = async () => {
    if (items.length < 2) {
      return;
    }
    setIsMerging(true);
    setErrorMsg(null);
    try {
      const merged = await PDFDocument.create();
      let totalPages = 0;
      const outlineEntries: Array<{ title: string; pageIndex: number }> = [];

      for (const item of items) {
        outlineEntries.push({
          title: item.name.replace(/\.[^./\\]+$/, ""),
          pageIndex: totalPages,
        });
        const src = await PDFDocument.load(item.buffer);
        const copied = await merged.copyPages(src, src.getPageIndices());
        for (const page of copied) {
          merged.addPage(page);
        }
        totalPages += copied.length;
      }

      if (freeAddOutlines) {
        applyPdfOutlines(merged, outlineEntries);
      }
      const bytes = await merged.save();
      setMergedPageCount(totalPages);
      setOutputBytes(bytes);
      toast.success(
        `Berhasil menggabungkan ${items.length} file (${totalPages} halaman).`,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menggabungkan file PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsMerging(false);
    }
  };

  const handleSlotFilesSelected = async (
    slotId: string,
    fileList: FileList | null,
  ) => {
    if (!fileList || fileList.length === 0) {
      return;
    }
    const files = Array.from(fileList);
    for (const file of files) {
      const parsed = pdfFileSchema.safeParse(file);
      if (!parsed.success) {
        const message =
          parsed.error.issues[0]?.message ?? `File "${file.name}" tidak valid.`;
        setErrorMsg(message);
        toast.error(message);
        return;
      }
    }

    setLoadingSlotId(slotId);
    setErrorMsg(null);
    setPackOutputBytes(null);
    try {
      const entries = await Promise.all(
        files.map(async (file) => ({
          name: file.name,
          buffer: await file.arrayBuffer(),
        })),
      );
      const parsedItems = await readPdfEntries(entries);
      setSlotFiles((prev) => ({
        ...prev,
        [slotId]: [...(prev[slotId] ?? []), ...parsedItems],
      }));
      toast.success(`${parsedItems.length} PDF ditambahkan ke slot ${slotId}.`);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "File PDF pada slot tidak dapat dibaca atau terenkripsi.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setLoadingSlotId(null);
    }
  };

  const handleUseActiveDocInSlot = async (slotId: string) => {
    if (!activeDoc) {
      return;
    }
    setLoadingSlotId(slotId);
    setErrorMsg(null);
    setPackOutputBytes(null);
    try {
      const parsedItems = await readPdfEntries([
        { name: activeDoc.name, buffer: activeDoc.buffer },
      ]);
      setSlotFiles((prev) => ({
        ...prev,
        [slotId]: [...(prev[slotId] ?? []), ...parsedItems],
      }));
      toast.success(`"${activeDoc.name}" ditambahkan ke slot.`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memuat dokumen aktif.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setLoadingSlotId(null);
    }
  };

  const removeSlotItem = (slotId: string, itemId: string) => {
    setPackOutputBytes(null);
    setSlotFiles((prev) => {
      const current = prev[slotId] ?? [];
      const next = current.filter((item) => item.id !== itemId);
      if (next.length === 0) {
        const copy = { ...prev };
        delete copy[slotId];
        return copy;
      }
      return { ...prev, [slotId]: next };
    });
    toast.info("File dihapus dari slot.");
  };

  const totalPackFiles = useMemo(
    () =>
      activeSlots.reduce(
        (sum, slot) => sum + (slotFiles[slot.id]?.length ?? 0),
        0,
      ),
    [activeSlots, slotFiles],
  );

  const totalPackContentPages = useMemo(
    () =>
      activeSlots.reduce(
        (sum, slot) =>
          sum +
          (slotFiles[slot.id] ?? []).reduce((s, item) => s + item.pageCount, 0),
        0,
      ),
    [activeSlots, slotFiles],
  );

  const missingRequiredSlots = useMemo(
    () =>
      activeSlots.filter(
        (slot) => slot.required && (slotFiles[slot.id]?.length ?? 0) === 0,
      ),
    [activeSlots, slotFiles],
  );

  const handleClearPack = async () => {
    if (totalPackFiles === 0) {
      return;
    }
    const confirmed = await confirm({
      title: "Kosongkan semua slot paket?",
      description: `Hapus ${totalPackFiles} file PDF dari seluruh slot paket dokumen?`,
      confirmLabel: "Kosongkan",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    setSlotFiles({});
    setPackOutputBytes(null);
    setErrorMsg(null);
    toast.info("Seluruh slot paket dikosongkan.");
  };

  const handleBuildPack = async () => {
    if (!packForm.isValid || totalPackFiles === 0) {
      return;
    }
    setIsBuildingPack(true);
    setErrorMsg(null);
    try {
      const slotGroups = activeSlots.map((slot) => ({
        slot,
        items: slotFiles[slot.id] ?? [],
      }));
      const result = await buildTenderPackPdf(slotGroups, packForm.values, {
        addOutlines: packAddOutlines,
      });
      setPackOutputBytes(result.bytes);
      setPackPageCount(result.totalPages);

      const compliance = checkLpseSizeCompliance(
        result.bytes.byteLength,
        packForm.values.lpseLimitMb,
      );
      if (compliance.passed) {
        toast.success(
          `Paket dokumen berhasil disusun (${result.totalPages} hal, ${formatFileSizeMb(result.bytes.byteLength)}).`,
        );
      } else {
        toast.info(
          `Paket tersusun (${formatFileSizeMb(result.bytes.byteLength)}), namun melebihi batas LPSE ${packForm.values.lpseLimitMb} MB.`,
        );
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menyusun paket dokumen.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsBuildingPack(false);
    }
  };

  const packCompliance = useMemo(() => {
    if (!packOutputBytes) {
      return null;
    }
    return checkLpseSizeCompliance(
      packOutputBytes.byteLength,
      packForm.values.lpseLimitMb,
    );
  }, [packOutputBytes, packForm.values.lpseLimitMb]);

  const batesPreview = useMemo(() => {
    const start = Number.isInteger(packForm.values.batesStart)
      ? Math.max(1, packForm.values.batesStart)
      : 1;
    return formatBatesLabel(packForm.values.batesPrefix, start, 0);
  }, [packForm.values.batesPrefix, packForm.values.batesStart]);

  const totalInputPages = items.reduce((acc, item) => acc + item.pageCount, 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold text-slate-100">Gabung PDF</h2>
        <p className="text-sm text-slate-400">
          Gabungkan PDF secara bebas atau susun Paket Dokumen Lelang LPSE /
          Serah Terima PHO lengkap dengan Daftar Isi, Pemisah Bab, dan Nomor
          Bates.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Mode penggabungan PDF"
        className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "free"}
          onClick={() => {
            setActiveTab("free");
            setErrorMsg(null);
          }}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            activeTab === "free"
              ? "bg-indigo-500 text-white"
              : "text-slate-300 hover:bg-slate-800"
          }`}
        >
          Gabung Bebas
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "pack"}
          onClick={() => {
            setActiveTab("pack");
            setErrorMsg(null);
          }}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            activeTab === "pack"
              ? "bg-indigo-500 text-white"
              : "text-slate-300 hover:bg-slate-800"
          }`}
        >
          Paket Dokumen (Lelang / PHO)
        </button>
      </div>

      {activeTab === "free" ? (
        <>
          <PdfDropzone
            multiple={true}
            allowActiveDoc={true}
            onFilesSelected={handleFilesSelected}
            onUseActiveDoc={(doc) => {
              void appendBuffers([{ name: doc.name, buffer: doc.buffer }]);
            }}
            label="Seret & lepas beberapa file PDF untuk digabungkan"
          />

          {isAdding && (
            <div className="flex items-center gap-2 text-xs text-indigo-300">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Memeriksa file PDF...</span>
            </div>
          )}

          {errorMsg && (
            <p
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
            >
              {errorMsg}
            </p>
          )}

          {items.length > 0 && (
            <section className="space-y-4 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-indigo-400" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    Daftar Dokumen ({items.length} file · {totalInputPages}{" "}
                    halaman)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => void handleClearList()}
                  className="text-xs font-medium text-slate-400 hover:text-rose-300"
                >
                  Kosongkan daftar
                </button>
              </div>

              <ul className="space-y-2">
                {items.map((item, idx) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-xs font-semibold text-indigo-300">
                        {idx + 1}
                      </span>
                      <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-100">
                          {item.name}
                        </p>
                        <p className="text-xs text-slate-400">
                          {item.pageCount} halaman ·{" "}
                          {item.sizeKb.toLocaleString("id-ID")} KB
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Pindah ${item.name} ke atas`}
                        onClick={() => moveItem(idx, -1)}
                        disabled={idx === 0}
                        className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Pindah ${item.name} ke bawah`}
                        onClick={() => moveItem(idx, 1)}
                        disabled={idx === items.length - 1}
                        className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Hapus ${item.name}`}
                        onClick={() => removeItem(item.id)}
                        className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>

              <label className="flex items-center gap-2 pt-2 text-sm text-slate-300">
                <input
                  type="checkbox"
                  checked={freeAddOutlines}
                  onChange={(e) => setFreeAddOutlines(e.target.checked)}
                />
                Tambahkan bookmark PDF (navigasi cepat)
              </label>
              <div className="flex items-center justify-between pt-2">
                <p className="text-xs text-slate-400">
                  {items.length < 2
                    ? "Tambahkan minimal 2 file PDF untuk digabungkan."
                    : "Siap digabungkan sesuai urutan di atas."}
                </p>
                <button
                  type="button"
                  onClick={() => void handleMerge()}
                  disabled={items.length < 2 || isMerging}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isMerging && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>
                    {isMerging ? "Menggabungkan..." : "Gabungkan PDF"}
                  </span>
                </button>
              </div>
            </section>
          )}

          {outputBytes && (
            <OutputRelayBar
              outputBytes={outputBytes}
              sourceName={items[0]?.name ?? "dokumen.pdf"}
              defaultSuffix="merged"
              pageCount={mergedPageCount}
              currentTool="/merge"
            />
          )}
        </>
      ) : (
        <div className="space-y-5">
          <section className="space-y-4 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Konfigurasi Paket Dokumen
                </h3>
                <p className="text-xs text-slate-400">
                  Susun berkas sesuai struktur standar LPSE / SPSE atau Serah
                  Terima PHO / FHO PUPR.
                </p>
              </div>

              <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
                <button
                  type="button"
                  onClick={() => {
                    packForm.setValues((prev) => ({
                      ...prev,
                      packType: "lpse",
                      batesPrefix:
                        prev.batesPrefix === "PHO"
                          ? "LELANG"
                          : prev.batesPrefix,
                    }));
                    setPackOutputBytes(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    packForm.values.packType === "lpse"
                      ? "bg-indigo-500 text-white"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  Paket Lelang LPSE / SPSE PUPR
                </button>
                <button
                  type="button"
                  onClick={() => {
                    packForm.setValues((prev) => ({
                      ...prev,
                      packType: "pho",
                      batesPrefix:
                        prev.batesPrefix === "LELANG"
                          ? "PHO"
                          : prev.batesPrefix,
                    }));
                    setPackOutputBytes(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    packForm.values.packType === "pho"
                      ? "bg-indigo-500 text-white"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  Paket Serah Terima PHO / FHO Precast
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label
                  htmlFor="bates-prefix-input"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Nomor Kontrol / Bates (Prefix)
                </label>
                <input
                  id="bates-prefix-input"
                  type="text"
                  maxLength={24}
                  value={packForm.values.batesPrefix}
                  onChange={(e) => {
                    packForm.setField("batesPrefix", e.target.value);
                    setPackOutputBytes(null);
                  }}
                  placeholder="LELANG"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
                {packForm.fieldErrors.batesPrefix && (
                  <p role="alert" className="mt-1 text-xs text-rose-400">
                    {packForm.fieldErrors.batesPrefix}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="bates-start-input"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Nomor Awal Bates (Contoh: {batesPreview})
                </label>
                <input
                  id="bates-start-input"
                  type="number"
                  min={1}
                  max={99999}
                  value={
                    Number.isNaN(packForm.values.batesStart)
                      ? ""
                      : packForm.values.batesStart
                  }
                  onChange={(e) => {
                    const num =
                      e.target.value === ""
                        ? Number.NaN
                        : Number(e.target.value);
                    packForm.setField("batesStart", num);
                    setPackOutputBytes(null);
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
                {packForm.fieldErrors.batesStart && (
                  <p role="alert" className="mt-1 text-xs text-rose-400">
                    {packForm.fieldErrors.batesStart}
                  </p>
                )}
              </div>

              <div>
                <span className="mb-1 block text-xs font-medium text-slate-300">
                  Batas Maksimal LPSE
                </span>
                <div className="inline-flex w-full rounded-xl border border-slate-800 bg-slate-950 p-1">
                  {([10, 20] as const).map((limit) => (
                    <button
                      key={limit}
                      type="button"
                      onClick={() => packForm.setField("lpseLimitMb", limit)}
                      className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        packForm.values.lpseLimitMb === limit
                          ? "bg-indigo-500 text-white"
                          : "text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      {limit} MB
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 border-t border-slate-800 pt-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={packForm.values.addToc}
                  onChange={(e) => {
                    packForm.setField("addToc", e.target.checked);
                    setPackOutputBytes(null);
                  }}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-950 accent-indigo-500"
                />
                <span>Tambahkan Halaman Daftar Isi (TOC)</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={packForm.values.addDividers}
                  onChange={(e) => {
                    packForm.setField("addDividers", e.target.checked);
                    setPackOutputBytes(null);
                  }}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-950 accent-indigo-500"
                />
                <span>Tambahkan Halaman Pemisah Bab</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={packForm.values.addPageNumbers}
                  onChange={(e) => {
                    packForm.setField("addPageNumbers", e.target.checked);
                    setPackOutputBytes(null);
                  }}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-950 accent-indigo-500"
                />
                <span>Penomoran Halaman (Hal X dari Y)</span>
              </label>
            </div>
          </section>

          <section className="space-y-3 rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FolderPlus className="h-4 w-4 text-indigo-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Slot Berkas ({totalPackFiles} file · {totalPackContentPages}{" "}
                  halaman lampiran)
                </h3>
              </div>

              {totalPackFiles > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearPack()}
                  className="text-xs font-medium text-slate-400 hover:text-rose-300"
                >
                  Kosongkan semua slot
                </button>
              )}
            </div>

            {missingRequiredSlots.length > 0 && (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
                {missingRequiredSlots.length} slot wajib belum terisi:{" "}
                {missingRequiredSlots.map((s) => s.code).join(", ")}. Anda tetap
                dapat menyusun paket parsial jika diperlukan.
              </p>
            )}

            <div className="space-y-3">
              {activeSlots.map((slot) => {
                const uploaded = slotFiles[slot.id] ?? [];
                const isBusy = loadingSlotId === slot.id;
                return (
                  <div
                    key={slot.id}
                    className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-[11px] font-bold text-indigo-300">
                            {slot.code}
                          </span>
                          <span className="text-sm font-semibold text-slate-100">
                            {slot.label}
                          </span>
                          {slot.required && (
                            <span className="rounded-full border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                              Wajib
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400">
                          {slot.description}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {activeDoc && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void handleUseActiveDocInSlot(slot.id)
                            }
                            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                          >
                            Pakai Dokumen Aktif
                          </button>
                        )}
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-600">
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Upload className="h-3.5 w-3.5" />
                          )}
                          <span>Unggah PDF</span>
                          <input
                            type="file"
                            accept=".pdf,application/pdf"
                            multiple
                            aria-label={`Unggah PDF untuk ${slot.code} ${slot.label}`}
                            onChange={(e) => {
                              void handleSlotFilesSelected(
                                slot.id,
                                e.target.files,
                              );
                              e.target.value = "";
                            }}
                            className="sr-only"
                          />
                        </label>
                      </div>
                    </div>

                    {uploaded.length > 0 && (
                      <ul className="space-y-1.5 border-t border-slate-800/80 pt-2.5">
                        {uploaded.map((item) => (
                          <li
                            key={item.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
                              <span className="truncate font-medium text-slate-200">
                                {item.name}
                              </span>
                              <span className="shrink-0 text-slate-400">
                                ({item.pageCount} hal ·{" "}
                                {item.sizeKb.toLocaleString("id-ID")} KB)
                              </span>
                            </div>
                            <button
                              type="button"
                              aria-label={`Hapus ${item.name} dari ${slot.code}`}
                              onClick={() => removeSlotItem(slot.id, item.id)}
                              className="rounded p-1 text-slate-400 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>

            {errorMsg && (
              <p
                role="alert"
                className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
              >
                {errorMsg}
              </p>
            )}

            <label className="flex items-center gap-2 pt-2 text-sm text-slate-300">
              <input
                type="checkbox"
                checked={packAddOutlines}
                onChange={(e) => setPackAddOutlines(e.target.checked)}
              />
              Tambahkan bookmark PDF (navigasi cepat)
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <p className="text-xs text-slate-400">
                Stempel Bates bottom-right:{" "}
                <span className="font-mono text-slate-200">{batesPreview}</span>
              </p>
              <button
                type="button"
                onClick={() => void handleBuildPack()}
                disabled={
                  !packForm.isValid || totalPackFiles === 0 || isBuildingPack
                }
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isBuildingPack ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PackageCheck className="h-4 w-4" />
                )}
                <span>
                  {isBuildingPack
                    ? "Menyusun Paket..."
                    : "Susun Paket Dokumen PDF"}
                </span>
              </button>
            </div>
          </section>

          {packOutputBytes && packCompliance && (
            <div className="space-y-3">
              <div
                aria-label="Indikator Kepatuhan LPSE"
                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${
                  packCompliance.passed
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {packCompliance.passed ? (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="h-5 w-5 shrink-0 text-rose-400" />
                  )}
                  <div className="text-xs">
                    <p className="font-semibold">
                      {packCompliance.passed
                        ? `Indikator Kepatuhan LPSE: Lolos <= ${packCompliance.limitMb} MB (${formatFileSizeMb(packOutputBytes.byteLength)})`
                        : `Peringatan LPSE: Ukuran ${formatFileSizeMb(packOutputBytes.byteLength)} melebihi batas ${packCompliance.limitMb} MB`}
                    </p>
                    {!packCompliance.passed && (
                      <p className="mt-0.5 text-rose-300">
                        Disarankan lanjutkan ke alat Kompres PDF atau pecah
                        menggunakan Pisah PDF (Batas Ukuran LPSE).
                      </p>
                    )}
                  </div>
                </div>
                <span className="rounded-full border border-current/30 px-2.5 py-0.5 text-xs font-semibold">
                  {formatFileSizeMb(packOutputBytes.byteLength)} /{" "}
                  {packCompliance.limitMb} MB
                </span>
              </div>

              <OutputRelayBar
                outputBytes={packOutputBytes}
                sourceName={
                  packForm.values.packType === "lpse"
                    ? "paket_lelang_lpse.pdf"
                    : "paket_serah_terima_pho.pdf"
                }
                defaultSuffix="paket-dokumen"
                pageCount={packPageCount}
                currentTool="/merge"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
