// The shape of the 'projection' document as the nightly run stores it (app_config). Only the parts the approval uses.
export type TierNumbers = { network: number; stores: Record<string, number>; ecom?: number | null };

export type StoredProjection = {
  generated: string;
  as_of: string;
  proposal: {
    month: string;
    label: string;
    frozen: boolean;
    taken_on: string;
    tiers: { low: TierNumbers; rec: TierNumbers; high: TierNumbers };
    already_approved: { retail_total?: number; ecom?: number; by?: string } | null;
  } | null;
  stores: { code: string; name: string }[];
};
