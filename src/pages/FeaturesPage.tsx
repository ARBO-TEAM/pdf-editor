import {
  ArrowRight,
  Bot,
  Building2,
  FileText,
  Globe,
  GraduationCap,
  Layers,
  Lock,
  Palette,
  Search,
  SlidersHorizontal,
  Terminal,
  Wrench,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { getAgentCommandsForRoute } from "../agent/catalog";
import { useActiveDocument } from "../context/ActiveDocumentContext";
import {
  APP_ROUTES,
  type AppRoute,
  SIDEBAR_GROUPS,
  type SidebarGroup,
} from "../routes";

const GROUP_META: Record<
  SidebarGroup,
  { title: string; subtitle: string; icon: typeof FileText }
> = {
  UMUM: {
    title: "Umum",
    subtitle: "Beranda, baca PDF, dan perbandingan dokumen",
    icon: FileText,
  },
  PROYEK: {
    title: "Proyek & Lelang",
    subtitle:
      "Takeoff, RAB, Kurva-S, revisi gambar, BAST, laporan foto, JSA K3, dan audit lelang",
    icon: Building2,
  },
  "DESAIN & CETAK": {
    title: "Desain & Percetakan",
    subtitle:
      "Booklet lipat, bleed & crop mark, grayscale DPI, dan contact sheet",
    icon: Palette,
  },
  AKADEMIK: {
    title: "Pelajar & Mahasiswa",
    subtitle:
      "Format skripsi, slide catatan, pisah buku, flashcard, revisi dosen, sitasi, dan jurnal",
    icon: GraduationCap,
  },
  "ATUR HALAMAN": {
    title: "Atur Halaman",
    subtitle: "Gabung, pisah, kelola, crop, dan ubah ukuran halaman",
    icon: Layers,
  },
  EDIT: {
    title: "Edit & Anotasi",
    subtitle: "Teks, tanda tangan, header/footer, watermark, dan formulir",
    icon: Wrench,
  },
  KEAMANAN: {
    title: "Keamanan & Privasi",
    subtitle: "Redaksi permanen, kunci kata sandi, buka kunci, dan metadata",
    icon: Lock,
  },
  OPTIMASI: {
    title: "Optimasi & Konversi",
    subtitle: "Kompresi, proses massal, ratakan PDF, gambar ke PDF, dan OCR",
    icon: SlidersHorizontal,
  },
};

function groupToSlug(group: SidebarGroup): string {
  return group
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function matchesSearch(route: AppRoute, normalizedQuery: string): boolean {
  if (!normalizedQuery) {
    return true;
  }
  return (
    route.label.toLowerCase().includes(normalizedQuery) ||
    route.description.toLowerCase().includes(normalizedQuery) ||
    route.path.toLowerCase().includes(normalizedQuery) ||
    route.group.toLowerCase().includes(normalizedQuery) ||
    route.keywords.some((kw) => kw.toLowerCase().includes(normalizedQuery))
  );
}

function getAgentBadge(
  routePath: string,
): { label: string; isBrowserOnly: boolean } | null {
  const commands = getAgentCommandsForRoute(routePath);
  if (commands.length === 0) {
    return null;
  }
  const hasBunMode = commands.some((cmd) => cmd.mode === "bun");
  return hasBunMode
    ? { label: "CLI / MCP", isBrowserOnly: false }
    : { label: "Browser Bridge", isBrowserOnly: true };
}

export function FeaturesPage() {
  const { navigate } = useActiveDocument();
  const [query, setQuery] = useState("");

  const normalizedQuery = query.trim().toLowerCase();

  const groupedSections = useMemo(() => {
    return SIDEBAR_GROUPS.map((group) => {
      const slug = groupToSlug(group);
      const routes = APP_ROUTES.filter(
        (route) =>
          route.group === group && matchesSearch(route, normalizedQuery),
      );
      return { group, slug, routes };
    });
  }, [normalizedQuery]);

  const totalMatching = useMemo(
    () =>
      groupedSections.reduce((sum, section) => sum + section.routes.length, 0),
    [groupedSections],
  );

  const visibleSections = useMemo(
    () => groupedSections.filter((section) => section.routes.length > 0),
    [groupedSections],
  );

  const jumpToGroup = (slug: string) => {
    const target = document.getElementById(`group-${slug}`);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-col gap-4 border-b border-[var(--c-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--c-ink)] sm:text-3xl">
            Daftar Fitur &amp; Daftar Isi
          </h1>
          <p className="text-sm text-[var(--c-ink-muted)]">
            {APP_ROUTES.length} alat tersedia dalam {SIDEBAR_GROUPS.length}{" "}
            kategori. Semua berjalan lokal di browser tanpa unggah ke server.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate("/ai-docs")}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-[var(--c-accent)]/35 bg-[var(--c-accent-soft)] px-4 py-2 text-sm font-medium text-[var(--c-accent-ink)] transition-colors hover:opacity-90"
        >
          <Bot className="h-4 w-4" aria-hidden="true" />
          <span>Panduan AI Agent</span>
        </button>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--c-ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Cari alat berdasarkan nama, deskripsi, path (/compress), atau kata kunci..."
            aria-label="Cari fitur PDF Studio"
            className="w-full rounded-xl border border-[var(--c-border)] bg-[var(--c-surface)] py-2.5 pl-9 pr-9 text-sm text-[var(--c-ink)] placeholder:text-[var(--c-ink-muted)] focus:border-[var(--c-accent)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Hapus pencarian"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[var(--c-ink-muted)] hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
        {normalizedQuery && (
          <p className="text-xs font-medium text-[var(--c-ink-muted)] sm:shrink-0">
            {totalMatching} dari {APP_ROUTES.length} alat cocok
          </p>
        )}
      </div>

      <nav
        aria-label="Daftar Isi Kategori"
        className="rounded-xl border border-[var(--c-border)] bg-[var(--c-surface)] p-4"
      >
        <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[var(--c-ink-muted)]">
          Daftar Isi
        </p>
        <div className="flex flex-wrap gap-2">
          {groupedSections.map(({ group, slug, routes }) => {
            const meta = GROUP_META[group];
            const isEmpty = routes.length === 0;
            return (
              <button
                key={group}
                type="button"
                disabled={isEmpty}
                onClick={() => jumpToGroup(slug)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--c-border)] bg-[var(--c-surface-alt)] px-3 py-1 text-xs font-medium text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)] hover:bg-[var(--c-accent-soft)] hover:text-[var(--c-accent-ink)] disabled:opacity-45"
              >
                <span>{meta.title}</span>
                <span className="rounded-full bg-[var(--c-surface)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--c-ink-muted)]">
                  {routes.length}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {visibleSections.length === 0 ? (
        <div className="rounded-xl border border-[var(--c-border)] bg-[var(--c-surface)] px-6 py-12 text-center">
          <p className="text-sm font-medium text-[var(--c-ink)]">
            Tidak ada alat yang cocok dengan &ldquo;{query}&rdquo;.
          </p>
          <p className="mt-1 text-xs text-[var(--c-ink-muted)]">
            Coba kata kunci lain seperti kompres, skripsi, rab, atau hapus
            filter pencarian.
          </p>
          <button
            type="button"
            onClick={() => setQuery("")}
            className="mt-4 rounded-lg border border-[var(--c-border)] bg-[var(--c-surface-alt)] px-3.5 py-1.5 text-xs font-medium text-[var(--c-ink)] hover:opacity-90"
          >
            Reset Pencarian
          </button>
        </div>
      ) : (
        <div className="space-y-8">
          {visibleSections.map(({ group, slug, routes }) => {
            const meta = GROUP_META[group];
            const Icon = meta.icon;
            return (
              <section
                key={group}
                id={`group-${slug}`}
                className="scroll-mt-6 space-y-3"
              >
                <div className="flex items-start justify-between gap-3 border-b border-[var(--c-border)] pb-2.5">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--c-accent-soft)] text-[var(--c-accent-ink)]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <h2 className="text-base font-semibold text-[var(--c-ink)]">
                        {meta.title}
                      </h2>
                      <p className="text-xs text-[var(--c-ink-muted)]">
                        {meta.subtitle}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-[var(--c-surface-alt)] px-2.5 py-0.5 text-xs font-medium text-[var(--c-ink-muted)]">
                    {routes.length} alat
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {routes.map((route) => {
                    const badge = getAgentBadge(route.path);
                    return (
                      <button
                        key={route.path}
                        type="button"
                        onClick={() => navigate(route.path)}
                        className="group flex h-full flex-col justify-between rounded-xl border border-[var(--c-border)] bg-[var(--c-surface)] p-4 text-left transition-colors hover:border-[var(--c-accent)] hover:bg-[var(--c-surface-alt)]/45"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-semibold text-[var(--c-ink)] group-hover:text-[var(--c-accent-ink)]">
                              {route.label}
                            </span>
                            <ArrowRight
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--c-ink-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--c-accent-ink)]"
                              aria-hidden="true"
                            />
                          </div>
                          <p className="text-xs leading-relaxed text-[var(--c-ink-soft)]">
                            {route.description}
                          </p>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-1.5 pt-2">
                          <code className="rounded-md bg-[var(--c-surface-alt)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--c-ink-muted)]">
                            {route.path}
                          </code>
                          {badge && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                badge.isBrowserOnly
                                  ? "border border-[var(--c-border)] bg-[var(--c-surface-alt)] text-[var(--c-ink-soft)]"
                                  : "bg-[var(--c-accent-soft)] text-[var(--c-accent-ink)]"
                              }`}
                            >
                              {badge.isBrowserOnly ? (
                                <Globe className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <Terminal
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{badge.label}</span>
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
