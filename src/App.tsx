import {
  type ComponentType,
  type LazyExoticComponent,
  Suspense,
  lazy,
} from "react";
import { AppShell } from "./components/AppShell";
import { useActiveDocument } from "./context/ActiveDocumentContext";

function lazyPage<T extends Record<string, unknown>, K extends keyof T>(
  loader: () => Promise<T>,
  exportName: K,
): LazyExoticComponent<ComponentType> {
  return lazy(() =>
    loader().then((m) => ({ default: m[exportName] as ComponentType })),
  );
}

const HomePage = lazyPage(() => import("./pages/HomePage"), "HomePage");
const ViewerPage = lazyPage(() => import("./pages/ViewerPage"), "ViewerPage");
const ComparePage = lazyPage(
  () => import("./pages/ComparePage"),
  "ComparePage",
);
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
const ConvertPage = lazyPage(
  () => import("./pages/ConvertPage"),
  "ConvertPage",
);
const OcrPage = lazyPage(() => import("./pages/OcrPage"), "OcrPage");

const ROUTE_COMPONENTS: Record<string, LazyExoticComponent<ComponentType>> = {
  "/": HomePage,
  "/viewer": ViewerPage,
  "/compare": ComparePage,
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
  "/convert": ConvertPage,
  "/ocr": OcrPage,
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

export function App() {
  const { currentPath } = useActiveDocument();
  const ActivePage = ROUTE_COMPONENTS[currentPath] ?? HomePage;

  return (
    <AppShell>
      <Suspense fallback={<RouteFallback />}>
        <ActivePage />
      </Suspense>
    </AppShell>
  );
}
