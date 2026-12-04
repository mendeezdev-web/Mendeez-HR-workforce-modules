// What kinds of trip the warehouse can log. Plain data, shared by the form and the server action.

export const TRIP_KINDS = [
  { id: "shop", label: "To a shop" },
  { id: "production", label: "To a CMT unit" },
  { id: "manual", label: "Manual trip" },
  { id: "other", label: "Other" },
] as const;
