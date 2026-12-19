import entries from "../data/hostedPyq.json";

export interface HostedBankEntry {
  paperId: string;
  title: string;
  year: number;
  questionPath: string;
  solutionPath?: string;
  diagramBasePath?: string;
  questionCount: number;
  durationMinutes: number;
  maxMarks: number;
  sourceUrl?: string;
  sourceAttribution?: string;
}

/** Register licensed static assets in src/data/hostedPyq.json. */
export const HOSTED_BANK: HostedBankEntry[] = entries;

export function hostedBankEntry(id: string | undefined): HostedBankEntry | undefined {
  return HOSTED_BANK.find((entry) => entry.paperId === id);
}
