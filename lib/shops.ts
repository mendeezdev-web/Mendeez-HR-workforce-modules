export const SHOPS = [
  { code: "00100010001", name: "DHA Cricket Stadium" },
  { code: "00100010002", name: "The Warehouse (Badar)" },
  { code: "00100010003", name: "Ocean Mall" },
  { code: "00100010004", name: "Atrium Mall" },
  { code: "00100010008", name: "Tariq Road" },
  { code: "00100010009", name: "Lucky One Mall" },
  { code: "00100010017", name: "Square One Mall" },
  { code: "00100010018", name: "Malir Cantt" },
  { code: "00100010023", name: "Dolmen Mall Tariq Road" },
] as const;

export function shopByCode(code: string) {
  return SHOPS.find((s) => s.code === code) || null;
}
