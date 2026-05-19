import { promises as fs } from "fs";
import path from "path";

import { parseBrazilianNumber, parseSemicolonCsv } from "@/lib/csv";
import type {
  DashboardPayload,
  Dimension,
  DimensionStat,
  DimensionStatus,
  Municipality,
  ScoreBand,
  StateStat,
} from "@/types/dashboard";

const DIMENSION_DICTIONARY_FILE = "Documento 1.csv";
const MUNICIPALITIES_FILE = "Documento 2.csv";
const DIMENSION_DICTIONARY_PATH = path.join(process.cwd(), DIMENSION_DICTIONARY_FILE);
const MUNICIPALITIES_PATH = path.join(process.cwd(), MUNICIPALITIES_FILE);

let cachedPayload: DashboardPayload | null = null;

async function readCsvFile(filePath: string): Promise<string> {
  const buffer = await fs.readFile(filePath);
  const utf8 = buffer.toString("utf8");

  // Os arquivos exportados pelo Siconfi costumam vir em Windows-1252/Latin-1.
  // Se lermos como UTF-8, nomes como "Poção" aparecem como "Po��o".
  if (utf8.includes("\uFFFD")) {
    return buffer.toString("latin1");
  }

  return utf8;
}

function dimensionGroup(code: string): string {
  const match = code.match(/^(NOVA_D\d+|D\d+)/);
  return match?.[1]?.replace("NOVA_", "Nova ") ?? "Outras";
}

function humanizeDimension(code: string): string {
  return code
    .replace(/^NOVA_/, "Nova ")
    .replace(/_/g, " ")
    .replace(/\b([DVI]+)\b/g, (value) => value.toUpperCase());
}

function getDimensionStatus(value: number): DimensionStatus {
  if (value >= 1) {
    return "fulfilled";
  }

  if (value <= 0) {
    return "zero";
  }

  return "partial";
}

function getBand(score: number, maxScore: number): string {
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

function average(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

async function loadDimensionDictionary(): Promise<Map<string, string>> {
  const file = await readCsvFile(DIMENSION_DICTIONARY_PATH);
  const [, ...rows] = parseSemicolonCsv(file);
  const dictionary = new Map<string, string>();

  for (const row of rows) {
    const [code, title] = row;

    if (code && title) {
      dictionary.set(code, title);
    }
  }

  return dictionary;
}

export async function getDashboardData(): Promise<DashboardPayload> {
  if (cachedPayload) {
    return cachedPayload;
  }

  const dictionary = await loadDimensionDictionary();
  const municipalitiesFile = await readCsvFile(MUNICIPALITIES_PATH);
  const [header, ...rows] = parseSemicolonCsv(municipalitiesFile);
  const dimensionCodes = header.slice(4).filter(Boolean);
  const dimensions: Dimension[] = dimensionCodes.map((code) => ({
    code,
    title: dictionary.get(code) ?? humanizeDimension(code),
    group: dimensionGroup(code),
  }));

  const municipalities: Municipality[] = rows
    .filter((row) => row.length >= 4 && row[1] && row[2])
    .map((row) => {
      const position = Number.parseInt(row[0], 10);
      const name = row[1];
      const uf = row[2].toUpperCase();
      const score = parseBrazilianNumber(row[3]);
      const dimensionEntries = dimensions.map((dimension, index) => {
        const value = parseBrazilianNumber(row[index + 4]);
        return [dimension.code, value] as const;
      });
      const dimensionsRecord = Object.fromEntries(dimensionEntries);
      const dimensionValues = dimensionEntries.map(([, value]) => value);
      const fulfilledCount = dimensionValues.filter((value) => getDimensionStatus(value) === "fulfilled").length;
      const partialCount = dimensionValues.filter((value) => getDimensionStatus(value) === "partial").length;
      const zeroCount = dimensionValues.filter((value) => getDimensionStatus(value) === "zero").length;
      const completionRate =
        dimensionValues.length > 0
          ? (dimensionValues.reduce((sum, value) => sum + Math.min(Math.max(value, 0), 1), 0) /
              dimensionValues.length) *
            100
          : 0;

      return {
        id: `${uf}-${position}-${name}`,
        position: Number.isFinite(position) ? position : 0,
        name,
        uf,
        score,
        fulfilledCount,
        partialCount,
        zeroCount,
        completionRate,
        dimensions: dimensionsRecord,
      };
    });

  const scores = municipalities.map((municipality) => municipality.score);
  const maxScore = Math.max(...scores, 0);
  const bandLabels = ["Excelência", "Bom desempenho", "Atenção", "Crítico"];
  const bandColors: Record<string, string> = {
    Excelência: "#22c55e",
    "Bom desempenho": "#38bdf8",
    Atenção: "#f59e0b",
    Crítico: "#ef4444",
  };
  const scoreBands: ScoreBand[] = bandLabels.map((label) => ({
    label,
    color: bandColors[label],
    count: municipalities.filter((municipality) => getBand(municipality.score, maxScore) === label).length,
  }));

  const states = Array.from(new Set(municipalities.map((municipality) => municipality.uf))).sort();
  const stateStats: StateStat[] = states
    .map((uf) => {
      const byState = municipalities.filter((municipality) => municipality.uf === uf);

      return {
        uf,
        count: byState.length,
        averageScore: average(byState.map((municipality) => municipality.score)),
        averageCompletion: average(byState.map((municipality) => municipality.completionRate)),
        bestScore: Math.max(...byState.map((municipality) => municipality.score), 0),
      };
    })
    .sort((a, b) => b.averageScore - a.averageScore);

  const dimensionStats: DimensionStat[] = dimensions.map((dimension) => {
    const values = municipalities.map((municipality) => municipality.dimensions[dimension.code] ?? 0);

    return {
      ...dimension,
      averageValue: average(values),
      fulfilledCount: values.filter((value) => getDimensionStatus(value) === "fulfilled").length,
      partialCount: values.filter((value) => getDimensionStatus(value) === "partial").length,
      zeroCount: values.filter((value) => getDimensionStatus(value) === "zero").length,
    };
  });

  cachedPayload = {
    generatedAt: new Date().toISOString(),
    dimensions,
    municipalities,
    stats: {
      totalMunicipalities: municipalities.length,
      nationalAverage: average(scores),
      bestScore: Math.max(...scores, 0),
      worstScore: Math.min(...scores),
      maxScore,
      averageCompletion: average(municipalities.map((municipality) => municipality.completionRate)),
      scoreBands,
    },
    stateStats,
    dimensionStats,
  };

  return cachedPayload;
}
