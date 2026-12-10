import { Suspense } from "react";
import { notFound } from "next/navigation";
import OfficerTicketsWorkspace from "@/components/officer/OfficerTicketsWorkspace";

async function OfficerTicketContent({
  params,
}: {
  params: Promise<{ ticketId: string }>;
}) {
  const { ticketId } = await params;
  if (!/^\d+$/.test(ticketId)) notFound();

  const parsedTicketId = Number(ticketId);
  if (!Number.isSafeInteger(parsedTicketId) || parsedTicketId < 1) notFound();

  return <OfficerTicketsWorkspace initialTicketId={parsedTicketId} />;
}

export default function OfficerTicketPage({
  params,
}: {
  params: Promise<{ ticketId: string }>;
}) {
  return (
    <Suspense fallback={<main className="p-8 text-sm text-slate-600">Loading ticket...</main>}>
      <OfficerTicketContent params={params} />
    </Suspense>
  );
}
