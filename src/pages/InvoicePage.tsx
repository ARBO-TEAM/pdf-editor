import {
  FileSpreadsheet,
  FileText,
  Loader2,
  Plus,
  QrCode,
  ReceiptText,
  Trash2,
} from "lucide-react";
import { type ReactNode, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { useZodForm } from "../hooks/useZodForm";
import { formatRupiah, formatTanggalIndonesia } from "../lib/bast";
import {
  buildInvoiceCsv,
  buildInvoicePdf,
  computeInvoiceTotals,
  formatTerbilangRupiah,
  type InvoiceConfig,
  type InvoiceItem,
  invoiceConfigSchema,
  PPN_RATES,
  type PpnRate,
  SAMPLE_INVOICE_DATA,
  SAMPLE_KWITANSI_DATA,
} from "../lib/invoice";

const INPUT_CLASS =
  "w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none";

function newItemId(): string {
  return `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

interface FieldProps {
  label: string;
  error?: string;
  children: (id: string, className: string) => ReactNode;
}

function Field({ label, error, children }: FieldProps) {
  const id = useId();
  const border = error
    ? "border-rose-500 focus:border-rose-400"
    : "border-slate-700 focus:border-indigo-500";
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-slate-300">
        {label}
      </label>
      {children(id, `${INPUT_CLASS} ${border}`)}
      {error && (
        <p role="alert" className="text-[11px] text-rose-400">
          {error}
        </p>
      )}
    </div>
  );
}

function cloneItems(items: ReadonlyArray<InvoiceItem>): InvoiceItem[] {
  return items.map((item) => ({ ...item }));
}

export function InvoicePage() {
  const { values, fieldErrors, isValid, setField, reset } = useZodForm(
    invoiceConfigSchema,
    { ...SAMPLE_INVOICE_DATA.config },
  );
  const [items, setItems] = useState<InvoiceItem[]>(() =>
    cloneItems(SAMPLE_INVOICE_DATA.items),
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [output, setOutput] = useState<{
    bytes: Uint8Array;
    pageCount: number;
    suffix: string;
    sourceName: string;
  } | null>(null);

  const isKwitansi = values.docType === "kwitansi";

  const totals = useMemo(
    () => computeInvoiceTotals(items, values.ppnPercent, values.discountAmount),
    [items, values.ppnPercent, values.discountAmount],
  );

  const effectiveTotal =
    isKwitansi && values.receivedAmount > 0
      ? Math.round(values.receivedAmount)
      : totals.grandTotal;

  const terbilangText = useMemo(
    () => formatTerbilangRupiah(effectiveTotal),
    [effectiveTotal],
  );

  const invalidateOutput = () => {
    setOutput(null);
  };

  const setConfigField = <K extends keyof InvoiceConfig>(
    key: K,
    val: InvoiceConfig[K],
  ) => {
    setField(key, val);
    invalidateOutput();
  };

  const handleLoadSampleInvoice = () => {
    reset({ ...SAMPLE_INVOICE_DATA.config });
    setItems(cloneItems(SAMPLE_INVOICE_DATA.items));
    invalidateOutput();
    toast.success("Contoh invoice berhasil dimuat.");
  };

  const handleLoadSampleKwitansi = () => {
    reset({ ...SAMPLE_KWITANSI_DATA.config });
    setItems(cloneItems(SAMPLE_KWITANSI_DATA.items));
    invalidateOutput();
    toast.success("Contoh kwitansi berhasil dimuat.");
  };

  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      { id: newItemId(), description: "", qty: 1, unit: "pcs", unitPrice: 0 },
    ]);
    invalidateOutput();
  };

  const handleUpdateItem = <K extends keyof InvoiceItem>(
    id: string,
    field: K,
    value: InvoiceItem[K],
  ) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item)),
    );
    invalidateOutput();
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
    invalidateOutput();
  };

  const handleGeneratePdf = async () => {
    if (!isValid) {
      toast.error("Periksa kembali kolom yang masih belum valid.");
      return;
    }
    if (!isKwitansi) {
      const invalidItem = items.find(
        (it) => !it.description.trim() || it.qty <= 0 || !it.unit.trim(),
      );
      if (invalidItem) {
        toast.error(
          "Setiap item harus memiliki deskripsi, satuan, dan qty > 0.",
        );
        return;
      }
    }

    setIsGenerating(true);
    try {
      const result = await buildInvoicePdf(values, isKwitansi ? [] : items);
      const safeNo = values.docNumber
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      setOutput({
        bytes: result.bytes,
        pageCount: result.pageCount,
        suffix: isKwitansi ? "kwitansi" : "invoice",
        sourceName: `${safeNo || values.docType}.pdf`,
      });
      toast.success(
        `${isKwitansi ? "Kwitansi" : "Invoice"} PDF siap diunduh (${result.pageCount} halaman).`,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal membuat dokumen PDF.";
      toast.error(message);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadCsv = () => {
    const csv = buildInvoiceCsv(values, isKwitansi ? [] : items);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const safeNo = values.docNumber
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${safeNo || values.docType}-rekap.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Rekap CSV berhasil diunduh.");
  };

  const readableDate = formatTanggalIndonesia(values.issueDate);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            Pembuat Invoice &amp; Kwitansi PDF
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Buat tagihan (PPN 0%/11%/12%) dan kwitansi pembayaran ber-QR kode
            vektor serta terbilang otomatis langsung di browser.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleLoadSampleInvoice}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-indigo-500 hover:bg-indigo-950"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Muat Contoh Invoice</span>
          </button>
          <button
            type="button"
            onClick={handleLoadSampleKwitansi}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-indigo-500 hover:bg-indigo-950"
          >
            <ReceiptText className="h-3.5 w-3.5" />
            <span>Muat Contoh Kwitansi</span>
          </button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Pilih jenis dokumen"
        className="inline-flex rounded-xl border border-slate-700 bg-slate-900 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={!isKwitansi}
          onClick={() => setConfigField("docType", "invoice")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            !isKwitansi
              ? "bg-indigo-500 text-white"
              : "text-slate-300 hover:text-slate-100"
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>Invoice / Tagihan</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={isKwitansi}
          onClick={() => setConfigField("docType", "kwitansi")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            isKwitansi
              ? "bg-indigo-500 text-white"
              : "text-slate-300 hover:text-slate-100"
          }`}
        >
          <ReceiptText className="h-4 w-4" />
          <span>Kwitansi Pembayaran</span>
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <section className="space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h2 className="text-sm font-semibold text-slate-100">
              Informasi Dokumen
            </h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Nomor Dokumen" error={fieldErrors.docNumber}>
                {(id, cls) => (
                  <input
                    id={id}
                    type="text"
                    value={values.docNumber}
                    onChange={(e) =>
                      setConfigField("docNumber", e.target.value)
                    }
                    className={cls}
                    placeholder="INV/2026/12/001"
                  />
                )}
              </Field>
              <Field label="Tanggal Terbit" error={fieldErrors.issueDate}>
                {(id, cls) => (
                  <input
                    id={id}
                    type="date"
                    value={values.issueDate}
                    onChange={(e) =>
                      setConfigField("issueDate", e.target.value)
                    }
                    className={cls}
                  />
                )}
              </Field>
              {!isKwitansi && (
                <Field label="Jatuh Tempo" error={fieldErrors.dueDate}>
                  {(id, cls) => (
                    <input
                      id={id}
                      type="date"
                      value={values.dueDate}
                      onChange={(e) =>
                        setConfigField("dueDate", e.target.value)
                      }
                      className={cls}
                    />
                  )}
                </Field>
              )}
              {isKwitansi && (
                <Field
                  label="Metode Pembayaran"
                  error={fieldErrors.paymentMethod}
                >
                  {(id, cls) => (
                    <input
                      id={id}
                      type="text"
                      value={values.paymentMethod}
                      onChange={(e) =>
                        setConfigField("paymentMethod", e.target.value)
                      }
                      className={cls}
                      placeholder="Transfer Bank / Tunai"
                    />
                  )}
                </Field>
              )}
            </div>
            {readableDate && (
              <p className="text-xs text-slate-400">
                Format Indonesia:{" "}
                <span className="font-medium text-slate-200">
                  {readableDate}
                </span>
              </p>
            )}
          </section>

          <section className="grid gap-5 md:grid-cols-2">
            <div className="space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-5">
              <h2 className="text-sm font-semibold text-slate-100">
                Penerbit / Penjual
              </h2>
              <Field
                label="Nama Perusahaan / Usaha"
                error={fieldErrors.sellerName}
              >
                {(id, cls) => (
                  <input
                    id={id}
                    type="text"
                    value={values.sellerName}
                    onChange={(e) =>
                      setConfigField("sellerName", e.target.value)
                    }
                    className={cls}
                  />
                )}
              </Field>
              <Field label="Alamat" error={fieldErrors.sellerAddress}>
                {(id, cls) => (
                  <textarea
                    id={id}
                    rows={2}
                    value={values.sellerAddress}
                    onChange={(e) =>
                      setConfigField("sellerAddress", e.target.value)
                    }
                    className={cls}
                  />
                )}
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Telepon" error={fieldErrors.sellerPhone}>
                  {(id, cls) => (
                    <input
                      id={id}
                      type="text"
                      value={values.sellerPhone}
                      onChange={(e) =>
                        setConfigField("sellerPhone", e.target.value)
                      }
                      className={cls}
                    />
                  )}
                </Field>
                <Field label="Email" error={fieldErrors.sellerEmail}>
                  {(id, cls) => (
                    <input
                      id={id}
                      type="email"
                      value={values.sellerEmail}
                      onChange={(e) =>
                        setConfigField("sellerEmail", e.target.value)
                      }
                      className={cls}
                    />
                  )}
                </Field>
              </div>
              {!isKwitansi && (
                <Field
                  label="Info Rekening Bank"
                  error={fieldErrors.sellerBank}
                >
                  {(id, cls) => (
                    <textarea
                      id={id}
                      rows={3}
                      value={values.sellerBank}
                      onChange={(e) =>
                        setConfigField("sellerBank", e.target.value)
                      }
                      className={cls}
                      placeholder="Nama Bank, No. Rekening, a.n."
                    />
                  )}
                </Field>
              )}
            </div>

            <div className="space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-5">
              <h2 className="text-sm font-semibold text-slate-100">
                {isKwitansi
                  ? "Pembayar (Telah Diterima Dari)"
                  : "Klien / Pembeli"}
              </h2>
              <Field
                label={isKwitansi ? "Nama Pembayar" : "Nama Klien / Perusahaan"}
                error={fieldErrors.buyerName}
              >
                {(id, cls) => (
                  <input
                    id={id}
                    type="text"
                    value={values.buyerName}
                    onChange={(e) =>
                      setConfigField("buyerName", e.target.value)
                    }
                    className={cls}
                  />
                )}
              </Field>
              <Field label="Alamat" error={fieldErrors.buyerAddress}>
                {(id, cls) => (
                  <textarea
                    id={id}
                    rows={2}
                    value={values.buyerAddress}
                    onChange={(e) =>
                      setConfigField("buyerAddress", e.target.value)
                    }
                    className={cls}
                  />
                )}
              </Field>
              {!isKwitansi && (
                <Field
                  label="Metode Pembayaran"
                  error={fieldErrors.paymentMethod}
                >
                  {(id, cls) => (
                    <input
                      id={id}
                      type="text"
                      value={values.paymentMethod}
                      onChange={(e) =>
                        setConfigField("paymentMethod", e.target.value)
                      }
                      className={cls}
                    />
                  )}
                </Field>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Penanda Tangan" error={fieldErrors.signerName}>
                  {(id, cls) => (
                    <input
                      id={id}
                      type="text"
                      value={values.signerName}
                      onChange={(e) =>
                        setConfigField("signerName", e.target.value)
                      }
                      className={cls}
                    />
                  )}
                </Field>
                <Field label="Jabatan" error={fieldErrors.signerRole}>
                  {(id, cls) => (
                    <input
                      id={id}
                      type="text"
                      value={values.signerRole}
                      onChange={(e) =>
                        setConfigField("signerRole", e.target.value)
                      }
                      className={cls}
                    />
                  )}
                </Field>
              </div>
            </div>
          </section>

          {!isKwitansi ? (
            <section className="space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-100">
                  Daftar Item Tagihan ({items.length})
                </h2>
                <button
                  type="button"
                  onClick={handleAddItem}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-indigo-500 hover:text-indigo-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Item</span>
                </button>
              </div>

              <div className="space-y-3">
                {items.length === 0 && (
                  <p className="rounded-xl border border-dashed border-slate-700 p-4 text-center text-xs text-slate-400">
                    Belum ada item. Klik &quot;Tambah Item&quot; untuk mulai
                    mengisi tagihan.
                  </p>
                )}
                {items.map((item, idx) => {
                  const lineTotal = Math.round(
                    (Number.isFinite(item.qty) ? item.qty : 0) *
                      (Number.isFinite(item.unitPrice) ? item.unitPrice : 0),
                  );
                  return (
                    <div
                      key={item.id}
                      className="space-y-2 rounded-xl border border-slate-700/80 bg-slate-950/60 p-3"
                    >
                      <div className="flex items-start gap-2">
                        <span className="mt-2 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-800 text-xs font-semibold text-slate-300">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          aria-label={`Deskripsi item ${idx + 1}`}
                          value={item.description}
                          onChange={(e) =>
                            handleUpdateItem(
                              item.id,
                              "description",
                              e.target.value,
                            )
                          }
                          placeholder="Uraian barang atau jasa"
                          className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          aria-label={`Hapus item ${idx + 1}`}
                          className="mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700 text-slate-400 hover:border-rose-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="grid gap-2 pl-8 sm:grid-cols-4">
                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          aria-label={`Qty item ${idx + 1}`}
                          value={Number.isNaN(item.qty) ? "" : item.qty}
                          onChange={(e) =>
                            handleUpdateItem(
                              item.id,
                              "qty",
                              Number(e.target.value),
                            )
                          }
                          placeholder="Qty"
                          className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                        />
                        <input
                          type="text"
                          aria-label={`Satuan item ${idx + 1}`}
                          value={item.unit}
                          onChange={(e) =>
                            handleUpdateItem(item.id, "unit", e.target.value)
                          }
                          placeholder="Satuan"
                          className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                        />
                        <input
                          type="number"
                          min={0}
                          step={1000}
                          aria-label={`Harga satuan item ${idx + 1}`}
                          value={
                            Number.isNaN(item.unitPrice) ? "" : item.unitPrice
                          }
                          onChange={(e) =>
                            handleUpdateItem(
                              item.id,
                              "unitPrice",
                              Number(e.target.value),
                            )
                          }
                          placeholder="Harga Satuan"
                          className={`${INPUT_CLASS} border-slate-700 focus:border-indigo-500`}
                        />
                        <div className="flex items-center justify-end rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200">
                          {formatRupiah(lineTotal)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid gap-4 border-t border-slate-700/70 pt-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-slate-300">
                    Tarif PPN
                  </span>
                  <div className="flex gap-2">
                    {PPN_RATES.map((rate: PpnRate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setConfigField("ppnPercent", rate)}
                        className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                          values.ppnPercent === rate
                            ? "border-indigo-500 bg-indigo-500 text-white"
                            : "border-slate-700 bg-slate-950 text-slate-300 hover:border-indigo-500"
                        }`}
                      >
                        {rate === 0 ? "Non-PPN (0%)" : `PPN ${rate}%`}
                      </button>
                    ))}
                  </div>
                </div>
                <Field label="Diskon (Rp)" error={fieldErrors.discountAmount}>
                  {(id, cls) => (
                    <input
                      id={id}
                      type="number"
                      min={0}
                      step={1000}
                      value={
                        Number.isNaN(values.discountAmount)
                          ? ""
                          : values.discountAmount
                      }
                      onChange={(e) =>
                        setConfigField("discountAmount", Number(e.target.value))
                      }
                      className={cls}
                    />
                  )}
                </Field>
              </div>
            </section>
          ) : (
            <section className="space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5">
              <h2 className="text-sm font-semibold text-slate-100">
                Rincian Kwitansi
              </h2>
              <Field
                label="Nominal Diterima (Rp)"
                error={fieldErrors.receivedAmount}
              >
                {(id, cls) => (
                  <input
                    id={id}
                    type="number"
                    min={0}
                    step={1000}
                    value={
                      Number.isNaN(values.receivedAmount)
                        ? ""
                        : values.receivedAmount
                    }
                    onChange={(e) =>
                      setConfigField("receivedAmount", Number(e.target.value))
                    }
                    className={cls}
                  />
                )}
              </Field>
              <Field
                label="Untuk Pembayaran"
                error={fieldErrors.paymentPurpose}
              >
                {(id, cls) => (
                  <textarea
                    id={id}
                    rows={3}
                    value={values.paymentPurpose}
                    onChange={(e) =>
                      setConfigField("paymentPurpose", e.target.value)
                    }
                    className={cls}
                    placeholder="Contoh: Pembayaran Termin II pengadaan material beton pracetak..."
                  />
                )}
              </Field>
            </section>
          )}

          <section className="space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <Field label="Catatan Dokumen" error={fieldErrors.notes}>
              {(id, cls) => (
                <textarea
                  id={id}
                  rows={2}
                  value={values.notes}
                  onChange={(e) => setConfigField("notes", e.target.value)}
                  className={cls}
                />
              )}
            </Field>
            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={values.includeQr}
                onChange={(e) => setConfigField("includeQr", e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
              />
              <QrCode className="h-4 w-4 text-indigo-400" />
              <span>
                Sertakan QR Code verifikasi vektor (tanpa canvas/raster)
              </span>
            </label>
          </section>
        </div>

        <aside className="space-y-4">
          <div className="sticky top-6 space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h2 className="text-sm font-semibold text-slate-100">
              Ringkasan Nominal
            </h2>

            {!isKwitansi ? (
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-2 text-slate-300">
                  <dt>Subtotal</dt>
                  <dd className="font-medium">
                    {formatRupiah(totals.subtotal)}
                  </dd>
                </div>
                {totals.discount > 0 && (
                  <div className="flex justify-between gap-2 text-slate-300">
                    <dt>Diskon</dt>
                    <dd className="font-medium">
                      - {formatRupiah(totals.discount)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-2 text-slate-300">
                  <dt>DPP</dt>
                  <dd className="font-medium">
                    {formatRupiah(totals.taxableBase)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 text-slate-300">
                  <dt>PPN ({values.ppnPercent}%)</dt>
                  <dd className="font-medium">
                    {formatRupiah(totals.ppnAmount)}
                  </dd>
                </div>
                <div className="border-t border-slate-700 pt-2">
                  <dt className="text-xs text-slate-400">Grand Total</dt>
                  <dd className="text-lg font-bold text-indigo-400">
                    {formatRupiah(totals.grandTotal)}
                  </dd>
                </div>
              </dl>
            ) : (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-950 p-3">
                <p className="text-xs font-medium text-indigo-300">
                  Uang Diterima
                </p>
                <p className="mt-1 text-lg font-bold text-slate-100">
                  {formatRupiah(effectiveTotal)}
                </p>
              </div>
            )}

            <div className="rounded-xl border border-slate-700 bg-slate-950 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Terbilang
              </p>
              <p className="mt-1 text-xs italic leading-relaxed text-slate-200">
                {terbilangText}
              </p>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={handleGeneratePdf}
                disabled={isGenerating}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isGenerating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileText className="h-4 w-4" />
                )}
                <span>
                  {isGenerating
                    ? "Membuat PDF..."
                    : isKwitansi
                      ? "Buat Kwitansi PDF"
                      : "Buat Invoice PDF"}
                </span>
              </button>

              <button
                type="button"
                onClick={handleDownloadCsv}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-indigo-500 hover:bg-indigo-950"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Unduh Rekap CSV</span>
              </button>
            </div>
          </div>
        </aside>
      </div>

      {output && (
        <OutputRelayBar
          outputBytes={output.bytes}
          sourceName={output.sourceName}
          defaultSuffix={output.suffix}
          pageCount={output.pageCount}
          currentTool="/invoice"
        />
      )}
    </div>
  );
}
