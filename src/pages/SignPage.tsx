import {
  AlertCircle,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  PenTool,
  Plus,
  QrCode,
  Trash2,
  Type,
  Upload,
} from "lucide-react";
import {
  type ChangeEvent,
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import type * as pdfjsLib from "pdfjs-dist";
import { toast } from "sonner";
import { useConfirm } from "../components/ConfirmDialog";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";
import { useZodForm } from "../hooks/useZodForm";
import { parsePageRanges } from "../lib/pdf-math";
import { loadPdfDocument, renderPageToCanvas } from "../lib/pdf-worker";
import { pageRangeSchema, parafAllPagesSchema } from "../lib/schemas";
import {
  removeBackgroundAi,
  removePaperBackgroundCanvas,
} from "../lib/ai-lazy";
import {
  computeSha256Hex,
  generateVerificationQrDataUrl,
} from "../lib/image-preprocess";
import {
  deleteSignature,
  listSignatures,
  type SavedSignature,
  saveSignature,
} from "../lib/storage";

type SignatureTab = "draw" | "upload" | "type" | "qr";

const MAX_SAVED_SIGNATURES = 8;
const ACCEPTED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const ACCEPTED_IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i;

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const parts = dataUrl.split(",");
  const base64 = parts[1] ?? "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function embedSignatureImage(
  pdfDoc: PDFDocument,
  dataUrl: string,
): Promise<Awaited<ReturnType<PDFDocument["embedPng"]>>> {
  if (dataUrl.startsWith("data:image/jpeg")) {
    return pdfDoc.embedJpg(dataUrlToUint8Array(dataUrl));
  }
  if (dataUrl.startsWith("data:image/png")) {
    return pdfDoc.embedPng(dataUrlToUint8Array(dataUrl));
  }
  const response = await fetch(dataUrl);
  const blob = await response.blob();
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
    const pngDataUrl = canvas.toDataURL("image/png");
    return pdfDoc.embedPng(dataUrlToUint8Array(pngDataUrl));
  } finally {
    bitmap.close();
  }
}

function formatBgStatus(status: string): string {
  if (status === "running") {
    return "Menghapus latar belakang dengan MODNet...";
  }
  if (status === "progress" || status === "progress_total") {
    return "Mengunduh model MODNet...";
  }
  if (status === "done" || status === "ready") {
    return "Menyiapkan model MODNet...";
  }
  if (status === "initiate" || status === "download") {
    return "Memuat model MODNet...";
  }
  return status || "Memproses gambar...";
}

