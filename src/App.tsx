import {
  Component,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
  Suspense,
  lazy,
} from "react";
import { AppShell } from "./components/AppShell";
import { useActiveDocument } from "./context/ActiveDocumentContext";

const CHUNK_RELOAD_KEY = "pdf-studio-chunk-reload";

async function clearServiceWorkerCaches(): Promise<void> {
  if (typeof caches === "undefined") {
    return;
  }
  try {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  } catch {
    // Ignore cache cleanup errors during recovery
  }
}

function lazyPage<T extends Record<string, unknown>, K extends keyof T>(
  loader: () => Promise<T>,
  exportName: K,
): LazyExoticComponent<ComponentType> {
  return lazy(async () => {
    try {
      const mod = await loader();
      try {
        sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      } catch {
        // Ignore sessionStorage errors
      }
      return { default: mod[exportName] as ComponentType };
    } catch (err) {
      await clearServiceWorkerCaches();
      let shouldReload = false;
      try {
        if (sessionStorage.getItem(CHUNK_RELOAD_KEY) !== "1") {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, "1");
          shouldReload = true;
        }
      } catch {
        // Ignore sessionStorage errors
      }
      if (shouldReload) {
        window.location.reload();
        return new Promise<never>(() => {});
      }
      throw err;
    }
  });
}

const HomePage = lazyPage(() => import("./pages/HomePage"), "HomePage");
const ViewerPage = lazyPage(() => import("./pages/ViewerPage"), "ViewerPage");
const ComparePage = lazyPage(
  () => import("./pages/ComparePage"),
  "ComparePage",
);
const FeaturesPage = lazyPage(
  () => import("./pages/FeaturesPage"),
  "FeaturesPage",
);
const AiDocsPage = lazyPage(() => import("./pages/AiDocsPage"), "AiDocsPage");
const TakeoffPage = lazyPage(
  () => import("./pages/TakeoffPage"),
  "TakeoffPage",
);
const MergePage = lazyPage(() => import("./pages/MergePage"), "MergePage");
const SplitPage = lazyPage(() => import("./pages/SplitPage"), "SplitPage");
const OrganizePage = lazyPage(
  () => import("./pages/OrganizePage"),
  "OrganizePage",
);
const CropPage = lazyPage(() => import("./pages/CropPage"), "CropPage");
const ResizePage = lazyPage(() => import("./pages/ResizePage"), "ResizePage");
const EditPage = lazyPage(() => import("./pages/EditPage"), "EditPage");
const SignPage = lazyPage(() => import("./pages/SignPage"), "SignPage");
const HeaderFooterPage = lazyPage(
  () => import("./pages/HeaderFooterPage"),
  "HeaderFooterPage",
);
const PageNumbersPage = lazyPage(
  () => import("./pages/PageNumbersPage"),
  "PageNumbersPage",
);
const WatermarkPage = lazyPage(
  () => import("./pages/WatermarkPage"),
  "WatermarkPage",
);
const FillFormPage = lazyPage(
  () => import("./pages/FillFormPage"),
  "FillFormPage",
);
const RedactPage = lazyPage(() => import("./pages/RedactPage"), "RedactPage");
const ProtectPage = lazyPage(
  () => import("./pages/ProtectPage"),
  "ProtectPage",
);
const UnlockPage = lazyPage(() => import("./pages/UnlockPage"), "UnlockPage");
const MetadataPage = lazyPage(
  () => import("./pages/MetadataPage"),
  "MetadataPage",
);
const CompressPage = lazyPage(
  () => import("./pages/CompressPage"),
  "CompressPage",
);
const FlattenPage = lazyPage(
  () => import("./pages/FlattenPage"),
  "FlattenPage",
);
const ImageToPdfPage = lazyPage(
  () => import("./pages/ImageToPdfPage"),
  "ImageToPdfPage",
);
const ConvertPage = lazyPage(
  () => import("./pages/ConvertPage"),
  "ConvertPage",
);
const OcrPage = lazyPage(() => import("./pages/OcrPage"), "OcrPage");
const AuditPage = lazyPage(() => import("./pages/AuditPage"), "AuditPage");
const RabPage = lazyPage(() => import("./pages/RabPage"), "RabPage");
const SCurvePage = lazyPage(() => import("./pages/SCurvePage"), "SCurvePage");
const RevisionPage = lazyPage(
  () => import("./pages/RevisionPage"),
  "RevisionPage",
);
const BastPage = lazyPage(() => import("./pages/BastPage"), "BastPage");
const DailyReportPage = lazyPage(
  () => import("./pages/DailyReportPage"),
  "DailyReportPage",
);
const BatchPage = lazyPage(() => import("./pages/BatchPage"), "BatchPage");
const FormBuilderPage = lazyPage(
  () => import("./pages/FormBuilderPage"),
  "FormBuilderPage",
);
const JsaPage = lazyPage(() => import("./pages/JsaPage"), "JsaPage");
const BookletPage = lazyPage(
  () => import("./pages/BookletPage"),
  "BookletPage",
);
const BleedPage = lazyPage(() => import("./pages/BleedPage"), "BleedPage");
const PrintCheckPage = lazyPage(
  () => import("./pages/PrintCheckPage"),
  "PrintCheckPage",
);
const ContactSheetPage = lazyPage(
  () => import("./pages/ContactSheetPage"),
  "ContactSheetPage",
);
const SkripsiPage = lazyPage(
  () => import("./pages/SkripsiPage"),
  "SkripsiPage",
);
const HandoutPage = lazyPage(
  () => import("./pages/HandoutPage"),
  "HandoutPage",
);
const BookSplitPage = lazyPage(
  () => import("./pages/BookSplitPage"),
  "BookSplitPage",
);
const FlashcardPage = lazyPage(
  () => import("./pages/FlashcardPage"),
  "FlashcardPage",
);
const AdvisorNotesPage = lazyPage(
  () => import("./pages/AdvisorNotesPage"),
  "AdvisorNotesPage",
);
const PdfColorModePage = lazyPage(
  () => import("./pages/PdfColorModePage"),
  "PdfColorModePage",
);
const JournalMobilePage = lazyPage(
  () => import("./pages/JournalMobilePage"),
  "JournalMobilePage",
);
const CitationPage = lazyPage(
  () => import("./pages/CitationPage"),
  "CitationPage",
);
const CheatSheetPage = lazyPage(
  () => import("./pages/CheatSheetPage"),
  "CheatSheetPage",
);
const ExamSheetPage = lazyPage(
  () => import("./pages/ExamSheetPage"),
  "ExamSheetPage",
);
const JournalExtractPage = lazyPage(
  () => import("./pages/JournalExtractPage"),
  "JournalExtractPage",
);
const InvoicePage = lazyPage(
  () => import("./pages/InvoicePage"),
  "InvoicePage",
);
const AtsCvPage = lazyPage(() => import("./pages/AtsCvPage"), "AtsCvPage");
const ThesisCoverPage = lazyPage(
  () => import("./pages/ThesisCoverPage"),
  "ThesisCoverPage",
);
const ThesisAuditPage = lazyPage(
  () => import("./pages/ThesisAuditPage"),
  "ThesisAuditPage",
);

