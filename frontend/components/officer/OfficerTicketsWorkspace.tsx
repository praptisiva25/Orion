
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import OfficerShell from "@/components/officer/OfficerShell";
import NextBestActionPanel from "@/components/officer/NextBestActionPanel";
import { ApiError, bankingApi } from "@/lib/api";
import { loadNbaSourceContext, saveNbaSourceContext } from "@/lib/nbaSourceContext";
import { mapPersistedAiResults } from "@/lib/officerTicketAiResults.mjs";
import type { NextBestActionResponse, SupportTicket, TicketMessage } from "@/types/banking";

function isAbortError(error: unknown) {
  return error instanceof Error && error.name === "AbortError";
}

export default function OfficerTicketsWorkspace({ initialTicketId }: { initialTicketId?: number }) {
  const isDetailPage = initialTicketId !== undefined;
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selected, setSelected] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [reassignmentOptions, setReassignmentOptions] = useState<Array<{ id: number; fullName: string; email: string; department: string }>>([]);
  const [targetOfficerId, setTargetOfficerId] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [newStatus, setNewStatus] = useState("InProgress");
  const [draft, setDraft] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(true);
  const [conversationLoading, setConversationLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"active" | "history">("active");
  const [priority, setPriority] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [aiSummary, setAiSummary] = useState("");
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const [suggestionError, setSuggestionError] = useState("");
  const [hasSuggestedResponse, setHasSuggestedResponse] = useState(false);
  const [nextBestAction, setNextBestAction] = useState<NextBestActionResponse | null>(null);
  const [nextBestActionLoading, setNextBestActionLoading] = useState(false);
  const [nextBestActionError, setNextBestActionError] = useState("");
  const [manualGenerationBusy, setManualGenerationBusy] = useState(false);
  const [focusedNbaRecommendationIndex, setFocusedNbaRecommendationIndex] = useState<number | null>(null);
  const selectedTicketIdRef = useRef<number | null>(null);
  const latestDraftRef = useRef("");
  const manualGenerationControllersRef = useRef(new Map<string, AbortController>());
  const ticketDetailsAbortControllerRef = useRef<AbortController | null>(null);

  function beginManualGeneration(kind: string): AbortController | null {
    if (manualGenerationControllersRef.current.size > 0) return null;
    const controller = new AbortController();
    manualGenerationControllersRef.current.set(kind, controller);
    setManualGenerationBusy(true);
    return controller;
  }

  function finishManualGeneration(kind: string, controller: AbortController) {
    if (manualGenerationControllersRef.current.get(kind) !== controller) return;
    manualGenerationControllersRef.current.delete(kind);
    if (manualGenerationControllersRef.current.size === 0) setManualGenerationBusy(false);
  }

  const abortManualGenerations = useCallback((resetLoading: boolean) => {
    for (const controller of manualGenerationControllersRef.current.values()) controller.abort();
    manualGenerationControllersRef.current.clear();
    if (resetLoading) {
      setManualGenerationBusy(false);
      setSummaryLoading(false);
      setSuggestionLoading(false);
      setNextBestActionLoading(false);
    }
  }, []);

  const loadPersistedAiResults = useCallback(async (ticketId: number, signal: AbortSignal) => {
    try {
      const result = await bankingApi.getOfficerTicketAiResults(ticketId, signal);
      if (signal.aborted || selectedTicketIdRef.current !== ticketId) return;
      const persisted = mapPersistedAiResults(result);
      setAiSummary(persisted.summary);
      setHasSuggestedResponse(Boolean(persisted.suggestedResponse));
      if (persisted.suggestedResponse && !latestDraftRef.current.trim()) {
        setDraft(persisted.suggestedResponse);
        latestDraftRef.current = persisted.suggestedResponse;
      }
      if (persisted.nextBestAction) {
        setNextBestActionError("");
        setNextBestAction(persisted.nextBestAction);
        saveNbaSourceContext(ticketId, persisted.nextBestAction);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return;
      if (!signal.aborted && !isAbortError(err) && selectedTicketIdRef.current === ticketId) {
        setError(err instanceof Error ? err.message : "Unable to load saved AI results.");
      }
    }
  }, []);

  useEffect(() => {
    const handlePageHide = () => {
      abortManualGenerations(true);
      ticketDetailsAbortControllerRef.current?.abort();
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      abortManualGenerations(false);
      ticketDetailsAbortControllerRef.current?.abort();
    };
  }, [abortManualGenerations]);

  async function loadTickets() {
    const data = view === "active" ? await bankingApi.getOfficerTickets() : await bankingApi.getOfficerTicketHistory({ status: filter, priority, fromDate, toDate });
    setTickets(data);
  }

  useEffect(() => {
    let active = true;
    if (isDetailPage) {
      return () => { active = false; };
    }
    async function load() {
      try {
        const data = view === "active" ? await bankingApi.getOfficerTickets() : await bankingApi.getOfficerTicketHistory({ status: filter, priority, fromDate, toDate });
        if (active) setTickets(data);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Unable to load tickets.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [isDetailPage, view, filter, priority, fromDate, toDate]);

  useEffect(() => {
    if (!isDetailPage || initialTicketId === undefined) return;
    const params = new URLSearchParams(window.location.search);
    const recommendationValue = params.get("recommendationIndex");
    const recommendationIndex = recommendationValue === null ? null : Number(recommendationValue);
    if (recommendationIndex !== null && (!Number.isSafeInteger(recommendationIndex) || recommendationIndex < 0)) return;

    const ticketId = initialTicketId;
    selectedTicketIdRef.current = ticketId;
    const detailsController = new AbortController();
    ticketDetailsAbortControllerRef.current = detailsController;

    void (async () => {
      try {
        setConversationLoading(true);
        const ticket = await bankingApi.getOfficerTicket(ticketId, detailsController.signal);
        if (detailsController.signal.aborted || selectedTicketIdRef.current !== ticketId) return;

        setSelectedFiles([]);
        setSelected(ticket);
        setNewStatus(ticket.status);
        if (recommendationIndex !== null) {
          setFocusedNbaRecommendationIndex(recommendationIndex);
          const cachedResponse = loadNbaSourceContext(ticketId);
          if (cachedResponse?.recommendations[recommendationIndex]) {
            setNextBestAction(cachedResponse);
          } else {
            setNextBestActionError("This recommendation context has expired. Generate recommendations again to review its sources.");
          }
        }

        const [ticketMessages, options] = await Promise.all([
          bankingApi.getOfficerTicketMessages(ticketId, detailsController.signal),
          bankingApi.getOfficerTicketReassignmentOptions(ticketId),
          loadPersistedAiResults(ticketId, detailsController.signal),
        ]);
        if (!detailsController.signal.aborted && selectedTicketIdRef.current === ticketId) {
          setMessages(ticketMessages);
          setReassignmentOptions(options);
          setTargetOfficerId(options[0]?.id.toString() ?? "");
        }
      } catch {
        if (!detailsController.signal.aborted && selectedTicketIdRef.current === ticketId) {
          setError("Unable to reopen this assigned ticket. Refresh the ticket list and try again.");
        }
      } finally {
        if (selectedTicketIdRef.current === ticketId) setConversationLoading(false);
      }
    })();
  }, [initialTicketId, isDetailPage, loadPersistedAiResults]);

  useEffect(() => {
    if (!selected || focusedNbaRecommendationIndex === null) return;
    document.getElementById(`nba-recommendation-${focusedNbaRecommendationIndex}`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [selected, nextBestAction, focusedNbaRecommendationIndex]);

  async function loadConversation(ticketId: number, signal?: AbortSignal) {
    setConversationLoading(true);
    try {
      const data = await bankingApi.getOfficerTicketMessages(ticketId, signal);
      if (!signal?.aborted && selectedTicketIdRef.current === ticketId) setMessages(data);
    } catch (err) {
      if (!signal?.aborted && !isAbortError(err) && selectedTicketIdRef.current === ticketId) {
        setError(err instanceof Error ? err.message : "Unable to load messages.");
      }
    } finally {
      if (selectedTicketIdRef.current === ticketId) setConversationLoading(false);
    }
  }

  async function generateAiSummary() {
    if (!selected || manualGenerationControllersRef.current.size > 0) return;
    const ticketId = selected.id;
    const controller = beginManualGeneration("Summary");
    if (!controller) return;
    setSummaryError("");
    setSummaryLoading(true);
    try {
      const response = await bankingApi.generateOfficerTicketSummary(ticketId, controller.signal);
      if (selectedTicketIdRef.current === ticketId && !controller.signal.aborted) setAiSummary(response.result);
    } catch (err) {
      if (!controller.signal.aborted && !isAbortError(err) && selectedTicketIdRef.current === ticketId) {
        setSummaryError(err instanceof Error ? err.message : "Unable to generate the AI summary.");
      }
    } finally {
      finishManualGeneration("Summary", controller);
      if (selectedTicketIdRef.current === ticketId) setSummaryLoading(false);
    }
  }

  async function generateNextBestAction() {
    if (!selected || manualGenerationControllersRef.current.size > 0) return;
    const ticketId = selected.id;
    const controller = beginManualGeneration("Nba");
    if (!controller) return;
    setNextBestActionError("");
    setNextBestActionLoading(true);
    try {
      const response = await bankingApi.generateOfficerTicketNextBestAction(ticketId, controller.signal);
      if (selectedTicketIdRef.current === ticketId && !controller.signal.aborted) {
        setNextBestAction(response);
        saveNbaSourceContext(ticketId, response);
        setFocusedNbaRecommendationIndex(null);
      }
    } catch (err) {
      if (!controller.signal.aborted && !isAbortError(err) && selectedTicketIdRef.current === ticketId) {
        setNextBestActionError(err instanceof Error ? err.message : "Unable to generate Next Best Action recommendations.");
      }
    } finally {
      finishManualGeneration("Nba", controller);
      if (selectedTicketIdRef.current === ticketId) setNextBestActionLoading(false);
    }
  }

  async function suggestResponse() {
    if (!selected || selected.status.toLowerCase() === "closed" || manualGenerationControllersRef.current.size > 0) return;
    const ticketId = selected.id;
    const controller = beginManualGeneration("SuggestedResponse");
    if (!controller) return;
    const draftAtRequest = latestDraftRef.current;
    setSuggestionError("");
    setSuggestionLoading(true);
    try {
      const response = await bankingApi.generateOfficerSuggestedResponse(ticketId, controller.signal);
      if (selectedTicketIdRef.current === ticketId && !controller.signal.aborted) {
        setHasSuggestedResponse(true);
        if (latestDraftRef.current === draftAtRequest) {
          setDraft(response.result);
          latestDraftRef.current = response.result;
        } else {
          setSuggestionError("Your draft changed while the suggestion was generating. Click Suggest Response again if you want to replace it.");
        }
      }
    } catch (err) {
      if (!controller.signal.aborted && !isAbortError(err) && selectedTicketIdRef.current === ticketId) {
        setSuggestionError(err instanceof Error ? err.message : "Unable to generate a suggested response.");
      }
    } finally {
      finishManualGeneration("SuggestedResponse", controller);
      if (selectedTicketIdRef.current === ticketId) setSuggestionLoading(false);
    }
  }

  async function rejectTicket(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || !targetOfficerId || rejectionReason.trim().length < 3) return;
    setRejecting(true); setError(""); setMessage("");
    try {
      const result = await bankingApi.rejectOfficerTicket(selected.id, Number(targetOfficerId), rejectionReason.trim());
      setMessage(result.message);
      window.location.assign("/officer/tickets");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reject and reassign ticket.");
    } finally { setRejecting(false); }
  }

  async function updateStatus() {
    if (!selected) return;

    setSaving(true);
    setError("");
    setMessage("");

    try {
      await bankingApi.updateOfficerTicketStatus(selected.id, newStatus);

      if (!isDetailPage) await loadTickets();
      setSelected((previous) =>
        previous ? { ...previous, status: newStatus } : null
      );
      setMessage("Ticket status updated successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Status update failed.");
    } finally {
      setSaving(false);
    }
  }

  async function openAttachment(messageId: number, attachmentId: number, fileName: string) {
    if (!selected) return;
    const popup = window.open("about:blank", "_blank");
    if (popup) popup.opener = null;
    try {
      const file = await bankingApi.getTicketMessageAttachment(selected.id, messageId, attachmentId);
      const url = URL.createObjectURL(file);
      if (popup) popup.location.href = url;
      else {
        const link = document.createElement("a");
        link.href = url; link.download = fileName; link.click();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      popup?.close();
      setError(err instanceof Error ? err.message : "Unable to open attachment.");
    }
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || (!draft.trim() && selectedFiles.length === 0)) return;

    setSending(true);
    setError("");
    setMessage("");

    try {
      if (selectedFiles.length) await bankingApi.sendOfficerTicketMessageWithAttachments(selected.id, draft.trim(), selectedFiles);
      else await bankingApi.sendOfficerTicketMessage(selected.id, draft.trim());
      setDraft("");
      setSelectedFiles([]);
      latestDraftRef.current = "";
      await loadConversation(selected.id);
      if (!isDetailPage) await loadTickets();
      setMessage("Your reply has been sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send reply.");
    } finally {
      setSending(false);
    }
  }

  const filteredTickets = tickets.filter((ticket) => {
    const matchesStatus = view === "history" || filter === "All" || ticket.status.toLowerCase() === filter.toLowerCase();
    const query = search.trim().toLowerCase();
    const matchesSearch = !query || [ticket.subject, String(ticket.id), String(ticket.userId), ticket.priority, ticket.status].some((value) => value.toLowerCase().includes(query));
    return matchesStatus && matchesSearch;
  });

  const fieldClass = "mt-2 w-full rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-[#6B8E80]";
  const selectedTicketIsClosed = selected?.status.toLowerCase() === "closed";
  const priorityBadgeClass = selected?.priority.toLowerCase() === "urgent" ? "bg-rose-100 text-rose-800" : selected?.priority.toLowerCase() === "high" ? "bg-orange-100 text-orange-800" : selected?.priority.toLowerCase() === "low" ? "bg-sky-100 text-sky-800" : "bg-slate-100 text-slate-700";

  return (
    <OfficerShell
      title={isDetailPage ? selected ? "Ticket #" + selected.id : "Ticket #" + initialTicketId : view === "active" ? "Active Tickets" : "Ticket History"}
      subtitle={isDetailPage ? "Review the customer issue, AI guidance and conversation." : "Review customer requests, manage status and respond to messages."}
    >
      {error && <p className="mb-5 rounded-lg bg-red-50 p-4 text-sm text-red-700" role="alert">{error}</p>}
      {message && <p className="mb-5 rounded-lg bg-green-50 p-4 text-sm text-green-700" role="status">{message}</p>}

      {!isDetailPage && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
            <div>
              <h2 className="font-semibold text-[#172C46]">{view === "active" ? "Active ticket queue" : "Resolved and closed tickets"}</h2>
              <p className="mt-1 text-sm text-slate-500">{tickets.length} assigned ticket(s)</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input aria-label="Search tickets" placeholder="Search tickets" value={search} onChange={(event) => setSearch(event.target.value)} className="h-10 w-52 rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#6B8E80]" />
              <button onClick={() => { setView("active"); setFilter("All"); setLoading(true); }} className={"rounded-lg px-4 py-2 text-sm " + (view === "active" ? "bg-[#172C46] text-white" : "border border-slate-200")}>Active</button>
              <button onClick={() => { setView("history"); setFilter("All"); setLoading(true); }} className={"rounded-lg px-4 py-2 text-sm " + (view === "history" ? "bg-[#172C46] text-white" : "border border-slate-200")}>History</button>
              {view === "history" && <>
                <select value={filter} onChange={(event) => setFilter(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="All">All history</option><option>Resolved</option><option>Closed</option></select>
                <select value={priority} onChange={(event) => setPriority(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="">All priorities</option>{["Low", "Normal", "High", "Urgent"].map((item) => <option key={item}>{item}</option>)}</select>
                <input aria-label="Created from" type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                <input aria-label="Created to" type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
              </>}
              {view === "active" && <select value={filter} onChange={(event) => setFilter(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 outline-none"><option value="All">All statuses</option><option value="Open">Open</option><option value="InProgress">In progress</option></select>}
            </div>
          </div>
          {loading ? <p className="p-8 text-sm text-slate-500">Loading tickets...</p> : filteredTickets.length === 0 ? <p className="p-10 text-center text-sm text-slate-500">No tickets found for this filter.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="bg-[#F8F9F7] text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-6 py-4">Ticket</th><th className="px-6 py-4">Customer ID</th><th className="px-6 py-4">Priority</th><th className="px-6 py-4">Status</th><th className="px-6 py-4">Updated</th><th className="px-6 py-4">Action</th></tr></thead>
                <tbody>{filteredTickets.map((ticket) => (
                  <tr key={ticket.id} className="border-t border-slate-100">
                    <td className="px-6 py-5"><p className="font-medium text-[#172C46]">{ticket.subject}</p><p className="mt-1 text-xs text-slate-400">#{ticket.id}</p></td>
                    <td className="px-6 py-5 text-slate-600">{ticket.userId}</td>
                    <td className="px-6 py-5 text-slate-600">{ticket.priority}</td>
                    <td className="px-6 py-5 text-slate-600">{ticket.status}</td>
                    <td className="px-6 py-5 text-slate-500">{new Date(ticket.updatedAt).toLocaleDateString("en-IN")}</td>
                    <td className="px-6 py-5"><Link href={"/officer/tickets/" + ticket.id} className="font-medium text-[#456B58] hover:underline">View details</Link></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {isDetailPage && !selected && (
        <section className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-600" role={error ? "alert" : "status"}>
          {error || "Loading ticket details..."}
        </section>
      )}

      {isDetailPage && selected && (
        <div className="mx-auto w-full max-w-[1500px] space-y-6">
          <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <Link href="/officer/tickets" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-[#345B4A] hover:bg-[#F8FAF8]">Back to Assigned Tickets</Link>
            <div className="mt-3 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Ticket #{selected.id}</p>
                <h1 className="mt-1 break-words text-xl font-semibold leading-tight text-[#172C46] sm:text-2xl">{selected.subject}</h1>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className={"rounded-full px-3 py-1.5 text-xs font-semibold " + priorityBadgeClass}>{selected.priority} priority</span>
                <span className="rounded-full bg-[#EAF1EC] px-3 py-1.5 text-xs font-semibold text-[#345B4A]">{selected.status}</span>
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3 xl:grid-cols-5">
              <div><dt className="text-xs text-slate-500">Customer ID</dt><dd className="mt-1 text-sm font-semibold text-[#172C46]">{selected.userId}</dd></div>
              <div><dt className="text-xs text-slate-500">Created</dt><dd className="mt-1 text-sm font-medium text-[#172C46]">{new Date(selected.createdAt).toLocaleString("en-IN")}</dd></div>
              <div><dt className="text-xs text-slate-500">Last updated</dt><dd className="mt-1 text-sm font-medium text-[#172C46]">{new Date(selected.updatedAt).toLocaleString("en-IN")}</dd></div>
              <div><dt className="text-xs text-slate-500">Assigned officer</dt><dd className="mt-1 text-sm font-medium text-[#172C46]">{selected.assignedOfficerId ?? "Not assigned"}</dd></div>
              <div><dt className="text-xs text-slate-500">Ticket status</dt><dd className="mt-1 text-sm font-medium text-[#172C46]">{selected.status}</dd></div>
            </dl>
          </header>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7" aria-labelledby="customer-issue-title">
            <div className="mb-4"><p className="text-xs font-semibold uppercase tracking-wide text-[#78917E]">Customer issue</p><h2 id="customer-issue-title" className="mt-1 text-lg font-semibold text-[#172C46]">Original description</h2></div>
            <p className="whitespace-pre-wrap break-words text-sm leading-7 text-slate-700">{selected.description}</p>
          </section>

          {selected.assignmentHistory && selected.assignmentHistory.length > 0 && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="assignment-history-title"><p className="text-xs font-semibold uppercase tracking-wide text-[#78917E]">Audit trail</p><h2 id="assignment-history-title" className="mt-1 text-lg font-semibold text-[#172C46]">Assignment history</h2><ol className="mt-4 space-y-4">{selected.assignmentHistory.map((entry) => <li key={entry.id} className="border-l-2 border-[#78917E] pl-4"><p className="text-sm font-semibold text-[#172C46]">{entry.action}</p><p className="mt-1 text-sm text-slate-600">{entry.actorName} ({entry.actorRole}) {entry.fromOfficerName ? `passed from ${entry.fromOfficerName}` : "created assignment"} {entry.toOfficerName ? `to ${entry.toOfficerName}` : ""}</p><p className="mt-1 text-xs text-slate-500">{entry.reason}</p><time className="mt-1 block text-xs text-slate-400">{new Date(entry.createdAt).toLocaleString("en-IN")}</time></li>)}</ol></section>}

          <section className="space-y-4" aria-labelledby="ai-workspace-title">
            <div><p className="text-xs font-semibold uppercase tracking-wide text-[#78917E]">Officer tools</p><h2 id="ai-workspace-title" className="mt-1 text-xl font-semibold text-[#172C46]">AI workspace</h2></div>
            <div className="grid items-stretch gap-4 xl:grid-cols-2">
              <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <div className="flex min-h-14 items-center justify-between gap-3">
                  <div><h3 className="font-semibold text-[#172C46]">AI Summary</h3><p className="mt-1 text-sm text-slate-500">A concise overview of the ticket and its conversation.</p></div>
                  <button onClick={generateAiSummary} disabled={summaryLoading || manualGenerationBusy} className="h-10 shrink-0 whitespace-nowrap rounded-lg bg-[#172C46] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{summaryLoading ? "Generating..." : aiSummary ? "Regenerate Summary" : "Generate Summary"}</button>
                </div>
                {summaryLoading && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600" role="status">Generating an AI summary...</p>}
                {summaryError && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{summaryError}</p>}
                {aiSummary ? <p className="mt-4 whitespace-pre-wrap break-words rounded-xl bg-[#F5F8F6] p-4 text-sm leading-7 text-[#25354A]">{aiSummary}</p> : !summaryLoading && !summaryError && <p className="mt-4 text-sm text-slate-500">No summary generated yet</p>}
              </article>

              <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <div className="flex min-h-14 items-center justify-between gap-3">
                  <div><h3 className="font-semibold text-[#172C46]">Suggested Response</h3><p className="mt-1 text-sm text-slate-500">Review and edit this draft before using it in a customer reply.</p></div>
                  <button onClick={suggestResponse} disabled={suggestionLoading || selectedTicketIsClosed || manualGenerationBusy} className="h-10 shrink-0 whitespace-nowrap rounded-lg border border-[#456B58] px-3 py-2 text-xs font-semibold text-[#345B4A] disabled:opacity-50">{suggestionLoading ? "Generating..." : hasSuggestedResponse ? "Regenerate Response" : "Generate Response"}</button>
                </div>
                {suggestionLoading && <p className="mt-4 text-sm text-slate-600" role="status">Generating a suggested response...</p>}
                {suggestionError && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{suggestionError}</p>}
                {!hasSuggestedResponse && !suggestionLoading && !suggestionError && <p className="mt-3 text-sm text-slate-500">No response generated yet.</p>}
                {hasSuggestedResponse && <p className="mt-3 rounded-lg bg-[#F5F8F6] px-3 py-2 text-xs leading-5 text-slate-600" role="status">The suggested response has been added to the reply box below. Review and edit it before sending.</p>}
                {selectedTicketIsClosed && <p className="mt-3 text-xs text-slate-500">Closed tickets cannot receive replies.</p>}
              </article>
            </div>

            <section aria-label="Next Best Actions">
              <NextBestActionPanel ticketId={selected.id} result={nextBestAction} loading={nextBestActionLoading} error={nextBestActionError} disabled={manualGenerationBusy} onRefresh={generateNextBestAction} focusedRecommendationIndex={focusedNbaRecommendationIndex} />
            </section>
          </section>

          <section aria-labelledby="conversation-title">
            <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-[#78917E]">Customer conversation</p><h2 id="conversation-title" className="mt-1 text-lg font-semibold text-[#172C46]">Conversation history</h2></div><button onClick={() => loadConversation(selected.id)} disabled={conversationLoading} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-[#345B4A] hover:bg-slate-50 disabled:opacity-50">Refresh</button></div>
              <div className="mt-4 max-h-[34rem] min-h-40 space-y-4 overflow-y-auto rounded-xl bg-[#F8F9F7] p-4">
                {conversationLoading ? <p className="py-10 text-center text-sm text-slate-500" role="status">Loading messages...</p> : messages.length === 0 ? <p className="py-10 text-center text-sm text-slate-500">No messages in this conversation yet.</p> : messages.map((item) => {
                  const isOfficer = item.senderRole.toLowerCase() === "officer";
                  return <div key={item.id} className={"flex " + (isOfficer ? "justify-end" : "justify-start")}><div className={"max-w-[92%] rounded-2xl px-4 py-3 sm:max-w-[82%] " + (isOfficer ? "rounded-br-sm bg-[#172C46] text-white" : "rounded-bl-sm border border-slate-100 bg-white text-[#25354A]")}><p className="mb-1 text-xs font-semibold opacity-70">{isOfficer ? "You" : "Customer"}</p>{item.message && <p className="whitespace-pre-wrap break-words text-sm leading-6">{item.message}</p>}{item.attachments?.length ? <div className="mt-2 space-y-1">{item.attachments.map(attachment => <button key={attachment.id} type="button" onClick={() => void openAttachment(item.id, attachment.id, attachment.fileName)} className="block max-w-full truncate text-left text-xs font-semibold underline underline-offset-2">{attachment.fileName} · {Math.max(1, Math.round(attachment.sizeBytes / 1024))} KB</button>)}</div> : null}<p className="mt-2 text-right text-[10px] opacity-60">{new Date(item.sentAt).toLocaleString("en-IN")}</p></div></div>;
                })}
              </div>
              <div className="mt-5 border-t border-slate-100 pt-5">
                <h3 className="font-semibold text-[#172C46]">Reply to customer</h3>
                {selectedTicketIsClosed ? <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">This ticket is closed. No further replies can be sent.</p> : <form onSubmit={sendMessage} className="mt-3"><textarea aria-label="Reply to customer" value={draft} onChange={(event) => {
                  const value = event.target.value;
                  setDraft(value);
                  latestDraftRef.current = value;
                }} maxLength={3000} rows={8} placeholder="Write your reply to the customer..." className="min-h-56 max-h-[60vh] w-full resize-y [field-sizing:content] rounded-xl border border-slate-200 px-4 py-3 text-sm leading-6 outline-none focus:border-[#6B8E80]" /><div className="mt-3"><label className="block text-xs font-medium text-slate-600">Attach files (up to 3, 10 MB each)<input type="file" multiple accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.doc,.docx" onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length > 3) { setError("You can attach up to 3 files per message."); return; } if (files.some(file => file.size > 10 * 1024 * 1024)) { setError("Each attachment must be 10 MB or smaller."); return; } setError(""); setSelectedFiles(files); }} className="mt-1 block w-full text-xs text-slate-500 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-slate-700" /></label>{selectedFiles.length > 0 && <ul className="mt-2 space-y-1">{selectedFiles.map((file,index)=><li key={file.name + index} className="flex items-center justify-between gap-2 text-xs text-slate-600"><span className="truncate">{file.name}</span><button type="button" onClick={()=>setSelectedFiles(current=>current.filter((_,i)=>i!==index))} className="text-red-600">Remove</button></li>)}</ul>}</div><div className="mt-3 flex justify-end"><button type="submit" disabled={sending || (!draft.trim() && selectedFiles.length===0)} className="rounded-lg bg-[#172C46] px-6 py-3 text-sm font-medium text-white disabled:opacity-50">{sending ? "Sending reply..." : "Send reply"}</button></div></form>}
              </div>
            </article>
          </section>

          <section className="rounded-2xl border border-amber-200 bg-white p-5 shadow-sm" aria-labelledby="reject-ticket-title"><h2 id="reject-ticket-title" className="text-lg font-semibold text-[#172C46]">Reject and pass ticket</h2><p className="mt-1 text-sm text-slate-500">Pass this ticket to another active officer in {selected.department} or General Support. Your action and reason will remain in the audit history.</p>{reassignmentOptions.length === 0 ? <p className="mt-3 text-sm text-slate-500">No eligible active officers are currently available. Contact an administrator for reassignment.</p> : <form onSubmit={rejectTicket} className="mt-4 grid gap-3 md:grid-cols-[1fr_1fr_auto]"><label className="text-xs text-slate-600">Pass to<select required value={targetOfficerId} onChange={(event) => setTargetOfficerId(event.target.value)} className={fieldClass}><option value="">Select officer</option>{reassignmentOptions.map((item) => <option key={item.id} value={item.id}>{item.fullName} · {item.department}</option>)}</select></label><label className="text-xs text-slate-600">Reason for rejection<input required minLength={3} maxLength={500} value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} className={fieldClass} placeholder="Explain why this ticket is being passed" /></label><button type="submit" disabled={rejecting || !targetOfficerId || rejectionReason.trim().length < 3} className="self-end rounded-lg border border-amber-300 bg-amber-50 px-5 py-3 text-sm font-semibold text-amber-800 disabled:opacity-50">{rejecting ? "Passing..." : "Reject & pass ticket"}</button></form>}</section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" aria-labelledby="ticket-management-title">
            <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-end"><div><p className="text-xs font-semibold uppercase tracking-wide text-[#78917E]">Ticket management</p><h2 id="ticket-management-title" className="mt-1 text-lg font-semibold text-[#172C46]">Update ticket status</h2><select value={newStatus} onChange={(event) => setNewStatus(event.target.value)} disabled={selectedTicketIsClosed} className={fieldClass}><option value="Open">Open</option><option value="InProgress">In progress</option><option value="Resolved">Resolved</option><option value="Closed">Closed</option></select></div><button onClick={updateStatus} disabled={saving || newStatus === selected.status || selectedTicketIsClosed} className="rounded-lg bg-[#172C46] px-5 py-3 text-sm font-medium text-white disabled:opacity-50">{saving ? "Updating..." : "Save status"}</button></div>
          </section>
        </div>
      )}
    </OfficerShell>
  );
}
