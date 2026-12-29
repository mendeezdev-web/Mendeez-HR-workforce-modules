import { Suspense } from "react";
import { BlockLoading } from "@/components/block-loading";
import { Shell } from "@/components/shell";
import { OfficeToday, WaitingList } from "@/components/today";
import { Card, CardContent } from "@/components/ui/card";
import { requireModule } from "@/lib/access";
import { dbConfigured } from "@/lib/api/gtech";
import { getTodayBoard } from "@/lib/live/today";
import { getWaiting } from "@/lib/live/waiting";
import type { TodayBoard } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function Home() {
  const email = await requireModule("today");
  if (!dbConfigured()) {
    return (
      <Shell title="Today" email={email}>
        <Card>
          <CardContent>The database login is not set, so there are no sales to show.</CardContent>
        </Card>
      </Shell>
    );
  }
  // started before the header is drawn, so its refresh button knows the feeds
  const board = getTodayBoard();
  return (
    <Shell title="Today" email={email}>
      <Suspense fallback={<BlockLoading label="Today's sales" kind="dashboard" />}>
        <Board board={board} email={email} />
      </Suspense>
    </Shell>
  );
}

async function Board({ board, email }: { board: Promise<TodayBoard>; email: string }) {
  return (
    <OfficeToday
      board={await board}
      waiting={
        <Suspense fallback={null}>
          <WaitingBlock email={email} />
        </Suspense>
      }
    />
  );
}

async function WaitingBlock({ email }: { email: string }) {
  const waiting = await getWaiting(email);
  return waiting ? <WaitingList waiting={waiting} /> : null;
}