const ROUTE_COMPONENTS: Record<string, LazyExoticComponent<ComponentType>> = {
  "/": HomePage,
  "/viewer": ViewerPage,
  "/compare": ComparePage,
  "/fitur": FeaturesPage,
  "/ai-docs": AiDocsPage,
  "/invoice": InvoicePage,
  "/cv-ats": AtsCvPage,
  "/takeoff": TakeoffPage,
  "/merge": MergePage,
  "/split": SplitPage,
  "/organize": OrganizePage,
  "/crop": CropPage,
  "/resize": ResizePage,
  "/edit": EditPage,
  "/sign": SignPage,
  "/header-footer": HeaderFooterPage,
  "/page-numbers": PageNumbersPage,
  "/watermark": WatermarkPage,
  "/fill-form": FillFormPage,
  "/redact": RedactPage,
  "/protect": ProtectPage,
  "/unlock": UnlockPage,
  "/metadata": MetadataPage,
  "/compress": CompressPage,
  "/flatten": FlattenPage,
  "/image-to-pdf": ImageToPdfPage,
  "/convert": ConvertPage,
  "/ocr": OcrPage,
  "/audit": AuditPage,
  "/rab": RabPage,
  "/kurva-s": SCurvePage,
  "/revisi": RevisionPage,
  "/bast": BastPage,
  "/laporan": DailyReportPage,
  "/batch": BatchPage,
  "/form-builder": FormBuilderPage,
  "/jsa": JsaPage,
  "/booklet": BookletPage,
  "/bleed": BleedPage,
  "/print-check": PrintCheckPage,
  "/contact-sheet": ContactSheetPage,
  "/skripsi": SkripsiPage,
  "/handout": HandoutPage,
  "/book-split": BookSplitPage,
  "/flashcard": FlashcardPage,
  "/revisi-dosen": AdvisorNotesPage,
  "/invert-pdf": PdfColorModePage,
  "/jurnal-mobile": JournalMobilePage,
  "/sitasi": CitationPage,
  "/cheat-sheet": CheatSheetPage,
  "/lembar-ujian": ExamSheetPage,
  "/ekstrak-jurnal": JournalExtractPage,
  "/cover-skripsi": ThesisCoverPage,
  "/audit-skripsi": ThesisAuditPage,
};

function RouteFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-sm text-slate-300">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
        <span>Memuat halaman...</span>
      </div>
    </div>
  );
}

interface RouteErrorBoundaryProps {
  onGoHome: () => void;
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  error: Error | null;
}

class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  override state: RouteErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return { error };
  }

  private handleReload = () => {
    void clearServiceWorkerCaches().finally(() => {
      window.location.reload();
    });
  };

  private handleGoHome = () => {
    this.setState({ error: null });
    this.props.onGoHome();
  };

  override render() {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-[50vh] items-center justify-center p-4">
        <div
          role="alert"
          className="w-full max-w-md space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-sm"
        >
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-slate-100">
              Halaman gagal dimuat
            </h2>
            <p className="text-sm text-slate-300">
              Kemungkinan aplikasi baru saja diperbarui atau koneksi terputus
              saat memuat modul halaman. Muat ulang halaman untuk mengambil
              versi terbaru.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center justify-center rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-600"
            >
              Muat Ulang Halaman
            </button>
            <button
              type="button"
              onClick={this.handleGoHome}
              className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-700"
            >
              Kembali ke Beranda
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export function App() {
  const { currentPath, navigate } = useActiveDocument();
  const ActivePage = ROUTE_COMPONENTS[currentPath] ?? HomePage;

  return (
    <AppShell>
      <RouteErrorBoundary key={currentPath} onGoHome={() => navigate("/")}>
        <Suspense fallback={<RouteFallback />}>
          <ActivePage />
        </Suspense>
      </RouteErrorBoundary>
    </AppShell>
  );
}
