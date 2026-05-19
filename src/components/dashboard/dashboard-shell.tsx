"use client";

import {
  Activity,
  ArrowDownAZ,
  Download,
  Gauge,
  Loader2,
  MapPinned,
  Moon,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trophy,
} from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import clsx from "clsx";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";

import type { DashboardPayload, DimensionStatus, Municipality } from "@/types/dashboard";

type SortKey = "position" | "name" | "uf" | "score" | "fulfilledCount" | "zeroCount" | "completionRate";
type SortDirection = "asc" | "desc";
type DimensionFilter = "all" | DimensionStatus;
type ThemeMode = "light" | "dark";

const numberFormatter = new Intl.NumberFormat("pt-BR");
const scoreFormatter = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 2,
});

const percentFormatter = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 1,
});

function getStatus(value: number): DimensionStatus {
  if (value >= 1) {
    return "fulfilled";
  }

  if (value <= 0) {
    return "zero";
  }

  return "partial";
}

function statusLabel(status: DimensionStatus): string {
  return {
    fulfilled: "Cumpriu",
    partial: "Parcial",
    zero: "Zerou",
  }[status];
}

function statusClass(status: DimensionStatus): string {
  return {
    fulfilled: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
    partial: "border-amber-400/30 bg-amber-400/10 text-amber-200",
    zero: "border-rose-400/30 bg-rose-400/10 text-rose-200",
  }[status];
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function scoreBand(score: number, maxScore: number): string {
  const percentage = maxScore > 0 ? (score / maxScore) * 100 : 0;

  if (percentage >= 90) {
    return "Excelência";
  }

  if (percentage >= 75) {
    return "Bom desempenho";
  }

  if (percentage >= 55) {
    return "Atenção";
  }

  return "Crítico";
}

function exportCsv(rows: Municipality[]) {
  const headers = ["Posição", "Município", "UF", "Pontuação", "Cumpridas", "Parciais", "Zeradas", "Cumprimento"];
  const body = rows.map((row) => [
    row.position,
    row.name,
    row.uf,
    scoreFormatter.format(row.score),
    row.fulfilledCount,
    row.partialCount,
    row.zeroCount,
    `${percentFormatter.format(row.completionRate)}%`,
  ]);
  const csv = [headers, ...body]
    .map((line) => line.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(";"))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "ranking-municipios.csv";
  link.click();
  URL.revokeObjectURL(url);
}

function exportExcel(rows: Municipality[]) {
  const headers = ["Posição", "Município", "UF", "Pontuação", "Cumpridas", "Parciais", "Zeradas", "Cumprimento (%)"];
  const body = rows
    .map((row) => [
      row.position,
      row.name,
      row.uf,
      row.score,
      row.fulfilledCount,
      row.partialCount,
      row.zeroCount,
      row.completionRate.toFixed(2),
    ])
    .map((cells) => `<tr>${cells.map((cell) => `<td>${escapeHtml(String(cell))}</td>`).join("")}</tr>`)
    .join("");
  const html = `<table><thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>`;
  const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "ranking-municipios.xls";
  link.click();
  URL.revokeObjectURL(url);
}

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
}: {
  label: string;
  value: string;
  detail: string;
  icon: typeof Trophy;
}) {
  return (
    <div className="glass-card rounded-3xl p-5 transition duration-300 hover:-translate-y-1 hover:border-sky-300/30">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-slate-400">{label}</p>
          <strong className="mt-2 block text-3xl font-semibold tracking-tight text-white">{value}</strong>
        </div>
        <div className="rounded-2xl border border-sky-300/20 bg-sky-400/10 p-3 text-sky-200">
          <Icon size={22} />
        </div>
      </div>
      <p className="mt-4 text-sm text-slate-400">{detail}</p>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="glass-card rounded-3xl p-10 text-center">
      <Sparkles className="mx-auto text-slate-400" />
      <h3 className="mt-4 text-xl font-semibold text-white">Nenhum município encontrado</h3>
      <p className="mt-2 text-sm text-slate-400">Ajuste os filtros para ampliar o resultado.</p>
    </div>
  );
}

