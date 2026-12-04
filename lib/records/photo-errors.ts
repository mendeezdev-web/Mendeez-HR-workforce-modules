// A refusal with the HTTP status to send back. Kept apart so the walk and defect modules do not import each other.
export class PhotoWalkError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}
