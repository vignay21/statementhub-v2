import { InvestmentHolder } from "./investment";

export type LoanCategory =
  | "Home Loan"
  | "Business OD"
  | "Mahila Mandal / SHG"
  | "Vehicle Loan"
  | "Personal Loan"
  | "Other";

export interface LoanItem {
  id: string;
  category: LoanCategory;
  borrower: InvestmentHolder;
  lender: string;
  principal_outstanding: number;
  interest_rate: number;
  monthly_emi: number;
  debit_account: string;
  notes: string;
  updated_at?: string;
}
