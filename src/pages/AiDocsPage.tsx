import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Globe,
  ListTree,
  Search,
  Server,
  Terminal,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AGENT_COMMAND_CATALOG,
  type AgentCommandMeta,
  type AgentRuntimeMode,
} from "../agent/catalog";
import { useActiveDocument } from "../context/ActiveDocumentContext";

type ModeFilter = "all" | AgentRuntimeMode;

const MCP_CONFIG_JSON = JSON.stringify(
  {
    mcpServers: {
      "pdf-studio": {
        command: "bun",
        args: ["run", "mcp"],
        cwd: "<PATH_ABSOLUT_REPO_PDF_EDITOR>",
      },
    },
  },
  null,
  2,
);

const QUICK_CLI_COMMANDS = [
  "bun run cli --list",
  'bun run cli sample_pdf --params \'{"output":"contoh.pdf"}\'',
  'bun run cli merge --params \'{"inputs":["a.pdf","b.pdf"],"output":"gabung.pdf"}\'',
  'bun run cli compress_target --params \'{"input":"besar.pdf","output":"kecil.pdf","targetMb":2}\'',
].join("\n");

const MODE_CARDS: ReadonlyArray<{
  title: string;
  badge: string;
  command: string;
  description: string;
  icon: typeof Terminal;
}> = [
  {
    title: "CLI Lokal JSON",
    badge: "Mode Langsung",
    command: "bun run cli <perintah> --params '{...}'",
    description:
      "Eksekusi langsung dari terminal untuk skrip, otomatisasi CI, atau AI Agent shell. Seluruh hasil dikembalikan dalam JSON terstruktur dengan exit code jelas.",
    icon: Terminal,
  },
  {
    title: "MCP Server Stdio",
    badge: "Zero-Dependency",
    command: "bun run mcp",
    description:
      "Server Model Context Protocol berbasis JSON-RPC 2.0 lewat stdio tanpa dependensi tambahan, dengan skema input otomatis dari Zod v4 toJSONSchema.",
    icon: Server,
  },
  {
    title: "Browser Bridge",
    badge: "Playwright Chrome",
    command: "compress_target · color_mode · pdf_to_images",
    description:
      "Perintah yang membutuhkan canvas rendering browser dijalankan otomatis lewat Playwright Chromium headless dengan pipeline identik seperti antarmuka web.",
    icon: Globe,
  },
];

