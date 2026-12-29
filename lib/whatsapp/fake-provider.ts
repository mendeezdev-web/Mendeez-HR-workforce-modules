// A provider for the tests: keeps what it was asked to send and calls nobody.
import type { WaOutgoing, WaProvider } from "@/lib/types";

export function fakeProvider(answer?: (message: WaOutgoing, n: number) => void | Promise<void>): WaProvider & { sent: WaOutgoing[]; asked: WaOutgoing[] } {
  const asked: WaOutgoing[] = [];
  const sent: WaOutgoing[] = [];
  return {
    name: "fake",
    asked,
    sent,
    async send(message) {
      asked.push(message);
      await answer?.(message, asked.length);
      sent.push(message);
      return { id: `fake-${asked.length}` };
    },
  };
}