function formatDateStamp(): string {
  return new Date().toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

type MeteraiPos = "auto" | "left" | "right" | "center" | "off";
type MeteraiPages = "last" | "first" | "all";

function meteraiGuideX(
  pos: MeteraiPos,
  parafIsRight: boolean,
  pageWidth: number,
  margin: number,
  guideW: number,
): number {
  const side = pos === "auto" ? (parafIsRight ? "left" : "right") : pos;
  if (side === "left") return margin;
  if (side === "center") return (pageWidth - guideW) / 2;
  return pageWidth - margin - guideW;
}

function warnMeteraiOverlap(pos: MeteraiPos, parafPosition: string): void {
  if (parafPosition !== `bottom-${pos}`) return;
  toast.warning(
    "Area Meterai bertumpuk dengan paraf di sudut yang sama. Pilih posisi Meterai lain.",
  );
}

export function SignPage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const { confirm } = useConfirm();
  const [docState, setDocState] = useState<{
    name: string;
    buffer: ArrayBuffer;
  } | null>(null);
  const [pdfProxy, setPdfProxy] = useState<pdfjsLib.PDFDocumentProxy | null>(
    null,
  );
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);

  const [activeTab, setActiveTab] = useState<SignatureTab>("draw");
  const [sigKind, setSigKind] = useState<"signature" | "initial">("signature");
  const [sigName, setSigName] = useState("Tanda Tangan Utama");
  const [penColor, setPenColor] = useState("#0f172a");
  const [typedText, setTypedText] = useState("Budi Santoso");
  const [uploadedImageFile, setUploadedImageFile] = useState<File | null>(null);
  const [uploadedDataUrl, setUploadedDataUrl] = useState<string | null>(null);
  const [activeDataUrl, setActiveDataUrl] = useState<string | null>(null);
  const [isRemovingBg, setIsRemovingBg] = useState(false);
  const [bgProgress, setBgProgress] = useState(0);
  const [bgStatus, setBgStatus] = useState("");
  const [bgError, setBgError] = useState<string | null>(null);
  const [qrNote, setQrNote] = useState("");
  const [qrHash, setQrHash] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [isGeneratingQr, setIsGeneratingQr] = useState(false);

  const [savedList, setSavedList] = useState<SavedSignature[]>([]);
  const [includeDateStamp, setIncludeDateStamp] = useState(true);
  const [placement, setPlacement] = useState<{
    page: number;
    nx: number;
    ny: number;
  } | null>(null);
  const [sigWidthPt, setSigWidthPt] = useState(160);

  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [isEmbedding, setIsEmbedding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawingRef = useRef(false);
  const pageCanvasRef = useRef<HTMLCanvasElement>(null);

  const [parafOpen, setParafOpen] = useState(false);
  const [outputKind, setOutputKind] = useState<"signed" | "paraf">("signed");
  const [isApplyingParaf, setIsApplyingParaf] = useState(false);
  const parafForm = useZodForm(parafAllPagesSchema, {
    mode: "all",
    rangeText: "",
    position: "bottom-right",
    widthPt: 60,
    marginPt: 24,
    addMeteraiGuide: false,
  });
  const parafValues = parafForm.values;
  const [meteraiPos, setMeteraiPos] = useState<MeteraiPos>("auto");
  const [meteraiPages, setMeteraiPages] = useState<MeteraiPages>("last");
  const parafId = useId();

  const parafSelection = useMemo((): {
    pages: number[];
    error: string | null;
  } => {
    if (numPages < 1) return { pages: [], error: null };
    const all = Array.from({ length: numPages }, (_, i) => i + 1);
    if (parafValues.mode === "all") return { pages: all, error: null };
    if (parafValues.mode === "except-first") {
      return { pages: all.slice(1), error: null };
    }
    const text = parafValues.rangeText.trim();
    if (!text) return { pages: [], error: "Rentang halaman wajib diisi." };
    if (!pageRangeSchema(numPages).safeParse(text).success) {
      return {
        pages: [],
        error: `Rentang tidak valid. Contoh: 1-3, 5 (maks. ${numPages}).`,
      };
    }
    try {
      return { pages: parsePageRanges(text, numPages), error: null };
    } catch (err) {
      return {
        pages: [],
        error: err instanceof Error ? err.message : "Rentang tidak valid.",
      };
    }
  }, [numPages, parafValues.mode, parafValues.rangeText]);

  const canApplyParaf =
    Boolean(docState && activeDataUrl) &&
    parafForm.isValid &&
    parafSelection.pages.length > 0 &&
    !parafSelection.error &&
    !isApplyingParaf;

  const sigNameId = useId();
  const typedTextId = useId();
  const uploadInputId = useId();
  const widthSliderId = useId();
  const dateToggleId = useId();
  const qrNoteId = useId();

  const refreshSaved = useCallback(async () => {
    try {
      const items = await listSignatures();
      setSavedList(items);
    } catch {
      setSavedList([]);
    }
  }, []);

  useEffect(() => {
    void refreshSaved();
  }, [refreshSaved]);

  const loadPdf = useCallback(async (name: string, buffer: ArrayBuffer) => {
    setIsLoadingDoc(true);
    setErrorMsg(null);
    setOutputBytes(null);
    try {
      const proxy = await loadPdfDocument(buffer);
      setPdfProxy(proxy);
      setNumPages(proxy.numPages);
      setCurrentPage(1);
      setDocState({ name, buffer });
      setPlacement(null);
      setQrHash(null);
      setQrDataUrl(null);
      toast.success(`"${name}" berhasil dimuat (${proxy.numPages} halaman).`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal memuat PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsLoadingDoc(false);
    }
  }, []);

  useEffect(() => {
    if (!pdfProxy || !pageCanvasRef.current) return;
    let cancelled = false;
    const render = async () => {
      try {
        if (!pageCanvasRef.current) return;
        await renderPageToCanvas(
          pdfProxy,
          currentPage,
          pageCanvasRef.current,
          1.25,
        );
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : "Gagal merender halaman.",
          );
        }
      }
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [pdfProxy, currentPage]);

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setActiveDocument({ name: file.name, buffer, lastTool: "/sign" });
    await loadPdf(file.name, buffer);
  };

  const handleUseActiveDoc = async (doc: ActiveDocument) => {
    await loadPdf(doc.name, doc.buffer);
  };

  const handleDrawStart = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    isDrawingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    ctx.strokeStyle = penColor;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handleDrawMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleDrawEnd = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const canvas = drawCanvasRef.current;
    if (canvas) {
      setActiveDataUrl(canvas.toDataURL("image/png"));
    }
  };

  const handleClearPad = () => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    if (activeTab === "draw") {
      setActiveDataUrl(null);
    }
  };

  const handleImageUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (
      !ACCEPTED_IMAGE_TYPES.has(file.type) &&
      !ACCEPTED_IMAGE_EXT_RE.test(file.name)
    ) {
      const message = "Harap unggah file gambar (PNG, JPG, atau WebP).";
      setErrorMsg(message);
      toast.error(message);
      return;
    }
    setErrorMsg(null);
    setBgError(null);
    setBgProgress(0);
    setBgStatus("");
    setUploadedImageFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : null;
      setUploadedDataUrl(result);
      setActiveDataUrl(result);
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePaperBackground = async () => {
    if (!uploadedImageFile || isRemovingBg) return;
    setIsRemovingBg(true);
    setBgError(null);
    setBgProgress(0);
    setBgStatus("Membersihkan latar putih...");
    try {
      const cleanedDataUrl =
        await removePaperBackgroundCanvas(uploadedImageFile);
      setUploadedDataUrl(cleanedDataUrl);
      setActiveDataUrl(cleanedDataUrl);
      setBgProgress(100);
      setBgStatus("Latar putih berhasil dibersihkan.");
      toast.success("Latar putih berhasil dibersihkan.");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal membersihkan latar putih pada gambar.";
      setBgError(message);
      toast.error(message);
    } finally {
      setIsRemovingBg(false);
    }
  };

  const handleRemoveBackgroundAi = async () => {
    if (!uploadedImageFile || isRemovingBg) return;
    setIsRemovingBg(true);
    setBgError(null);
    setBgProgress(0);
    setBgStatus("Memuat model MODNet...");
    try {
      const cleanedDataUrl = await removeBackgroundAi(
        uploadedImageFile,
        (p, status) => {
          setBgProgress(Math.round(Math.min(1, Math.max(0, p)) * 100));
          setBgStatus(formatBgStatus(status));
        },
      );
      setUploadedDataUrl(cleanedDataUrl);
      setActiveDataUrl(cleanedDataUrl);
      setBgProgress(100);
      setBgStatus("Latar belakang berhasil dihapus.");
      toast.success("Latar belakang berhasil dihapus dengan MODNet.");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal menghapus latar belakang dengan AI (MODNet).";
      setBgError(message);
      toast.error(message);
    } finally {
      setIsRemovingBg(false);
    }
  };

  const renderTypedSignatureDataUrl = useCallback((): string | null => {
    const text = typedText.trim();
    if (!text) return null;
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 160;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = penColor;
    ctx.font =
      "italic 52px 'Segoe Script', 'Brush Script MT', 'Comic Sans MS', cursive";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
    return canvas.toDataURL("image/png");
  }, [typedText, penColor]);

  useEffect(() => {
    if (activeTab === "type") {
      setActiveDataUrl(renderTypedSignatureDataUrl());
    } else if (activeTab === "upload") {
      setActiveDataUrl(uploadedDataUrl);
    } else if (activeTab === "qr") {
      setActiveDataUrl(qrDataUrl);
    }
  }, [activeTab, renderTypedSignatureDataUrl, uploadedDataUrl, qrDataUrl]);

  const handleGenerateQr = async () => {
    if (!docState) {
      const message =
        "Unggah atau pilih dokumen PDF terlebih dahulu untuk membuat stempel QR SHA-256.";
      setErrorMsg(message);
      toast.error(message);
      return;
    }
    setIsGeneratingQr(true);
    setErrorMsg(null);
    try {
      const hash = await computeSha256Hex(docState.buffer);
      const trimmedNote = qrNote.trim();
      const basePayload = `PDF-STUDIO|sha256:${hash}|file:${docState.name}|date:${formatDateStamp()}`;
      const payload = trimmedNote
        ? `${basePayload}|note:${trimmedNote}`
        : basePayload;
      const dataUrl = await generateVerificationQrDataUrl(payload);
      setQrHash(hash);
      setQrDataUrl(dataUrl);
      setActiveDataUrl(dataUrl);
      toast.success("Stempel QR SHA-256 siap ditempel");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal membuat stempel QR SHA-256.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsGeneratingQr(false);
    }
  };

  const handleSaveToLibrary = async () => {
    if (!activeDataUrl) {
      const message = "Buat atau unggah tanda tangan terlebih dahulu.";
      setErrorMsg(message);
      toast.error(message);
      return;
    }
    if (savedList.length >= MAX_SAVED_SIGNATURES) {
      const message = `Maksimal ${MAX_SAVED_SIGNATURES} tanda tangan/paraf tersimpan. Hapus salah satu terlebih dahulu.`;
      setErrorMsg(message);
      toast.error(message);
      return;
    }
    setErrorMsg(null);
    const entry: SavedSignature = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name:
        sigName.trim() || (sigKind === "signature" ? "Tanda Tangan" : "Paraf"),
      kind: sigKind,
      dataUrl: activeDataUrl,
      createdAt: Date.now(),
    };
    await saveSignature(entry);
    await refreshSaved();
    toast.success("Tanda tangan disimpan ke daftar lokal");
  };

  const handleDeleteSaved = async (item: SavedSignature) => {
    const confirmed = await confirm({
      title: `Hapus tanda tangan "${item.name}"?`,
      description:
        "Tanda tangan yang tersimpan di penyimpanan lokal browser akan dihapus.",
      confirmLabel: "Hapus",
      tone: "danger",
    });
    if (!confirmed) return;
    await deleteSignature(item.id);
    await refreshSaved();
    toast.success(`Tanda tangan "${item.name}" dihapus.`);
  };

  const handlePreviewClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!activeDataUrl) {
      setErrorMsg(
        "Pilih atau buat tanda tangan terlebih dahulu sebelum menempatkan ke halaman.",
      );
      return;
    }
    setErrorMsg(null);
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.min(
      0.95,
      Math.max(0.05, (e.clientX - rect.left) / Math.max(1, rect.width)),
    );
    const ny = Math.min(
      0.95,
      Math.max(0.05, (e.clientY - rect.top) / Math.max(1, rect.height)),
    );
    setPlacement({ page: currentPage, nx, ny });
    setOutputBytes(null);
  };

  const handleEmbedSignature = async () => {
    if (!docState || !activeDataUrl || !placement) return;
    setIsEmbedding(true);
    setErrorMsg(null);
    try {
      const pdfDoc = await PDFDocument.load(docState.buffer);
      const pngImage = await embedSignatureImage(pdfDoc, activeDataUrl);
      const page = pdfDoc.getPages()[placement.page - 1];
      if (!page) {
        throw new Error("Halaman tujuan tidak ditemukan.");
      }

      const { width, height } = page.getSize();
      const aspect = pngImage.height / Math.max(1, pngImage.width);
      const drawW = sigWidthPt;
      const drawH = drawW * aspect;
      const drawX = Math.max(
        8,
        Math.min(width - drawW - 8, placement.nx * width - drawW / 2),
      );
      const drawY = Math.max(
        includeDateStamp ? 24 : 8,
        Math.min(
          height - drawH - 8,
          height - placement.ny * height - drawH / 2,
        ),
      );

      page.drawImage(pngImage, {
        x: drawX,
        y: drawY,
        width: drawW,
        height: drawH,
      });

      if (includeDateStamp) {
        const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
        const dateText = formatDateStamp();
        const textSize = 9;
        const textW = font.widthOfTextAtSize(dateText, textSize);
        page.drawText(dateText, {
          x: drawX + Math.max(0, (drawW - textW) / 2),
          y: Math.max(6, drawY - 12),
          size: textSize,
          font,
          color: rgb(0.2, 0.25, 0.35),
        });
      }

      const saved = await pdfDoc.save();
      setOutputBytes(saved);
      setOutputKind("signed");
      toast.success("Tanda tangan berhasil ditempel ke PDF");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal menempelkan tanda tangan ke PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsEmbedding(false);
    }
  };

  const handleApplyParaf = async () => {
    if (!docState || !activeDataUrl || !canApplyParaf) return;
    setIsApplyingParaf(true);
    setErrorMsg(null);
    try {
      const pdfDoc = await PDFDocument.load(docState.buffer);
      const image = await embedSignatureImage(pdfDoc, activeDataUrl);
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const pages = pdfDoc.getPages();
      const { position, widthPt, marginPt } = parafValues;
      const isRight = position.endsWith("right");
      const isTop = position.startsWith("top");
      const drawW = widthPt;
      const drawH = drawW * (image.height / Math.max(1, image.width));

      for (const pageNo of parafSelection.pages) {
        const page = pages[pageNo - 1];
        if (!page) continue;
        const { width, height } = page.getSize();
        page.drawImage(image, {
          x: isRight ? width - marginPt - drawW : marginPt,
          y: isTop ? height - marginPt - drawH : marginPt,
          width: drawW,
          height: drawH,
        });
      }

      if (parafValues.addMeteraiGuide && meteraiPos !== "off") {
        const guideW = 80;
        const guideH = 60;
        const target =
          meteraiPages === "all"
            ? pages
            : [meteraiPages === "first" ? pages[0] : pages[pages.length - 1]];
        const label = "Area Meterai";
        const size = 8;
        for (const guidePage of target) {
          if (!guidePage) continue;
          const { width } = guidePage.getSize();
          const gx = meteraiGuideX(
            meteraiPos,
            isRight,
            width,
            marginPt,
            guideW,
          );
          guidePage.drawRectangle({
            x: gx,
            y: marginPt,
            width: guideW,
            height: guideH,
            borderColor: rgb(0.6, 0.65, 0.75),
            borderWidth: 0.75,
            borderOpacity: 0.7,
            borderDashArray: [4, 3],
          });
          guidePage.drawText(label, {
            x: gx + (guideW - font.widthOfTextAtSize(label, size)) / 2,
            y: marginPt + guideH / 2 - size / 2,
            size,
            font,
            color: rgb(0.55, 0.6, 0.7),
            opacity: 0.8,
          });
        }
        warnMeteraiOverlap(meteraiPos, position);
      }

      setOutputBytes(await pdfDoc.save());
      setOutputKind("paraf");
      toast.success(`Paraf ditempel di ${parafSelection.pages.length} halaman`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menempelkan paraf.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsApplyingParaf(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Tanda Tangan PDF
        </h1>
        <p className="text-sm text-slate-400">
          Buat, simpan hingga 8 tanda tangan atau paraf secara lokal, lalu
          tempelkan ke halaman PDF.
        </p>
      </header>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950 p-1">
            {(
              [
                { id: "draw", label: "Coretan", icon: PenTool },
                { id: "upload", label: "Unggah Gambar", icon: Upload },
                { id: "type", label: "Ketik", icon: Type },
                { id: "qr", label: "QR SHA-256", icon: QrCode },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors ${
                    active
                      ? "bg-indigo-500 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {activeTab === "draw" && (
            <div className="space-y-2">
              <div className="overflow-hidden rounded-xl border border-slate-700 bg-white">
                <canvas
                  ref={drawCanvasRef}
                  width={320}
                  height={130}
                  onPointerDown={handleDrawStart}
                  onPointerMove={handleDrawMove}
                  onPointerUp={handleDrawEnd}
                  className="h-32 w-full cursor-crosshair touch-none"
                />
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {(["#0f172a", "#1d4ed8", "#be123c"] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Warna tinta ${c}`}
                      onClick={() => setPenColor(c)}
                      style={{ backgroundColor: c }}
                      className={`h-6 w-6 rounded-full border-2 ${
                        penColor === c
                          ? "border-indigo-400"
                          : "border-slate-700"
                      }`}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleClearPad}
                  className="text-xs font-medium text-slate-400 hover:text-slate-200"
                >
                  Bersihkan kanvas
                </button>
              </div>
            </div>
          )}

          {activeTab === "upload" && (
            <div className="space-y-2">
              <label
                htmlFor={uploadInputId}
                className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-700 bg-slate-950/70 p-6 text-center hover:border-indigo-500/60"
              >
                <Upload className="h-5 w-5 text-indigo-400" />
                <span className="text-xs font-medium text-slate-300">
                  Pilih gambar tanda tangan (PNG, JPG, WebP)
                </span>
                <input
                  id={uploadInputId}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleImageUpload}
                  className="sr-only"
                />
              </label>
              {uploadedDataUrl && (
                <div className="space-y-2">
                  <div className="flex justify-center rounded-xl border border-slate-800 bg-white p-2">
                    <img
                      src={uploadedDataUrl}
                      alt="Pratinjau gambar tanda tangan"
                      className="max-h-24 object-contain"
                    />
                  </div>
                  {uploadedImageFile && (
                    <div className="grid gap-2">
                      <button
                        type="button"
                        onClick={handleRemovePaperBackground}
                        disabled={isRemovingBg}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <span>Bersihkan Latar Putih (Instan)</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleRemoveBackgroundAi}
                        disabled={isRemovingBg}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isRemovingBg && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        <span>Hapus Latar AI (MODNet)</span>
                      </button>
                    </div>
                  )}
                  {isRemovingBg && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-300">
                        <span>{bgStatus || "Memproses gambar..."}</span>
                        <span>{bgProgress}%</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full bg-indigo-500 transition-all"
                          style={{ width: `${bgProgress}%` }}
                        />
                      </div>
                    </div>
                  )}
                  {bgError && (
                    <div
                      role="alert"
                      className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
                    >
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                      <span>{bgError}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === "type" && (
            <div className="space-y-2">
              <label
                htmlFor={typedTextId}
                className="block text-xs font-medium text-slate-300"
              >
                Ketik nama atau paraf
              </label>
              <input
                id={typedTextId}
                type="text"
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              {activeDataUrl && (
                <div className="flex justify-center rounded-xl border border-slate-800 bg-white p-2">
                  <img
                    src={activeDataUrl}
                    alt="Pratinjau ketik"
                    className="max-h-20 object-contain"
                  />
                </div>
              )}
            </div>
          )}

          {activeTab === "qr" && (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor={qrNoteId}
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Catatan verifikasi (opsional)
                </label>
                <input
                  id={qrNoteId}
                  type="text"
                  value={qrNote}
                  onChange={(e) => setQrNote(e.target.value)}
                  placeholder="Disetujui oleh Bagian Keuangan"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {!docState && (
                <p className="text-xs text-slate-400">
                  Muat file PDF terlebih dahulu untuk menghitung hash SHA-256
                  dokumen.
                </p>
              )}

              <button
                type="button"
                onClick={handleGenerateQr}
                disabled={isGeneratingQr}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isGeneratingQr ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <QrCode className="h-3.5 w-3.5" />
                )}
                <span>Buat Stempel QR SHA-256</span>
              </button>

              {qrDataUrl && qrHash && (
                <div className="space-y-2">
                  <div className="flex justify-center rounded-xl border border-slate-800 bg-white p-3">
                    <img
                      src={qrDataUrl}
                      alt="Pratinjau QR SHA-256"
                      className="h-28 w-28 object-contain"
                    />
                  </div>
                  <p className="text-center font-mono text-[11px] text-slate-400">
                    SHA-256: {qrHash.slice(0, 16)}...
                  </p>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2 border-t border-slate-800 pt-4">
            <div className="flex gap-2">
              <input
                id={sigNameId}
                type="text"
                value={sigName}
                onChange={(e) => setSigName(e.target.value)}
                aria-label="Nama tanda tangan"
                placeholder="Nama simpanan"
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              <select
                value={sigKind}
                onChange={(e) =>
                  setSigKind(e.target.value as "signature" | "initial")
                }
                aria-label="Jenis tanda tangan"
                className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="signature">Tanda tangan</option>
                <option value="initial">Paraf</option>
              </select>
            </div>
            <button
              type="button"
              onClick={handleSaveToLibrary}
              disabled={
                !activeDataUrl || savedList.length >= MAX_SAVED_SIGNATURES
              }
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>
                Simpan ke Daftar ({savedList.length}/{MAX_SAVED_SIGNATURES})
              </span>
            </button>
          </div>

          {savedList.length > 0 && (
            <div className="space-y-2 border-t border-slate-800 pt-4">
              <p className="text-xs font-semibold text-slate-400 uppercase">
                Tersimpan Lokal
              </p>
              <div className="grid max-h-48 gap-2 overflow-y-auto pr-1">
                {savedList.map((item) => {
                  const selected = activeDataUrl === item.dataUrl;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border p-2 ${
                        selected
                          ? "border-indigo-500 bg-indigo-500/15"
                          : "border-slate-800 bg-slate-950/60"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveDataUrl(item.dataUrl)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <img
                          src={item.dataUrl}
                          alt={item.name}
                          className="h-9 w-14 shrink-0 rounded bg-white object-contain p-0.5"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-slate-200">
                            {item.name}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {item.kind === "signature"
                              ? "Tanda tangan"
                              : "Paraf"}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSaved(item)}
                        aria-label={`Hapus ${item.name}`}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-3 border-t border-slate-800 pt-4">
            <div>
              <label
                htmlFor={widthSliderId}
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Lebar tanda tangan ({sigWidthPt} pt)
              </label>
              <input
                id={widthSliderId}
                type="range"
                min={60}
                max={280}
                value={sigWidthPt}
                onChange={(e) => setSigWidthPt(Number(e.target.value))}
                className="w-full accent-indigo-500"
              />
            </div>

            <label
              htmlFor={dateToggleId}
              className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-200"
            >
              <input
                id={dateToggleId}
                type="checkbox"
                checked={includeDateStamp}
                onChange={(e) => setIncludeDateStamp(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
              />
              <Calendar className="h-3.5 w-3.5 text-indigo-400" />
              <span>Stempel tanggal ({formatDateStamp()})</span>
            </label>

            <button
              type="button"
              onClick={handleEmbedSignature}
              disabled={
                !docState || !activeDataUrl || !placement || isEmbedding
              }
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isEmbedding ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              <span>Tempelkan ke PDF</span>
            </button>
          </div>

          <div className="space-y-3 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => setParafOpen((o) => !o)}
              aria-expanded={parafOpen}
              aria-controls={`${parafId}-panel`}
              className="flex w-full items-center justify-between text-xs font-semibold text-slate-200"
            >
              <span>Paraf Banyak Halaman</span>
              <ChevronDown
                className={`h-4 w-4 transition-transform ${parafOpen ? "rotate-180" : ""}`}
              />
            </button>
            {parafOpen && (
              <div id={`${parafId}-panel`} className="space-y-3">
                <div>
                  <label
                    htmlFor={`${parafId}-mode`}
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    Mode halaman
                  </label>
                  <select
                    id={`${parafId}-mode`}
                    value={parafValues.mode}
                    onChange={(e) =>
                      parafForm.setField(
                        "mode",
                        e.target.value as typeof parafValues.mode,
                      )
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="all">Semua halaman</option>
                    <option value="range">Rentang halaman</option>
                    <option value="except-first">
                      Semua kecuali halaman 1
                    </option>
                  </select>
                </div>
                {parafValues.mode === "range" && (
                  <div>
                    <label
                      htmlFor={`${parafId}-range`}
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Rentang (mis. 1-3, 5)
                    </label>
                    <input
                      id={`${parafId}-range`}
                      type="text"
                      value={parafValues.rangeText}
                      onChange={(e) =>
                        parafForm.setField("rangeText", e.target.value)
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                )}
                {(parafSelection.error || parafForm.fieldErrors.rangeText) && (
                  <p role="alert" className="text-xs text-rose-400">
                    {parafSelection.error ?? "Rentang maksimal 80 karakter."}
                  </p>
                )}
                <div>
                  <label
                    htmlFor={`${parafId}-pos`}
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    Posisi paraf
                  </label>
                  <select
                    id={`${parafId}-pos`}
                    value={parafValues.position}
                    onChange={(e) =>
                      parafForm.setField(
                        "position",
                        e.target.value as typeof parafValues.position,
                      )
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="bottom-right">Kanan bawah</option>
                    <option value="bottom-left">Kiri bawah</option>
                    <option value="top-right">Kanan atas</option>
                    <option value="top-left">Kiri atas</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor={`${parafId}-width`}
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Lebar (pt)
                    </label>
                    <input
                      id={`${parafId}-width`}
                      type="number"
                      min={24}
                      max={160}
                      value={parafValues.widthPt}
                      onChange={(e) =>
                        parafForm.setField("widthPt", Number(e.target.value))
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                    />
                    {parafForm.fieldErrors.widthPt && (
                      <p role="alert" className="mt-1 text-xs text-rose-400">
                        Lebar 24 sampai 160 pt.
                      </p>
                    )}
                  </div>
                  <div>
                    <label
                      htmlFor={`${parafId}-margin`}
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Margin (pt)
                    </label>
                    <input
                      id={`${parafId}-margin`}
                      type="number"
                      min={8}
                      max={80}
                      value={parafValues.marginPt}
                      onChange={(e) =>
                        parafForm.setField("marginPt", Number(e.target.value))
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                    />
                    {parafForm.fieldErrors.marginPt && (
                      <p role="alert" className="mt-1 text-xs text-rose-400">
                        Margin 8 sampai 80 pt.
                      </p>
                    )}
                  </div>
                </div>
                <label
                  htmlFor={`${parafId}-meterai`}
                  className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-200"
                >
                  <input
                    id={`${parafId}-meterai`}
                    type="checkbox"
                    checked={parafValues.addMeteraiGuide}
                    onChange={(e) =>
                      parafForm.setField("addMeteraiGuide", e.target.checked)
                    }
                    className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
                  />
                  <span>Tampilkan panduan area Meterai</span>
                </label>
                <p className="text-[11px] text-slate-400">
                  Panduan digambar di sudut bawah yang berlawanan dengan paraf
                  (bawaan), di halaman terakhir.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor={`${parafId}-meterai-pos`}
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Posisi Meterai
                    </label>
                    <select
                      id={`${parafId}-meterai-pos`}
                      value={meteraiPos}
                      onChange={(e) => {
                        const next = e.target.value as MeteraiPos;
                        setMeteraiPos(next);
                        warnMeteraiOverlap(next, parafValues.position);
                      }}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="auto">Otomatis (berlawanan paraf)</option>
                      <option value="left">Kiri bawah</option>
                      <option value="right">Kanan bawah</option>
                      <option value="center">Tengah bawah</option>
                      <option value="off">Mati</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor={`${parafId}-meterai-pages`}
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Halaman Meterai
                    </label>
                    <select
                      id={`${parafId}-meterai-pages`}
                      value={meteraiPages}
                      onChange={(e) =>
                        setMeteraiPages(e.target.value as MeteraiPages)
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="last">Halaman terakhir</option>
                      <option value="first">Halaman pertama</option>
                      <option value="all">Semua</option>
                    </select>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleApplyParaf()}
                  disabled={!canApplyParaf}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isApplyingParaf ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  <span>Terapkan Paraf ke Banyak Halaman</span>
                </button>
              </div>
            )}
          </div>
        </section>

        <section className="space-y-4">
          <PdfDropzone
            allowActiveDoc={Boolean(activeDoc) && !docState}
            onFilesSelected={handleFilesSelected}
            onUseActiveDoc={handleUseActiveDoc}
            label="Unggah PDF untuk ditandatangani"
          />

          {isLoadingDoc && (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-sm text-slate-300">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
              <span>Memuat halaman PDF...</span>
            </div>
          )}

          {docState && !isLoadingDoc && (
            <>
              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-2.5">
                <span className="text-xs text-slate-300">
                  Klik pada halaman untuk menentukan posisi tanda tangan
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage <= 1}
                    aria-label="Halaman sebelumnya"
                    className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-xs text-slate-300">
                    {currentPage} / {numPages}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentPage((p) => Math.min(numPages, p + 1))
                    }
                    disabled={currentPage >= numPages}
                    aria-label="Halaman berikutnya"
                    className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4">
                <div
                  onClick={handlePreviewClick}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && activeDataUrl) {
                      setPlacement({ page: currentPage, nx: 0.5, ny: 0.8 });
                    }
                  }}
                  className="relative mx-auto w-fit cursor-crosshair shadow-xl"
                >
                  <canvas
                    ref={pageCanvasRef}
                    className="block max-w-full rounded bg-white"
                  />
                  {placement &&
                    placement.page === currentPage &&
                    activeDataUrl && (
                      <div
                        style={{
                          left: `${placement.nx * 100}%`,
                          top: `${placement.ny * 100}%`,
                          width: `${Math.round((sigWidthPt / 595) * 100)}%`,
                        }}
                        className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded border border-dashed border-indigo-500 bg-indigo-500/5 p-1 text-center"
                      >
                        <img
                          src={activeDataUrl}
                          alt="Posisi tanda tangan"
                          className="mx-auto w-full object-contain"
                        />
                        {includeDateStamp && (
                          <p className="mt-0.5 text-[10px] font-medium text-slate-700">
                            {formatDateStamp()}
                          </p>
                        )}
                      </div>
                    )}
                </div>
              </div>
            </>
          )}

          {outputBytes && docState && (
            <OutputRelayBar
              outputBytes={outputBytes}
              sourceName={docState.name}
              defaultSuffix={outputKind === "paraf" ? "paraf" : "signed"}
              pageCount={numPages}
              currentTool="/sign"
            />
          )}
        </section>
      </div>
    </div>
  );
}