function CopyButton({
  text,
  label = "Salin",
  toastMessage = "Berhasil disalin ke clipboard.",
  className = "",
}: {
  text: string;
  label?: string;
  toastMessage?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success(toastMessage);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Gagal menyalin teks ke clipboard.");
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className={`inline-flex items-center gap-1.5 rounded-lg border border-[var(--c-border)] bg-[var(--c-surface)] px-2.5 py-1 text-xs font-medium text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)] hover:bg-[var(--c-accent-soft)] hover:text-[var(--c-accent-ink)] ${className}`}
    >
      {copied ? (
        <>
          <Check
            className="h-3.5 w-3.5 text-[var(--c-accent-ink)]"
            aria-hidden="true"
          />
          <span>Tersalin</span>
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}

function matchesCommand(
  cmd: AgentCommandMeta,
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) {
    return true;
  }
  return (
    cmd.name.toLowerCase().includes(normalizedQuery) ||
    cmd.label.toLowerCase().includes(normalizedQuery) ||
    cmd.group.toLowerCase().includes(normalizedQuery) ||
    cmd.description.toLowerCase().includes(normalizedQuery) ||
    cmd.routePath.toLowerCase().includes(normalizedQuery) ||
    cmd.exampleCli.toLowerCase().includes(normalizedQuery)
  );
}

export function AiDocsPage() {
  const { navigate } = useActiveDocument();
  const [query, setQuery] = useState("");
  const [modeFilter, setModeFilter] = useState<ModeFilter>("all");

  const counts = useMemo(() => {
    let bun = 0;
    let browser = 0;
    for (const cmd of AGENT_COMMAND_CATALOG) {
      if (cmd.mode === "bun") {
        bun += 1;
      } else {
        browser += 1;
      }
    }
    return { all: AGENT_COMMAND_CATALOG.length, bun, browser };
  }, []);

  const filteredCommands = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return AGENT_COMMAND_CATALOG.filter((cmd) => {
      if (modeFilter !== "all" && cmd.mode !== modeFilter) {
        return false;
      }
      return matchesCommand(cmd, normalized);
    });
  }, [query, modeFilter]);

  const filterPills: ReadonlyArray<{
    id: ModeFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: "Semua", count: counts.all },
    { id: "bun", label: "Bun Langsung", count: counts.bun },
    { id: "browser", label: "Browser Bridge", count: counts.browser },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <header className="flex flex-col gap-4 border-b border-[var(--c-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--c-ink)] sm:text-3xl">
            Panduan &amp; Dokumentasi AI Agent
          </h1>
          <p className="text-sm text-[var(--c-ink-muted)]">
            Integrasikan {AGENT_COMMAND_CATALOG.length} perintah PDF Studio ke
            Antigravity, Claude Code, Cursor, dan Codex secara lokal tanpa
            server eksternal.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate("/fitur")}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-[var(--c-border)] bg-[var(--c-surface)] px-4 py-2 text-sm font-medium text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)] hover:bg-[var(--c-surface-alt)]"
        >
          <ListTree className="h-4 w-4" aria-hidden="true" />
          <span>Lihat Daftar Fitur</span>
        </button>
      </header>

      <section
        aria-label="Mode interaksi AI Agent"
        className="grid grid-cols-1 gap-4 md:grid-cols-3"
      >
        {MODE_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <article
              key={card.title}
              className="flex flex-col justify-between rounded-xl border border-[var(--c-border)] bg-[var(--c-surface)] p-5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--c-accent-soft)] text-[var(--c-accent-ink)]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="rounded-full bg-[var(--c-surface-alt)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--c-ink-soft)]">
                    {card.badge}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-base font-semibold text-[var(--c-ink)]">
                    {card.title}
                  </h2>
                  <p className="text-xs leading-relaxed text-[var(--c-ink-soft)]">
                    {card.description}
                  </p>
                </div>
              </div>
              <code className="mt-4 block truncate rounded-lg border border-[var(--c-border)] bg-[var(--c-surface-alt)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--c-ink)]">
                {card.command}
              </code>
            </article>
          );
        })}
      </section>

      <section
        aria-label="Konfigurasi MCP dan contoh cepat CLI"
        className="grid grid-cols-1 gap-4 lg:grid-cols-2"
      >
        <div className="flex flex-col rounded-xl border border-[var(--c-border)] bg-[var(--c-surface)] p-5">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--c-ink)]">
                Konfigurasi MCP Server (JSON)
              </h2>
              <p className="mt-0.5 text-xs text-[var(--c-ink-muted)]">
                Untuk Antigravity, Cursor, Claude Desktop, dan klien MCP stdio.
                Ganti <code>cwd</code> dengan path absolut folder repositori.
              </p>
            </div>
            <CopyButton
              text={MCP_CONFIG_JSON}
              label="Salin JSON"
              toastMessage="Konfigurasi MCP JSON disalin."
            />
          </div>
          <pre className="flex-1 overflow-x-auto rounded-lg border border-[var(--c-border)] bg-[var(--c-surface-alt)] p-3.5 font-mono text-xs leading-relaxed text-[var(--c-ink)]">
            <code>{MCP_CONFIG_JSON}</code>
          </pre>
        </div>

        <div className="flex flex-col rounded-xl border border-[var(--c-border)] bg-[var(--c-surface)] p-5">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--c-ink)]">
                Contoh Cepat CLI
              </h2>
              <p className="mt-0.5 text-xs text-[var(--c-ink-muted)]">
                Jalankan langsung di dalam repositori untuk melihat daftar
                perintah, membuat PDF contoh, menggabung, dan mengompres.
              </p>
            </div>
            <CopyButton
              text={QUICK_CLI_COMMANDS}
              label="Salin CLI"
              toastMessage="Contoh perintah CLI disalin."
            />
          </div>
          <pre className="flex-1 overflow-x-auto rounded-lg border border-[var(--c-border)] bg-[var(--c-surface-alt)] p-3.5 font-mono text-xs leading-relaxed text-[var(--c-ink)]">
            <code>{QUICK_CLI_COMMANDS}</code>
          </pre>
        </div>
      </section>

      <section aria-label="Daftar perintah AI Agent" className="space-y-4">
        <div className="flex flex-col gap-3 border-b border-[var(--c-border)] pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-[var(--c-ink)]">
              Katalog Perintah ({filteredCommands.length})
            </h2>
            <p className="text-xs text-[var(--c-ink-muted)]">
              Filter berdasarkan mode runtime atau cari nama perintah dan rute
              antarmuka web terkait.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {filterPills.map((pill) => {
              const active = modeFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setModeFilter(pill.id)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "border-[var(--c-accent)] bg-[var(--c-accent)] text-white"
                      : "border-[var(--c-border)] bg-[var(--c-surface)] text-[var(--c-ink)] hover:border-[var(--c-accent)] hover:bg-[var(--c-accent-soft)] hover:text-[var(--c-accent-ink)]"
                  }`}
                >
                  <span>{pill.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-[var(--c-surface-alt)] text-[var(--c-ink-muted)]"
                    }`}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--c-ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Cari perintah (mis. merge, compress_target, skripsi, /audit)..."
            aria-label="Cari perintah AI Agent"
            className="w-full rounded-xl border border-[var(--c-border)] bg-[var(--c-surface)] py-2.5 pl-9 pr-9 text-sm text-[var(--c-ink)] placeholder:text-[var(--c-ink-muted)] focus:border-[var(--c-accent)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Hapus pencarian perintah"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[var(--c-ink-muted)] hover:bg-[var(--c-surface-alt)] hover:text-[var(--c-ink)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {filteredCommands.length === 0 ? (
          <div className="rounded-xl border border-[var(--c-border)] bg-[var(--c-surface)] px-6 py-10 text-center">
            <p className="text-sm font-medium text-[var(--c-ink)]">
              Tidak ada perintah yang cocok dengan filter saat ini.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setModeFilter("all");
              }}
              className="mt-3 rounded-lg border border-[var(--c-border)] bg-[var(--c-surface-alt)] px-3.5 py-1.5 text-xs font-medium text-[var(--c-ink)] hover:opacity-90"
            >
              Tampilkan Semua Perintah
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredCommands.map((cmd) => {
              const isBrowser = cmd.mode === "browser";
              return (
                <article
                  key={cmd.name}
                  className="rounded-xl border border-[var(--c-border)] bg-[var(--c-surface)] p-4 sm:p-5"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="rounded-md bg-[var(--c-surface-alt)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--c-ink)]">
                          {cmd.name}
                        </code>
                        <span className="text-sm font-semibold text-[var(--c-ink)]">
                          {cmd.label}
                        </span>
                        <span className="rounded-full border border-[var(--c-border)] bg-[var(--c-surface-alt)] px-2 py-0.5 text-[11px] font-medium text-[var(--c-ink-muted)]">
                          {cmd.group}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            isBrowser
                              ? "border border-[var(--c-border)] bg-[var(--c-surface-alt)] text-[var(--c-ink-soft)]"
                              : "bg-[var(--c-accent-soft)] text-[var(--c-accent-ink)]"
                          }`}
                        >
                          {isBrowser ? (
                            <Globe className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <Terminal className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>
                            {isBrowser ? "Browser Bridge" : "Bun Langsung"}
                          </span>
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-[var(--c-ink-soft)]">
                        {cmd.description}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => navigate(cmd.routePath)}
                      className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-[var(--c-border)] bg-[var(--c-surface-alt)] px-2.5 py-1.5 text-xs font-medium text-[var(--c-ink)] transition-colors hover:border-[var(--c-accent)] hover:text-[var(--c-accent-ink)]"
                    >
                      <span>Buka {cmd.routePath}</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="mt-3 space-y-2.5">
                    <div className="flex flex-col gap-2 rounded-lg border border-[var(--c-border)] bg-[var(--c-surface-alt)] p-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <code className="overflow-x-auto whitespace-nowrap font-mono text-xs text-[var(--c-ink)]">
                        {cmd.exampleCli}
                      </code>
                      <CopyButton
                        text={cmd.exampleCli}
                        label="Salin CLI"
                        toastMessage={`Perintah "${cmd.name}" disalin.`}
                        className="shrink-0 self-end sm:self-auto"
                      />
                    </div>

                    <details className="group rounded-lg border border-[var(--c-border)] bg-[var(--c-surface)]">
                      <summary className="flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[var(--c-ink-soft)] select-none hover:text-[var(--c-ink)]">
                        <span>Lihat contoh JSON parameter</span>
                        <ChevronDown
                          className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
                          aria-hidden="true"
                        />
                      </summary>
                      <div className="border-t border-[var(--c-border)] p-3">
                        <div className="mb-2 flex justify-end">
                          <CopyButton
                            text={cmd.exampleJson}
                            label="Salin JSON"
                            toastMessage={`JSON parameter "${cmd.name}" disalin.`}
                          />
                        </div>
                        <pre className="overflow-x-auto rounded-lg bg-[var(--c-surface-alt)] p-3 font-mono text-xs leading-relaxed text-[var(--c-ink)]">
                          <code>{cmd.exampleJson}</code>
                        </pre>
                      </div>
                    </details>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
