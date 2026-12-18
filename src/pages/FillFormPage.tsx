import {
  AlertCircle,
  Check,
  ClipboardList,
  FileQuestion,
  Loader2,
} from "lucide-react";
import { useState } from "react";
import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFRadioGroup,
  PDFTextField,
} from "pdf-lib";
import { toast } from "sonner";
import { OutputRelayBar } from "../components/OutputRelayBar";
import { PdfDropzone } from "../components/PdfDropzone";
import {
  type ActiveDocument,
  useActiveDocument,
} from "../context/ActiveDocumentContext";

type FormFieldDescriptor =
  | {
      name: string;
      kind: "text";
      value: string;
      multiline: boolean;
    }
  | {
      name: string;
      kind: "checkbox";
      checked: boolean;
    }
  | {
      name: string;
      kind: "dropdown";
      options: string[];
      value: string;
    }
  | {
      name: string;
      kind: "radio";
      options: string[];
      value: string;
    };

export function FillFormPage() {
  const { activeDoc, setActiveDocument } = useActiveDocument();
  const [docState, setDocState] = useState<{
    name: string;
    buffer: ArrayBuffer;
    pageCount: number;
  } | null>(null);
  const [fields, setFields] = useState<FormFieldDescriptor[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBytes, setOutputBytes] = useState<Uint8Array | null>(null);

  const loadFormFields = async (name: string, buffer: ArrayBuffer) => {
    setIsLoading(true);
    setErrorMsg(null);
    setOutputBytes(null);
    try {
      const pdfDoc = await PDFDocument.load(buffer);
      const form = pdfDoc.getForm();
      const rawFields = form.getFields();
      const parsed: FormFieldDescriptor[] = [];

      for (const field of rawFields) {
        const fieldName = field.getName();
        if (field instanceof PDFTextField) {
          let textVal = "";
          let multiline = false;
          try {
            textVal = field.getText() ?? "";
            multiline = field.isMultiline();
          } catch {
            textVal = "";
          }
          parsed.push({
            name: fieldName,
            kind: "text",
            value: textVal,
            multiline,
          });
        } else if (field instanceof PDFCheckBox) {
          let checked = false;
          try {
            checked = field.isChecked();
          } catch {
            checked = false;
          }
          parsed.push({ name: fieldName, kind: "checkbox", checked });
        } else if (field instanceof PDFDropdown) {
          let options: string[] = [];
          let selected = "";
          try {
            options = field.getOptions();
            selected = field.getSelected()[0] ?? "";
          } catch {
            options = [];
          }
          parsed.push({
            name: fieldName,
            kind: "dropdown",
            options,
            value: selected,
          });
        } else if (field instanceof PDFRadioGroup) {
          let options: string[] = [];
          let selected = "";
          try {
            options = field.getOptions();
            selected = field.getSelected() ?? "";
          } catch {
            options = [];
          }
          parsed.push({
            name: fieldName,
            kind: "radio",
            options,
            value: selected,
          });
        }
      }

      setFields(parsed);
      setDocState({ name, buffer, pageCount: pdfDoc.getPageCount() });
      if (parsed.length === 0) {
        toast.info(`"${name}" tidak memiliki kolom formulir interaktif.`);
      } else {
        toast.success(`"${name}" dimuat (${parsed.length} kolom formulir).`);
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal membaca kolom formulir PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setActiveDocument({ name: file.name, buffer, lastTool: "/fill-form" });
    await loadFormFields(file.name, buffer);
  };

  const handleUseActiveDoc = async (doc: ActiveDocument) => {
    await loadFormFields(doc.name, doc.buffer);
  };

  const updateFieldValue = (
    name: string,
    updater: (field: FormFieldDescriptor) => FormFieldDescriptor,
  ) => {
    setFields((prev) => prev.map((f) => (f.name === name ? updater(f) : f)));
    setOutputBytes(null);
  };

  const handleSaveForm = async () => {
    if (!docState) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const pdfDoc = await PDFDocument.load(docState.buffer);
      const form = pdfDoc.getForm();

      for (const item of fields) {
        if (item.kind === "text") {
          form.getTextField(item.name).setText(item.value);
        } else if (item.kind === "checkbox") {
          const cb = form.getCheckBox(item.name);
          if (item.checked) {
            cb.check();
          } else {
            cb.uncheck();
          }
        } else if (item.kind === "dropdown") {
          if (item.value) {
            form.getDropdown(item.name).select(item.value);
          }
        } else if (item.kind === "radio") {
          if (item.value) {
            form.getRadioGroup(item.name).select(item.value);
          }
        }
      }

      const saved = await pdfDoc.save();
      setOutputBytes(saved);
      toast.success("Isian formulir berhasil disimpan ke PDF.");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal menyimpan isian formulir ke PDF.";
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Isi Formulir PDF
        </h1>
        <p className="text-sm text-slate-400">
          Deteksi dan isi kolom AcroForm interaktif (teks, kotak centang,
          dropdown, dan pilihan radio).
        </p>
      </header>

      <PdfDropzone
        allowActiveDoc={Boolean(activeDoc) && !docState}
        onFilesSelected={handleFilesSelected}
        onUseActiveDoc={handleUseActiveDoc}
        label="Unggah PDF yang memiliki kolom formulir"
        sampleId="form-sample"
      />

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {isLoading && (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-10 text-sm text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
          <span>Memindai kolom AcroForm...</span>
        </div>
      )}

      {docState && !isLoading && fields.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-10 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800 text-slate-400">
            <FileQuestion className="h-6 w-6" />
          </span>
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-200">
              Tidak ada kolom formulir interaktif
            </h2>
            <p className="max-w-md text-xs text-slate-400">
              Dokumen{" "}
              <span className="font-medium text-slate-200">
                {docState.name}
              </span>{" "}
              tidak memiliki field AcroForm. Gunakan halaman Edit jika ingin
              mengetik teks bebas di atas PDF.
            </p>
          </div>
        </div>
      )}

      {docState && !isLoading && fields.length > 0 && (
        <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <ClipboardList className="h-4 w-4 text-indigo-400" />
              <span>{docState.name}</span>
            </div>
            <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300">
              {fields.length} kolom
            </span>
          </div>

          <div className="grid gap-4">
            {fields.map((field) => {
              const inputId = `acro-${field.name}`;
              if (field.kind === "text") {
                return (
                  <div key={field.name} className="space-y-1.5">
                    <label
                      htmlFor={inputId}
                      className="block text-xs font-medium text-slate-300"
                    >
                      {field.name}
                    </label>
                    {field.multiline ? (
                      <textarea
                        id={inputId}
                        rows={3}
                        value={field.value}
                        onChange={(e) =>
                          updateFieldValue(field.name, (prev) =>
                            prev.kind === "text"
                              ? { ...prev, value: e.target.value }
                              : prev,
                          )
                        }
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                      />
                    ) : (
                      <input
                        id={inputId}
                        type="text"
                        value={field.value}
                        onChange={(e) =>
                          updateFieldValue(field.name, (prev) =>
                            prev.kind === "text"
                              ? { ...prev, value: e.target.value }
                              : prev,
                          )
                        }
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                      />
                    )}
                  </div>
                );
              }

              if (field.kind === "checkbox") {
                return (
                  <label
                    key={field.name}
                    htmlFor={inputId}
                    className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-200"
                  >
                    <input
                      id={inputId}
                      type="checkbox"
                      checked={field.checked}
                      onChange={(e) =>
                        updateFieldValue(field.name, (prev) =>
                          prev.kind === "checkbox"
                            ? { ...prev, checked: e.target.checked }
                            : prev,
                        )
                      }
                      className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
                    />
                    <span>{field.name}</span>
                  </label>
                );
              }

              if (field.kind === "dropdown") {
                return (
                  <div key={field.name} className="space-y-1.5">
                    <label
                      htmlFor={inputId}
                      className="block text-xs font-medium text-slate-300"
                    >
                      {field.name}
                    </label>
                    <select
                      id={inputId}
                      value={field.value}
                      onChange={(e) =>
                        updateFieldValue(field.name, (prev) =>
                          prev.kind === "dropdown"
                            ? { ...prev, value: e.target.value }
                            : prev,
                        )
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="">-- Pilih --</option>
                      {field.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              }

              return (
                <fieldset
                  key={field.name}
                  className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5"
                >
                  <legend className="px-1 text-xs font-medium text-slate-300">
                    {field.name}
                  </legend>
                  <div className="flex flex-wrap gap-3">
                    {field.options.map((opt) => (
                      <label
                        key={opt}
                        className="flex cursor-pointer items-center gap-2 text-xs text-slate-200"
                      >
                        <input
                          type="radio"
                          name={inputId}
                          value={opt}
                          checked={field.value === opt}
                          onChange={() =>
                            updateFieldValue(field.name, (prev) =>
                              prev.kind === "radio"
                                ? { ...prev, value: opt }
                                : prev,
                            )
                          }
                          className="accent-indigo-500"
                        />
                        <span>{opt}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleSaveForm}
            disabled={isSaving}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:opacity-50"
          >
            {isSaving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            <span>Simpan Isian Formulir</span>
          </button>
        </section>
      )}

      {outputBytes && docState && (
        <OutputRelayBar
          outputBytes={outputBytes}
          sourceName={docState.name}
          defaultSuffix="filled"
          pageCount={docState.pageCount}
          currentTool="/fill-form"
        />
      )}
    </div>
  );
}
