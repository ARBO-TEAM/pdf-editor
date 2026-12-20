import {
  ArrowLeftRight,
  BookOpen,
  BookOpenCheck,
  BookText,
  Bot,
  Boxes,
  Brain,
  Calculator,
  Camera,
  ChartLine,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  ClipboardPenLine,
  Columns2,
  Contrast,
  Crop,
  Download,
  Eye,
  EyeOff,
  FileCheck,
  FileCode2,
  FileQuestion,
  FileSearch,
  FileSignature,
  FileSpreadsheet,
  FileText,
  Frame,
  GraduationCap,
  Grid3x3,
  HardHat,
  Hash,
  HelpCircle,
  History,
  Home,
  ImagePlus,
  Layers,
  Layers2,
  LayoutGrid,
  ListTree,
  Lock,
  LogOut,
  Menu,
  MessageSquareText,
  Minimize2,
  Moon,
  MoonStar,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  PanelTop,
  Pencil,
  PenTool,
  Quote,
  ReceiptText,
  Ruler,
  Scaling,
  ScanText,
  Scissors,
  Search,
  ShieldCheck,
  Smartphone,
  Stamp,
  Sun,
  Tags,
  Unlock,
  UserRoundCheck,
  X,
} from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Toaster, toast } from "sonner";
import { useActiveDocument } from "../context/ActiveDocumentContext";
import { usePwaStatus } from "../hooks/usePwaStatus";
import {
  APP_ROUTES,
  type AppRoute,
  findRoute,
  SIDEBAR_GROUPS,
  type SidebarGroup,
} from "../routes";
import { CommandPalette } from "./CommandPalette";
import { useConfirm } from "./ConfirmDialog";
import { WelcomeModal } from "./WelcomeModal";

type ThemeMode = "light" | "dark";
type CollapsedGroupsState = Partial<Record<SidebarGroup, boolean>>;

const THEME_STORAGE_KEY = "pdf-studio-theme";
const COLLAPSED_GROUPS_STORAGE_KEY = "pdf-studio-collapsed-groups";

const ROUTE_ICONS: Record<string, typeof FileText> = {
  "/": Home,
  "/viewer": Eye,
  "/compare": Columns2,
  "/fitur": ListTree,
  "/ai-docs": Bot,
  "/invoice": ReceiptText,
  "/cv-ats": UserRoundCheck,
  "/takeoff": Ruler,
  "/merge": Layers,
  "/split": Scissors,
  "/organize": LayoutGrid,
  "/crop": Crop,
  "/resize": Scaling,
  "/edit": Pencil,
  "/sign": PenTool,
  "/header-footer": PanelTop,
  "/page-numbers": Hash,
  "/watermark": Stamp,
  "/fill-form": ClipboardList,
  "/redact": EyeOff,
  "/protect": Lock,
  "/unlock": Unlock,
  "/metadata": Tags,
  "/compress": Minimize2,
  "/flatten": Layers2,
  "/image-to-pdf": ImagePlus,
  "/convert": ArrowLeftRight,
  "/ocr": ScanText,
  "/audit": ClipboardCheck,
  "/rab": Calculator,
  "/kurva-s": ChartLine,
  "/revisi": History,
  "/bast": FileSignature,
  "/laporan": Camera,
  "/jsa": HardHat,
  "/booklet": BookOpen,
  "/bleed": Frame,
  "/print-check": Contrast,
  "/contact-sheet": Grid3x3,
  "/skripsi": GraduationCap,
  "/handout": NotebookPen,
  "/book-split": BookOpenCheck,
  "/flashcard": Brain,
  "/revisi-dosen": MessageSquareText,
  "/invert-pdf": MoonStar,
  "/jurnal-mobile": Smartphone,
  "/sitasi": Quote,
  "/cheat-sheet": FileSpreadsheet,
  "/lembar-ujian": FileQuestion,
  "/ekstrak-jurnal": FileCode2,
  "/cover-skripsi": BookText,
  "/audit-skripsi": FileSearch,
  "/batch": Boxes,
  "/form-builder": ClipboardPenLine,
};

