// mssql 11 ships without type declarations, and the repo's queries rely on loose typing.
// This shim keeps the existing code compiling without changing its behaviour.
declare module "mssql" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type ConnectionPool = any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sql: any;
  export default sql;
}