export function DashboardShell() {
  const [payload, setPayload] = useState<DashboardPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedUf, setSelectedUf] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedBand, setSelectedBand] = useState("all");
  const [selectedDimension, setSelectedDimension] = useState("all");
  const [dimensionFilter, setDimensionFilter] = useState<DimensionFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("position");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [selectedMunicipalityId, setSelectedMunicipalityId] = useState<string | null>(null);
  const [showMunicipalityList, setShowMunicipalityList] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>("light");
  const tableParentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("ranking-siconfi-theme") as ThemeMode | null;

    if (savedTheme === "light" || savedTheme === "dark") {
      setTheme(savedTheme);
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("theme-light", theme === "light");
    document.documentElement.classList.toggle("theme-dark", theme === "dark");
    window.localStorage.setItem("ranking-siconfi-theme", theme);
  }, [theme]);

  useEffect(() => {
    let isMounted = true;

    fetch("/api/dashboard")
      .then((response) => {
        if (!response.ok) {
          throw new Error("Não foi possível carregar os dados.");
        }

        return response.json() as Promise<DashboardPayload>;
      })
      .then((data) => {
        if (isMounted) {
          setPayload(data);
          setSelectedMunicipalityId(data.municipalities[0]?.id ?? null);
        }
      })
      .catch((fetchError: Error) => {
        if (isMounted) {
          setError(fetchError.message);
        }
      })
      .finally(() => {
        if (isMounted) {
          setIsLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const states = useMemo(() => payload?.stateStats.map((state) => state.uf) ?? [], [payload]);

  const filteredMunicipalities = useMemo(() => {
    if (!payload) {
      return [];
    }

    const normalizedSearch = normalizeText(search);
    const rows = payload.municipalities.filter((municipality) => {
      const matchesState = selectedUf === "all" || municipality.uf === selectedUf;
      const matchesSearch =
        normalizedSearch.length === 0 ||
        normalizeText(`${municipality.name} ${municipality.uf}`).includes(normalizedSearch);
      const matchesBand =
        selectedBand === "all" || scoreBand(municipality.score, payload.stats.maxScore) === selectedBand;
      const dimensionValue = selectedDimension === "all" ? null : municipality.dimensions[selectedDimension] ?? 0;
      const matchesDimension =
        selectedDimension === "all" ||
        dimensionFilter === "all" ||
        getStatus(dimensionValue ?? 0) === dimensionFilter;

      return matchesState && matchesSearch && matchesBand && matchesDimension;
    });

    return rows.sort((a, b) => {
      const aValue = a[sortKey];
      const bValue = b[sortKey];
      const direction = sortDirection === "asc" ? 1 : -1;

      if (typeof aValue === "string" && typeof bValue === "string") {
        return aValue.localeCompare(bValue, "pt-BR") * direction;
      }

      return (Number(aValue) - Number(bValue)) * direction;
    });
  }, [dimensionFilter, payload, search, selectedBand, selectedDimension, selectedUf, sortDirection, sortKey]);

  const selectedMunicipality = useMemo(() => {
    if (!payload) {
      return null;
    }

    return (
      payload.municipalities.find((municipality) => municipality.id === selectedMunicipalityId) ??
      filteredMunicipalities[0] ??
      payload.municipalities[0] ??
      null
    );
  }, [filteredMunicipalities, payload, selectedMunicipalityId]);

  const municipalitySuggestions = useMemo(() => {
    if (!payload) {
      return [];
    }

    const normalizedSearch = normalizeText(search);

    return payload.municipalities.filter((municipality) => {
      const matchesState = selectedUf === "all" || municipality.uf === selectedUf;
      const matchesSearch =
        normalizedSearch.length === 0 ||
        normalizeText(`${municipality.name} ${municipality.uf}`).includes(normalizedSearch);

      return matchesState && matchesSearch;
    });
  }, [payload, search, selectedUf]);

  const selectedRadarData = useMemo(() => {
    if (!payload || !selectedMunicipality) {
      return [];
    }

    const groups = Array.from(new Set(payload.dimensions.map((dimension) => dimension.group)));

    return groups.map((group) => {
      const dimensions = payload.dimensions.filter((dimension) => dimension.group === group);
      const average =
        dimensions.reduce((sum, dimension) => sum + (selectedMunicipality.dimensions[dimension.code] ?? 0), 0) /
        Math.max(dimensions.length, 1);

      return {
        group,
        valor: Number((Math.min(average, 1) * 100).toFixed(1)),
      };
    });
  }, [payload, selectedMunicipality]);

  // TanStack Virtual exposes imperative helpers; the hook is safe here because it is used inside this component only.
  // eslint-disable-next-line react-hooks/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: filteredMunicipalities.length,
    getScrollElement: () => tableParentRef.current,
    estimateSize: () => 68,
    overscan: 12,
  });

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }

    setSortKey(key);
    setSortDirection(key === "name" || key === "uf" ? "asc" : "desc");
  }

  function selectMunicipality(municipality: Municipality) {
    setSearch(municipality.name);
    setSelectedUf(municipality.uf);
    setSelectedMunicipalityId(municipality.id);
    setShowMunicipalityList(false);
  }

  if (isLoading) {
    return (
      <main className="soft-grid flex min-h-screen items-center justify-center p-6">
        <div className="glass-card rounded-3xl p-8 text-center">
          <Loader2 className="mx-auto animate-spin text-sky-300" size={34} />
          <h1 className="mt-4 text-2xl font-semibold text-white">Carregando dashboard</h1>
          <p className="mt-2 text-slate-400">Lendo CSVs e pré-processando os indicadores.</p>
        </div>
      </main>
    );
  }

  if (error || !payload) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <div className="glass-card max-w-lg rounded-3xl p-8 text-center">
          <h1 className="text-2xl font-semibold text-white">Falha ao carregar dados</h1>
          <p className="mt-3 text-slate-400">{error ?? "Tente novamente em alguns instantes."}</p>
        </div>
      </main>
    );
  }

  const selectedDimensionMeta = payload.dimensions.find((dimension) => dimension.code === selectedDimension);
  const selectedDimensionRows =
    selectedMunicipality && payload
      ? payload.dimensions
          .map((dimension) => ({
            ...dimension,
            value: selectedMunicipality.dimensions[dimension.code] ?? 0,
            status: getStatus(selectedMunicipality.dimensions[dimension.code] ?? 0),
          }))
          .sort((a, b) => a.value - b.value)
      : [];

  return (
    <main className={clsx("soft-grid min-h-screen", theme === "light" ? "theme-light" : "theme-dark")}>
      <section className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
        <header className="glass-card overflow-hidden rounded-[2rem] p-6 sm:p-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-4xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-sky-300/20 bg-sky-300/10 px-3 py-1 text-sm text-sky-100">
                <Sparkles size={16} />
                Dashboard nacional Siconfi
              </div>
              <h1 className="mt-5 text-4xl font-semibold tracking-tight text-white sm:text-6xl">
                Ranking visual de municípios brasileiros
              </h1>
              <p className="mt-4 max-w-3xl text-base leading-7 text-slate-300">
                Explore pontuação total, cumprimento de dimensões, ranking nacional e distribuição por UF com filtros
                instantâneos e tabela virtualizada.
              </p>
            </div>
            <div className="grid gap-3 text-sm text-slate-300 sm:min-w-[30rem] sm:grid-cols-3">
              <button
                className="rounded-2xl border border-white/10 bg-white/5 p-4 text-left transition hover:bg-white/10"
                onClick={() => setTheme((current) => (current === "light" ? "dark" : "light"))}
                type="button"
              >
                <span className="flex items-center gap-2 text-slate-500">
                  {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
                  Tema
                </span>
                <strong className="mt-1 block text-white">{theme === "light" ? "Claro" : "Escuro"}</strong>
              </button>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <span className="text-slate-500">Atualizado</span>
                <strong className="mt-1 block text-white">{new Date(payload.generatedAt).toLocaleString("pt-BR")}</strong>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <span className="text-slate-500">Dimensões</span>
                <strong className="mt-1 block text-white">{numberFormatter.format(payload.dimensions.length)}</strong>
              </div>
            </div>
          </div>
        </header>

        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            detail="Municípios processados a partir do Documento 2.csv"
            icon={MapPinned}
            label="Total de municípios"
            value={numberFormatter.format(payload.stats.totalMunicipalities)}
          />
          <MetricCard
            detail="Pontuação média nacional"
            icon={Gauge}
            label="Média nacional"
            value={scoreFormatter.format(payload.stats.nationalAverage)}
          />
          <MetricCard
            detail={`Melhor: ${scoreFormatter.format(payload.stats.bestScore)} | Pior: ${scoreFormatter.format(payload.stats.worstScore)}`}
            icon={Trophy}
            label="Amplitude do ranking"
            value={scoreFormatter.format(payload.stats.maxScore)}
          />
          <MetricCard
            detail="Percentual médio de dimensões cumpridas"
            icon={Activity}
            label="Cumprimento médio"
            value={`${percentFormatter.format(payload.stats.averageCompletion)}%`}
          />
        </section>

        <section className="glass-card relative z-50 rounded-[2rem] p-5">
          <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-sky-200">
                <SlidersHorizontal size={16} />
                Filtros avançados
              </div>
              <p className="mt-1 text-sm text-slate-400">Os filtros atualizam ranking e detalhe do município em tempo real.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-200 transition hover:bg-white/10"
                onClick={() => exportCsv(filteredMunicipalities)}
                type="button"
              >
                <Download className="mr-2 inline" size={16} />
                CSV
              </button>
              <button
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-200 transition hover:bg-white/10"
                onClick={() => exportExcel(filteredMunicipalities)}
                type="button"
              >
                <Download className="mr-2 inline" size={16} />
                Excel
              </button>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            <div className="relative xl:col-span-2">
              <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" size={18} />
              <input
                className="w-full rounded-2xl border border-white/10 bg-slate-950/60 py-3 pl-11 pr-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-sky-300/40"
                onBlur={() => window.setTimeout(() => setShowMunicipalityList(false), 140)}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setShowMunicipalityList(true);
                }}
                onFocus={() => setShowMunicipalityList(true)}
                placeholder="Selecionar ou digitar município"
                value={search}
              />
              {showMunicipalityList && (
                <div className="absolute left-0 right-0 top-[calc(100%+0.5rem)] z-[999] max-h-80 overflow-auto rounded-2xl border border-white/10 bg-slate-950/95 p-2 shadow-2xl backdrop-blur">
                  <div className="px-3 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                    Municípios encontrados
                  </div>
                  {municipalitySuggestions.length === 0 ? (
                    <div className="px-3 py-4 text-sm text-slate-400">Nenhum município encontrado.</div>
                  ) : (
                    municipalitySuggestions.map((municipality) => (
                      <button
                        className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition hover:bg-white/10"
                        key={municipality.id}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          selectMunicipality(municipality);
                        }}
                        type="button"
                      >
                        <span>
                          <strong className="block text-white">{municipality.name}</strong>
                          <span className="text-xs text-slate-500">#{municipality.position} no ranking</span>
                        </span>
                        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-1 text-xs text-slate-300">
                          {municipality.uf}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
            <select
              className="rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3 text-sm text-white outline-none focus:border-sky-300/40"
              onChange={(event) => setSelectedUf(event.target.value)}
              value={selectedUf}
            >
              <option value="all">Todos os estados</option>
              {states.map((uf) => (
                <option key={uf} value={uf}>
                  {uf}
                </option>
              ))}
            </select>
            <select
              className="rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3 text-sm text-white outline-none focus:border-sky-300/40"
              onChange={(event) => setSelectedBand(event.target.value)}
              value={selectedBand}
            >
              <option value="all">Todas as faixas</option>
              {payload.stats.scoreBands.map((band) => (
                <option key={band.label} value={band.label}>
                  {band.label}
                </option>
              ))}
            </select>
            <select
              className="rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3 text-sm text-white outline-none focus:border-sky-300/40"
              onChange={(event) => setSelectedDimension(event.target.value)}
              value={selectedDimension}
            >
              <option value="all">Todas as dimensões</option>
              {payload.dimensions.map((dimension) => (
                <option key={dimension.code} value={dimension.code}>
                  {dimension.code}
                </option>
              ))}
            </select>
          </div>

          {selectedDimension !== "all" && (
            <div className="mt-3 grid gap-3 md:grid-cols-[1fr_220px]">
              <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-300">
                <span className="font-medium text-white">{selectedDimensionMeta?.code}</span>{" "}
                {selectedDimensionMeta?.title}
              </div>
              <select
                className="rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3 text-sm text-white outline-none focus:border-sky-300/40"
                onChange={(event) => setDimensionFilter(event.target.value as DimensionFilter)}
                value={dimensionFilter}
              >
                <option value="all">Qualquer status</option>
                <option value="fulfilled">Cumpriu</option>
                <option value="partial">Parcial</option>
                <option value="zero">Zerou</option>
              </select>
            </div>
          )}
        </section>

        <section className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(460px,0.65fr)]">
          <div className="flex min-w-0 flex-col gap-6">
            <section className="glass-card rounded-[2rem] p-5">
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-xl font-semibold text-white">Ranking nacional</h2>
                  <p className="text-sm text-slate-400">
                    Clique em uma linha para atualizar apenas o painel de detalhe à direita.{" "}
                    {numberFormatter.format(filteredMunicipalities.length)} municípios encontrados.
                  </p>
                </div>
                <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-300">
                  <ArrowDownAZ size={16} />
                  Ordenação: {sortKey}
                </div>
              </div>

              {filteredMunicipalities.length === 0 ? (
                <EmptyState />
              ) : (
                <div className="overflow-hidden rounded-3xl border border-white/10 bg-slate-950/45">
                  <div className="grid grid-cols-[84px_minmax(180px,1fr)_80px_120px_120px_110px] gap-3 border-b border-white/10 bg-slate-950/80 px-4 py-3 text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                    <button className="text-left" onClick={() => toggleSort("position")} type="button">
                      Posição
                    </button>
                    <button className="text-left" onClick={() => toggleSort("name")} type="button">
                      Município
                    </button>
                    <button className="text-left" onClick={() => toggleSort("uf")} type="button">
                      UF
                    </button>
                    <button className="text-left" onClick={() => toggleSort("score")} type="button">
                      Pontos
                    </button>
                    <button className="text-left" onClick={() => toggleSort("fulfilledCount")} type="button">
                      Cumpridas
                    </button>
                    <button className="text-left" onClick={() => toggleSort("zeroCount")} type="button">
                      Zeradas
                    </button>
                  </div>
                  <div ref={tableParentRef} className="h-[560px] overflow-auto">
                    <div
                      className="relative w-full"
                      style={{
                        height: `${rowVirtualizer.getTotalSize()}px`,
                      }}
                    >
                      {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                        const municipality = filteredMunicipalities[virtualRow.index];
                        const isSelected = selectedMunicipality?.id === municipality.id;

                        return (
                          <button
                            key={municipality.id}
                            className={clsx(
                              "absolute left-0 grid w-full grid-cols-[84px_minmax(180px,1fr)_80px_120px_120px_110px] items-center gap-3 border-b border-white/5 px-4 py-3 text-left text-sm transition",
                              isSelected ? "bg-sky-400/10" : "hover:bg-white/[0.04]",
                            )}
                            onClick={() => setSelectedMunicipalityId(municipality.id)}
                            style={{
                              height: `${virtualRow.size}px`,
                              transform: `translateY(${virtualRow.start}px)`,
                            }}
                            type="button"
                          >
                            <span className="font-semibold text-slate-300">#{municipality.position}</span>
                            <span>
                              <strong className="block truncate text-white">{municipality.name}</strong>
                              <span className="text-xs text-slate-500">
                                {percentFormatter.format(municipality.completionRate)}% de cumprimento
                              </span>
                            </span>
                            <span className="rounded-full border border-white/10 bg-white/5 px-2 py-1 text-center text-xs text-slate-300">
                              {municipality.uf}
                            </span>
                            <span className="font-semibold text-sky-200">{scoreFormatter.format(municipality.score)}</span>
                            <span className="text-emerald-200">{municipality.fulfilledCount}</span>
                            <span className="text-rose-200">{municipality.zeroCount}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>

          <aside className="flex min-w-0 flex-col gap-6">
            {selectedMunicipality && (
              <section className="glass-card rounded-[2rem] p-5">
                <div className="mb-5 rounded-2xl border border-sky-300/20 bg-sky-300/10 px-4 py-3">
                  <span className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-200">
                    Município selecionado
                  </span>
                  <p className="mt-1 text-sm text-slate-300">
                    Estes cards, o radar e a lista de dimensões mudam quando você clica em uma linha do ranking.
                  </p>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <span className="rounded-full border border-sky-300/20 bg-sky-300/10 px-3 py-1 text-sm text-sky-100">
                      #{selectedMunicipality.position} no Brasil
                    </span>
                    <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white">{selectedMunicipality.name}</h2>
                    <p className="mt-1 text-slate-400">{selectedMunicipality.uf}</p>
                  </div>
                  <div className="rounded-3xl border border-white/10 bg-white/5 px-4 py-3 text-right">
                    <span className="text-xs uppercase tracking-[0.18em] text-slate-500">Pontuação</span>
                    <strong className="block text-2xl text-white">{scoreFormatter.format(selectedMunicipality.score)}</strong>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-3 gap-3">
                  <div className="rounded-2xl border border-emerald-300/20 bg-emerald-300/10 p-3">
                    <span className="text-xs text-emerald-100">Cumpridas</span>
                    <strong className="block text-2xl text-white">{selectedMunicipality.fulfilledCount}</strong>
                  </div>
                  <div className="rounded-2xl border border-amber-300/20 bg-amber-300/10 p-3">
                    <span className="text-xs text-amber-100">Parciais</span>
                    <strong className="block text-2xl text-white">{selectedMunicipality.partialCount}</strong>
                  </div>
                  <div className="rounded-2xl border border-rose-300/20 bg-rose-300/10 p-3">
                    <span className="text-xs text-rose-100">Zeradas</span>
                    <strong className="block text-2xl text-white">{selectedMunicipality.zeroCount}</strong>
                  </div>
                </div>

                <div className="mt-5">
                  <div className="mb-2 flex justify-between text-sm text-slate-400">
                    <span>Percentual de cumprimento</span>
                    <strong className="text-white">{percentFormatter.format(selectedMunicipality.completionRate)}%</strong>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-400 via-violet-400 to-emerald-300"
                      style={{ width: `${Math.min(selectedMunicipality.completionRate, 100)}%` }}
                    />
                  </div>
                </div>

                <div className="mt-6 h-72">
                  <p className="mb-3 text-sm font-medium text-slate-300">Radar por grupos de dimensão</p>
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={selectedRadarData}>
                      <PolarGrid stroke="rgba(148,163,184,0.2)" />
                      <PolarAngleAxis dataKey="group" stroke="#94a3b8" tick={{ fontSize: 11 }} />
                      <Radar dataKey="valor" fill="#38bdf8" fillOpacity={0.35} stroke="#38bdf8" strokeWidth={2} />
                      <Tooltip />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              </section>
            )}

          </aside>
        </section>

        {selectedMunicipality && (
          <section className="glass-card rounded-[2rem] p-5 sm:p-6">
            <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-200">
                  Detalhamento completo
                </span>
                <h2 className="mt-1 text-2xl font-semibold text-white">Dimensões do município</h2>
                <p className="mt-1 text-sm text-slate-400">
                  Todas as {numberFormatter.format(selectedDimensionRows.length)} dimensões de {selectedMunicipality.name},
                  ordenadas pelas que mais exigem atenção.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-300">
                <span className="text-slate-500">Legenda:</span> verde cumpriu, amarelo parcial, vermelho zerou.
              </div>
            </div>
            <div className="max-h-[780px] overflow-auto pr-1">
              <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {selectedDimensionRows.map((dimension) => (
                  <div key={dimension.code} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                          {dimension.code}
                        </span>
                        <h3 className="mt-1 text-sm font-medium leading-5 text-white">{dimension.title}</h3>
                      </div>
                      <span
                        className={clsx(
                          "shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium",
                          statusClass(dimension.status),
                        )}
                      >
                        {statusLabel(dimension.status)}
                      </span>
                    </div>
                    <div className="mt-4 flex items-center justify-between text-xs text-slate-400">
                      <span>Valor da dimensão</span>
                      <strong className="text-white">{scoreFormatter.format(dimension.value)}</strong>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={clsx(
                          "h-full rounded-full",
                          dimension.status === "fulfilled" && "bg-emerald-400",
                          dimension.status === "partial" && "bg-amber-400",
                          dimension.status === "zero" && "bg-rose-400",
                        )}
                        style={{ width: `${Math.min(Math.max(dimension.value, 0), 1) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </section>
    </main>
  );
}
