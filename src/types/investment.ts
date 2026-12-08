export type InvestmentCategory =
  | "FD"
  | "Sweep FD"
  | "RD"
  | "Arbitrage Fund"
  | "Mutual Fund"
  | "PPF"
  | "Other";

export type InvestmentHolder = "JHANSI" | "VIGNAY" | "PRAGNAY" | "RAJENDER";

export interface InvestmentItem {
  id: string;
  category: InvestmentCategory;
  holder: InvestmentHolder;
  institution: string;
  amount: number;
  interest_rate: number;
  start_date: string; // YYYY-MM-DD
  maturity_date: string; // YYYY-MM-DD or ""
  notes: string;
  updated_at?: string;
}