function getInitialTheme(): ThemeMode {
  if (typeof document !== "undefined") {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "dark" || attr === "light") {
      return attr;
    }
  }
  if (typeof localStorage !== "undefined") {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") {
      return saved;
    }
  }
  return "light";
}

function getInitialCollapsedGroups(): CollapsedGroupsState {
  if (typeof localStorage === "undefined") {
    return {};
  }
  try {
    const raw = localStorage.getItem(COLLAPSED_GROUPS_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const next: CollapsedGroupsState = {};
    const record = parsed as Record<string, unknown>;
    for (const group of SIDEBAR_GROUPS) {
      if (record[group] === true) {
        next[group] = true;
      }
    }
    return next;
  } catch {
    return {};
  }
}

function matchesSidebarQuery(
  route: AppRoute,
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) {
    return true;
  }
  return (
    route.label.toLowerCase().includes(normalizedQuery) ||
    route.description.toLowerCase().includes(normalizedQuery) ||
    route.path.toLowerCase().includes(normalizedQuery) ||
    route.keywords.some((kw) => kw.toLowerCase().includes(normalizedQuery))
  );
}

export interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const {
    activeDoc,
    currentPath,
    navigate,
    clearActiveDocument,
    clearAllAndExit,
  } = useActiveDocument();
  const { confirm } = useConfirm();
  const { canInstall, isInstalled, isOnline, promptInstall } = usePwaStatus();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<CollapsedGroupsState>(
    getInitialCollapsedGroups,
  );
  const [sidebarFilter, setSidebarFilter] = useState("");
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarFilterId = useId();

  const currentRoute = useMemo(() => findRoute(currentPath), [currentPath]);
  const normalizedFilter = sidebarFilter.trim().toLowerCase();
  const isFiltering = normalizedFilter.length > 0;

  const groupedRoutes = useMemo(
    () =>
      SIDEBAR_GROUPS.map((group) => ({
        group,
        routes: APP_ROUTES.filter(
          (route) =>
            route.group === group &&
            matchesSidebarQuery(route, normalizedFilter),
        ),
      })).filter((entry) => !isFiltering || entry.routes.length > 0),
    [normalizedFilter, isFiltering],
  );

  useEffect(() => {
    try {
      localStorage.setItem(
        COLLAPSED_GROUPS_STORAGE_KEY,
        JSON.stringify(collapsedGroups),
      );
    } catch {
      return;
    }
  }, [collapsedGroups]);

  useEffect(() => {
    if (!currentRoute) {
      return;
    }
    const activeGroup = currentRoute.group;
    setCollapsedGroups((prev) => {
      if (!prev[activeGroup]) {
        return prev;
      }
      const next = { ...prev };
      delete next[activeGroup];
      return next;
    });
  }, [currentRoute]);

  const toggleGroup = (group: SidebarGroup) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev };
      if (next[group]) {
        delete next[group];
      } else {
        next[group] = true;
      }
      return next;
    });
  };

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    const metaTheme =
      document.getElementById("meta-theme-color") ??
      document.querySelector('meta[name="theme-color"]');
    metaTheme?.setAttribute(
      "content",
      theme === "dark" ? "#14171a" : "#f6f5f1",
    );
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      return;
    }
  }, [theme]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!isSidebarOpen) {
      return;
    }
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setIsSidebarOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => {
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isSidebarOpen]);

  const handleNavigate = (path: string) => {
    navigate(path);
    setIsSidebarOpen(false);
  };

  const closeMobileSidebar = () => {
    setIsSidebarOpen(false);
    menuButtonRef.current?.focus();
  };

  const handleRequestExit = async () => {
    const confirmed = await confirm({
      ariaLabel: "Konfirmasi hapus data lokal",
      title: "Hapus seluruh data lokal & keluar?",
      description:
        "Tindakan ini akan menghapus draft sesi dokumen aktif, anotasi sementara, serta seluruh tanda tangan tersimpan dari penyimpanan lokal browser (IndexedDB).",
      confirmLabel: "Hapus & Keluar",
      cancelLabel: "Batal",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    setIsClearing(true);
    try {
      await clearAllAndExit();
      setIsSidebarOpen(false);
      toast.success("Semua data lokal berhasil dibersihkan.");
    } finally {
      setIsClearing(false);
    }
  };

  const handleRemoveActiveDoc = async () => {
    if (!activeDoc) {
      return;
    }
    const confirmed = await confirm({
      title: "Hapus dokumen aktif?",
      description: `Hapus "${activeDoc.name}" dari sesi aktif? Dokumen di komputer Anda tidak ikut terhapus.`,
      confirmLabel: "Hapus",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }
    clearActiveDocument();
    toast.success("Dokumen aktif dihapus.");
  };

  const handleInstallApp = async () => {
    const outcome = await promptInstall();
    if (outcome === "accepted") {
      toast.success("PDF Studio siap dipasang di perangkat Anda.");
    }
  };

  const isLightTheme = theme === "light";

  return (
    <div className="flex min-h-screen bg-[var(--c-bg)] text-[var(--c-ink)]">
      {isSidebarOpen && (
        <button
          type="button"
          aria-label="Tutup menu samping"
          onClick={closeMobileSidebar}
          className="fixed inset-0 z-30 bg-[var(--c-backdrop)] lg:hidden"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-[var(--c-border)] bg-[var(--c-rail)] transition-[transform,width] duration-200 lg:static lg:translate-x-0 ${
          isCollapsed ? "lg:w-16" : "lg:w-64"
        } ${isSidebarOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div
          className={`flex h-14 items-center border-b border-[var(--c-border)] ${
            isCollapsed
              ? "justify-between px-4 lg:justify-center lg:px-2"
              : "justify-between px-4"
          }`}
        >
          <button
            type="button"
            onClick={() => handleNavigate("/")}
            title="PDF Studio"
            className="flex items-center gap-2.5 text-left"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--c-accent-soft)] text-[var(--c-accent-ink)]">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className={isCollapsed ? "lg:hidden" : ""}>
              <span className="block text-sm font-semibold tracking-tight text-[var(--c-ink)]">
                PDF Studio
              </span>
              {isOnline ? (
                <span className="block text-xs text-[var(--c-ink-muted)]">
                  Privat · Offline
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--c-accent-ink)]">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--c-accent-ink)]"
                    aria-hidden="true"
                  />
                  Mode Offline
                </span>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={closeMobileSidebar}
            aria-label="Tutup sidebar"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[var(--c-ink-muted)] hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)] lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          className={`border-b border-[var(--c-border)] px-2.5 py-2.5 ${
            isCollapsed ? "lg:hidden" : ""
          }`}
        >
          <label htmlFor={sidebarFilterId} className="sr-only">
            Filter alat di sidebar
          </label>
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--c-ink-muted)]"
              aria-hidden="true"
            />
            <input
              id={sidebarFilterId}
              type="search"
              value={sidebarFilter}
              onChange={(e) => setSidebarFilter(e.target.value)}
              placeholder="Filter alat..."
              aria-label="Filter alat"
              className="w-full rounded-lg border border-[var(--c-border)] bg-[var(--c-surface)] py-1.5 pr-7 pl-8 text-xs text-[var(--c-ink)] placeholder:text-[var(--c-ink-muted)] focus:border-[var(--c-accent)]"
            />
            {isFiltering && (
              <button
                type="button"
                onClick={() => setSidebarFilter("")}
                aria-label="Bersihkan filter alat"
                className="absolute right-1.5 rounded p-0.5 text-[var(--c-ink-muted)] hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <nav
          className="flex-1 space-y-3 overflow-y-auto px-2.5 py-3"
          aria-label="Navigasi alat PDF"
        >
          {groupedRoutes.length === 0 ? (
            <p className="px-2.5 py-4 text-center text-xs text-[var(--c-ink-muted)]">
              Tidak ada alat cocok.
            </p>
          ) : (
            groupedRoutes.map(({ group, routes }, groupIndex) => {
              const isGroupCollapsed =
                !isFiltering && Boolean(collapsedGroups[group]);
              const showGroupRoutes = isCollapsed || !isGroupCollapsed;
              return (
                <div
                  key={group}
                  className={
                    groupIndex > 0 && isCollapsed
                      ? "lg:border-t lg:border-[var(--c-border)] lg:pt-3"
                      : ""
                  }
                >
                  <h2 className={isCollapsed ? "mb-1 lg:sr-only" : "mb-1"}>
                    <button
                      type="button"
                      onClick={() => toggleGroup(group)}
                      aria-expanded={!isGroupCollapsed}
                      className="flex w-full items-center justify-between rounded-md px-2.5 py-1 text-left text-xs font-semibold tracking-wider text-[var(--c-ink-muted)] transition-colors hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)]"
                    >
                      <span>{group}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                          isGroupCollapsed ? "-rotate-90" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </h2>
                  {showGroupRoutes && (
                    <ul className="space-y-0.5">
                      {routes.map((route) => {
                        const isActive = currentPath === route.path;
                        const RouteIcon = ROUTE_ICONS[route.path] ?? FileCheck;
                        return (
                          <li key={route.path}>
                            <button
                              type="button"
                              data-nav-tool="true"
                              aria-current={isActive ? "page" : undefined}
                              onClick={() => handleNavigate(route.path)}
                              title={route.label}
                              className={`flex min-h-11 w-full items-center rounded-lg py-2 text-left text-sm transition-colors lg:min-h-0 lg:py-1.5 ${
                                isCollapsed
                                  ? "gap-2.5 px-2.5 lg:justify-center lg:px-0"
                                  : "gap-2.5 px-2.5"
                              } ${
                                isActive
                                  ? "bg-[var(--c-accent-soft)] font-medium text-[var(--c-accent-ink)] ring-1 ring-[var(--c-accent)]/30"
                                  : "text-[var(--c-ink-soft)] hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)]"
                              }`}
                            >
                              <RouteIcon
                                className="h-4 w-4 shrink-0"
                                aria-hidden="true"
                              />
                              <span
                                className={
                                  isCollapsed
                                    ? "truncate lg:sr-only"
                                    : "truncate"
                                }
                              >
                                {route.label}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })
          )}
        </nav>

        <div className="space-y-1.5 border-t border-[var(--c-border)] p-2.5">
          {canInstall && !isInstalled && (
            <button
              type="button"
              onClick={() => void handleInstallApp()}
              title="Instal Aplikasi"
              className={`flex min-h-11 w-full items-center rounded-lg border border-[var(--c-accent)]/30 bg-[var(--c-accent-soft)] py-2 text-sm font-medium text-[var(--c-accent-ink)] transition-colors hover:bg-[var(--c-surface-alt)] lg:min-h-0 lg:py-2 ${
                isCollapsed
                  ? "gap-2.5 px-2.5 lg:justify-center lg:px-0"
                  : "gap-2.5 px-2.5"
              }`}
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className={isCollapsed ? "lg:sr-only" : ""}>
                Instal Aplikasi
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleRequestExit()}
            disabled={isClearing}
            title="Keluar & Bersihkan Data"
            className={`flex min-h-11 w-full items-center rounded-lg py-2 text-sm font-medium text-[var(--c-err-ink)] transition-colors hover:bg-[var(--c-err-bg)] disabled:opacity-50 lg:min-h-0 lg:py-2 ${
              isCollapsed
                ? "gap-2.5 px-2.5 lg:justify-center lg:px-0"
                : "gap-2.5 px-2.5"
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className={isCollapsed ? "lg:sr-only" : ""}>
              Keluar &amp; Bersihkan Data
            </span>
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-[var(--c-border)] bg-[var(--c-bg)] px-3 sm:gap-3 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setIsSidebarOpen(true)}
              aria-label="Buka menu navigasi"
              aria-expanded={isSidebarOpen}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--c-border)] bg-[var(--c-surface)] text-[var(--c-ink-soft)] hover:bg-[var(--c-surface-alt)] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsCollapsed((prev) => !prev)}
              aria-expanded={!isCollapsed}
              aria-label={isCollapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
              title={isCollapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
              className="hidden h-9 w-9 items-center justify-center rounded-lg border border-[var(--c-border)] bg-[var(--c-surface)] text-[var(--c-ink-soft)] transition-colors hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)] lg:inline-flex"
            >
              {isCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
            <div className="min-w-0">
              {currentPath === "/" ? (
                <p className="truncate text-sm font-semibold text-[var(--c-ink)] sm:text-base">
                  {currentRoute?.label ?? "Beranda"}
                </p>
              ) : (
                <h1 className="truncate text-sm font-semibold text-[var(--c-ink)] sm:text-base">
                  {currentRoute?.label ?? "Halaman Tidak Ditemukan"}
                </h1>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {activeDoc && (
              <>
                <button
                  type="button"
                  onClick={() => handleNavigate("/viewer")}
                  title={`Dokumen aktif: ${activeDoc.name}`}
                  className="flex max-w-28 items-center gap-1.5 rounded-full border border-[var(--c-accent)]/30 bg-[var(--c-accent-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--c-accent-ink)] transition-colors hover:bg-[var(--c-surface-alt)] sm:max-w-64 sm:gap-2 sm:px-3"
                >
                  <FileText className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{activeDoc.name}</span>
                  {activeDoc.pageCount !== undefined && (
                    <span className="hidden shrink-0 text-xs opacity-80 sm:inline">
                      {activeDoc.pageCount} hal
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleRemoveActiveDoc()}
                  aria-label="Hapus dokumen aktif dari header"
                  title="Hapus dokumen aktif"
                  className="hidden h-7 w-7 items-center justify-center rounded-full border border-[var(--c-border)] bg-[var(--c-surface)] text-[var(--c-ink-muted)] transition-colors hover:border-[var(--c-err-ink)]/40 hover:bg-[var(--c-err-bg)] hover:text-[var(--c-err-ink)] sm:inline-flex"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setIsGuideOpen(true)}
              aria-label="Panduan penggunaan"
              title="Panduan penggunaan"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--c-border)] bg-[var(--c-surface)] text-[var(--c-ink-soft)] transition-colors hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)]"
            >
              <HelpCircle className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() =>
                setTheme((prev) => (prev === "light" ? "dark" : "light"))
              }
              aria-label={
                isLightTheme ? "Ubah ke mode gelap" : "Ubah ke mode terang"
              }
              title={
                isLightTheme ? "Ubah ke mode gelap" : "Ubah ke mode terang"
              }
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--c-border)] bg-[var(--c-surface)] text-[var(--c-ink-soft)] transition-colors hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)]"
            >
              {isLightTheme ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsPaletteOpen(true)}
              className="flex h-9 items-center gap-2 rounded-lg border border-[var(--c-border)] bg-[var(--c-surface)] px-3 text-xs text-[var(--c-ink-soft)] transition-colors hover:border-[var(--c-border-strong)] hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)]"
            >
              <Search className="h-3.5 w-3.5 text-[var(--c-ink-muted)]" />
              <span className="hidden sm:inline">Cari alat...</span>
              <kbd className="rounded bg-[var(--c-surface-alt)] px-1.5 py-0.5 font-mono text-xs text-[var(--c-ink-muted)]">
                Ctrl+K
              </kbd>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>

      <CommandPalette
        open={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
      />

      <WelcomeModal
        forceOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
      />

      <Toaster position="bottom-right" theme={theme} richColors closeButton />
    </div>
  );
}
