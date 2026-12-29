// The one door to WhatsApp. No provider is chosen yet, so whatsappProvider() is null and the outbox can only preview.
// When one is chosen: write its send() in a file of its own, return it here, and keep its key in the app's secrets.
import type { WaProvider } from "@/lib/types";

/**
 * What a provider throws when it knows the message did NOT go out. `again` says whether another try can help (it was
 * busy) or not (it refused the number). Any other error means "it may have gone out", and such a message is not retried.
 */
export class WaNotSent extends Error {
  constructor(message: string, readonly again: boolean) {
    super(message);
  }
}

export function whatsappProvider(): WaProvider | null {
  return null;
}
