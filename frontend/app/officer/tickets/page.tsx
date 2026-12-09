
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import OfficerShell from "@/components/officer/OfficerShell";
import NextBestActionPanel from "@/components/officer/NextBestActionPanel";
import { ApiError, bankingApi } from "@/lib/api";
import { loadNbaSourceContext, saveNbaSourceContext } from "@/lib/nbaSourceContext";
import { mapPersistedAiResults } from "@/lib/officerTicketAiResults.mjs";
import type { NextBestActionResponse, SupportTicket, TicketMessage } from "@/types/banking";

function isAbortError(error: unknown) {
  return error instanceof Error && error.name === "AbortError";
}

export default function OfficerTicketsPage() {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selected, setSelected] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [newStatus, setNewStatus] = useState("InProgress");
  const [draft, setDraft] = useState("");
  const [draftsByTicket, setDraftsByTicket] = useState<Record<number, string>>({});
  const [aiDraftsByTicket, setAiDraftsByTicket] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [conversationLoading, setConversationLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState("All");
  const [view, setView] = useState<"active" | "history">("active");
  const [priority, setPriority] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [aiSummary, setAiSummary] = useState("");
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const [suggestionError, setSuggestionError] = useState("");
  const [persistedSuggestedResponse, setPersistedSuggestedResponse] = useState("");
  const [suggestionApplied, setSuggestionApplied] = useState(false);
  const [nextBestAction, setNextBestAction] = useState<NextBestActionResponse | null>(null);
  const [nextBestActionLoading, setNextBestActionLoading] = useState(false);
  const [nextBestActionError, setNextBestActionError] = useState("");
  const [manualGenerationBusy, setManualGenerationBusy] = useState(false);
  const [focusedNbaRecommendationIndex, setFocusedNbaRecommendationIndex] = useState<number | null>(null);
  const selectedTicketIdRef = useRef<number | null>(null);
  const latestDraftRef = useRef("");
  const restoredRecommendationRef = useRef(false);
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
      setPersistedSuggestedResponse(persisted.suggestedResponse);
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
  }, [view, filter, priority, fromDate, toDate]);

  useEffect(() => {
    if (restoredRecommendationRef.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("showNba") !== "1") return;

    const ticketId = Number(params.get("ticketId"));
    const recommendationIndex = Number(params.get("recommendationIndex"));
    if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !Number.isSafeInteger(recommendationIndex) || recommendationIndex < 0) return;

    restoredRecommendationRef.current = true;
    selectedTicketIdRef.current = ticketId;
    const detailsController = new AbortController();
    ticketDetailsAbortControllerRef.current = detailsController;

    void (async () => {
      try {
        setConversationLoading(true);
        const ticket = await bankingApi.getOfficerTicket(ticketId, detailsController.signal);
        if (detailsController.signal.aborted || selectedTicketIdRef.current !== ticketId) return;

        setSelected(ticket);
        setNewStatus(ticket.status);
        setFocusedNbaRecommendationIndex(recommendationIndex);

        const cachedResponse = loadNbaSourceContext(ticketId);
        if (cachedResponse?.recommendations[recommendationIndex]) {
          setNextBestAction(cachedResponse);
        } else {
          setNextBestActionError("This recommendation context has expired. Generate recommendations again to review its sources.");
        }

        const [ticketMessages] = await Promise.all([
          bankingApi.getOfficerTicketMessages(ticketId, detailsController.signal),
          loadPersistedAiResults(ticketId, detailsController.signal),
        ]);
        if (!detailsController.signal.aborted && selectedTicketIdRef.current === ticketId) setMessages(ticketMessages);
      } catch {
        if (!detailsController.signal.aborted && selectedTicketIdRef.current === ticketId) {
          setError("Unable to reopen this assigned ticket. Refresh the ticket list and try again.");
        }
      } finally {
        if (selectedTicketIdRef.current === ticketId) setConversationLoading(false);
      }
    })();
  }, [loadPersistedAiResults]);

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

  async function openTicket(id: number) {
    abortManualGenerations(true);
    ticketDetailsAbortControllerRef.current?.abort();
    const detailsController = new AbortController();
    ticketDetailsAbortControllerRef.current = detailsController;
    selectedTicketIdRef.current = id;
    setAiSummary("");
    setSummaryError("");
    setSummaryLoading(false);
    setSuggestionError("");
    setPersistedSuggestedResponse("");
    setSuggestionLoading(false);
    setSuggestionApplied(false);
    setNextBestAction(null);
    setFocusedNbaRecommendationIndex(null);
    setNextBestActionError("");
    setNextBestActionLoading(false);
    setError("");
    setMessage("");
    setMessages([]);
    setConversationLoading(true);
    setSelected(null);

    try {
      const ticket = await bankingApi.getOfficerTicket(id, detailsController.signal);
      if (detailsController.signal.aborted || selectedTicketIdRef.current !== id) return;
      setSelected(ticket);
      const savedDraft = draftsByTicket[id] ?? "";
      setDraft(savedDraft);
      latestDraftRef.current = savedDraft;
      setSuggestionApplied(aiDraftsByTicket[id] ?? false);
      setNewStatus(ticket.status);
      await Promise.all([
        loadConversation(id, detailsController.signal),
        loadPersistedAiResults(id, detailsController.signal),
      ]);
    } catch (err) {
      if (!detailsController.signal.aborted && selectedTicketIdRef.current === id) {
        setError(err instanceof Error ? err.message : "Unable to load ticket.");
        setConversationLoading(false);
      }
    }
  }

  function closeTicketDetails() {
    selectedTicketIdRef.current = null;
    abortManualGenerations(true);
    ticketDetailsAbortControllerRef.current?.abort();
    ticketDetailsAbortControllerRef.current = null;
    setSelected(null);
    setAiSummary("");
    setSummaryError("");
    setSuggestionError("");
    setPersistedSuggestedResponse("");
    setSuggestionApplied(false);
    setNextBestAction(null);
    setFocusedNbaRecommendationIndex(null);
    setNextBestActionError("");
    setMessages([]);
    setConversationLoading(false);
    setSummaryLoading(false);
    setSuggestionLoading(false);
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
        setPersistedSuggestedResponse(response.result);
        if (latestDraftRef.current === draftAtRequest) {
          setDraft(response.result);
          latestDraftRef.current = response.result;
          setDraftsByTicket((previous) => ({ ...previous, [ticketId]: response.result }));
          setAiDraftsByTicket((previous) => ({ ...previous, [ticketId]: true }));
          setSuggestionApplied(true);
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

  async function updateStatus() {
    if (!selected) return;

    setSaving(true);
    setError("");
    setMessage("");

    try {
      await bankingApi.updateOfficerTicketStatus(selected.id, newStatus);

      await loadTickets();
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

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !draft.trim()) return;

    setSending(true);
    setError("");
    setMessage("");

    try {
      await bankingApi.sendOfficerTicketMessage(selected.id, draft.trim());
      setDraft("");
      latestDraftRef.current = "";
      setDraftsByTicket((previous) => ({ ...previous, [selected.id]: "" }));
      setAiDraftsByTicket((previous) => ({ ...previous, [selected.id]: false }));
      setSuggestionApplied(false);
      await loadConversation(selected.id);
      await loadTickets();
      setMessage("Your reply has been sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send reply.");
    } finally {
      setSending(false);
    }
  }

  const filteredTickets =
    view === "history" || filter === "All"
      ? tickets
      : tickets.filter(
          (ticket) => ticket.status.toLowerCase() === filter.toLowerCase()
        );

  const fieldClass =
    "mt-2 w-full rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-[#6B8E80]";
  const selectedTicketIsClosed = selected?.status.toLowerCase() === "closed";

  return (
    <OfficerShell
      title={view === "active" ? "Active Tickets" : "Ticket History"}
      subtitle="Review customer requests, manage status and respond to messages."
    >
      {error && (
        <p className="mb-5 rounded-lg bg-red-50 p-4 text-sm text-red-600">
          {error}
        </p>
      )}

      {message && (
        <p className="mb-5 rounded-lg bg-green-50 p-4 text-sm text-green-700">
          {message}
        </p>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-6 py-5">
          <div>
            <h2 className="font-semibold text-[#172C46]">{view === "active" ? "Active ticket queue" : "Resolved and closed tickets"}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {tickets.length} assigned ticket(s)
            </p>
          </div>

          <div className="flex flex-wrap gap-2"><button onClick={() => { setView("active"); setFilter("All"); setLoading(true); }} className={`rounded-lg px-4 py-2 text-sm ${view === "active" ? "bg-[#172C46] text-white" : "border border-slate-200"}`}>Active</button><button onClick={() => { setView("history"); setFilter("All"); setLoading(true); }} className={`rounded-lg px-4 py-2 text-sm ${view === "history" ? "bg-[#172C46] text-white" : "border border-slate-200"}`}>History</button>{view === "history" && <><select value={filter} onChange={(e) => setFilter(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="All">All history</option><option>Resolved</option><option>Closed</option></select><select value={priority} onChange={(e) => setPriority(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"><option value="">All priorities</option>{["Low", "Normal", "High", "Urgent"].map((p) => <option key={p}>{p}</option>)}</select><input aria-label="Created from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"/><input aria-label="Created to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"/></>}</div>{view === "active" && <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 outline-none"
          >
            <option value="All">All statuses</option>
            <option value="Open">Open</option>
            <option value="InProgress">In progress</option>
          </select>}
        </div>

        {loading ? (
          <p className="p-8 text-sm text-slate-500">Loading tickets...</p>
        ) : filteredTickets.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">
            No tickets found for this filter.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="bg-[#F8F9F7] text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-6 py-4">Ticket</th>
                  <th className="px-6 py-4">Customer ID</th>
                  <th className="px-6 py-4">Priority</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4">Updated</th>
                  <th className="px-6 py-4">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredTickets.map((ticket) => (
                  <tr key={ticket.id} className="border-t border-slate-100">
                    <td className="px-6 py-5">
                      <p className="font-medium text-[#172C46]">
                        {ticket.subject}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        #{ticket.id}
                      </p>
                    </td>
                    <td className="px-6 py-5 text-slate-600">
                      {ticket.userId}
                    </td>
                    <td className="px-6 py-5 text-slate-600">
                      {ticket.priority}
                    </td>
                    <td className="px-6 py-5 text-slate-600">
                      {ticket.status}
                    </td>
                    <td className="px-6 py-5 text-slate-500">
                      {new Date(ticket.updatedAt).toLocaleDateString("en-IN")}
                    </td>
                    <td className="px-6 py-5">
                      <button
                        onClick={() => openTicket(ticket.id)}
                        className="font-medium text-[#456B58] hover:underline"
                      >
                        View details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-6">
              <div>
                <p className="text-xs text-slate-400">
                  Ticket #{selected.id}
                </p>
                <h2 className="mt-1 text-xl font-semibold text-[#172C46]">
                  {selected.subject}
                </h2>
              </div>
              <button
                onClick={closeTicketDetails}
                className="text-xl text-slate-400 hover:text-slate-700"
                aria-label="Close ticket details"
              >
                ×
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              <div className="grid grid-cols-2 gap-4">
                <div className="rounded-lg bg-[#F8F9F7] p-4">
                  <p className="text-xs text-slate-400">Customer ID</p>
                  <p className="mt-1 font-medium text-[#172C46]">
                    {selected.userId}
                  </p>
                </div>
                <div className="rounded-lg bg-[#F8F9F7] p-4">
                  <p className="text-xs text-slate-400">Priority</p>
                  <p className="mt-1 font-medium text-[#172C46]">
                    {selected.priority}
                  </p>
                </div>
              </div>

              <div className="mt-5">
                <p className="text-sm font-medium text-[#172C46]">
                  Customer description
                </p>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">
                  {selected.description}
                </p>
              </div>

              <NextBestActionPanel
                ticketId={selected.id}
                result={nextBestAction}
                loading={nextBestActionLoading}
                error={nextBestActionError}
                disabled={manualGenerationBusy}
                onRefresh={generateNextBestAction}
                focusedRecommendationIndex={focusedNbaRecommendationIndex}
              />
              <section className="mt-6 grid gap-4 border-t border-slate-100 pt-5 md:grid-cols-2">
                <article className="rounded-xl border border-slate-200 bg-[#F8FAF8] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-[#172C46]">AI Summary</h3>
                      <p className="mt-1 text-xs leading-5 text-slate-500">
                        AI-generated from this ticket and its conversation. Review it for accuracy.
                      </p>
                    </div>
                    <button
                      onClick={generateAiSummary}
                      disabled={summaryLoading || manualGenerationBusy}
                      className="rounded-lg bg-[#172C46] px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
                    >
                      {summaryLoading ? "Generating summary..." : summaryError ? "Retry summary" : aiSummary ? "Regenerate summary" : "Generate AI Summary"}
                    </button>
                  </div>
                  {summaryLoading && <p className="mt-3 text-sm text-slate-500" role="status">Generating an AI summary...</p>}
                  {summaryError && <p className="mt-3 text-sm text-red-700" role="alert">{summaryError}</p>}
                  {aiSummary && <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{aiSummary}</p>}
                  {persistedSuggestedResponse && (
                    <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
                      <p className="text-xs font-semibold text-slate-500">Saved AI suggestion</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">{persistedSuggestedResponse}</p>
                      {draft !== persistedSuggestedResponse && (
                        <button
                          onClick={() => {
                            setDraft(persistedSuggestedResponse);
                            latestDraftRef.current = persistedSuggestedResponse;
                            setDraftsByTicket((previous) => ({ ...previous, [selected.id]: persistedSuggestedResponse }));
                            setAiDraftsByTicket((previous) => ({ ...previous, [selected.id]: true }));
                            setSuggestionApplied(true);
                          }}
                          disabled={selectedTicketIsClosed}
                          className="mt-2 text-xs font-semibold text-[#345B4A] underline underline-offset-2 disabled:opacity-50"
                        >
                          Use saved suggestion
                        </button>
                      )}
                    </div>
                  )}
                  {!summaryLoading && !summaryError && !aiSummary && <p className="mt-3 text-sm text-slate-400">Generate a summary when you need one.</p>}
                </article>

                <article className="rounded-xl border border-slate-200 bg-[#F8FAF8] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-[#172C46]">Suggested Response</h3>
                      <p className="mt-1 text-xs leading-5 text-slate-500">
                        AI-generated draft. Clicking the button places it in the reply box; review and edit it before sending.
                      </p>
                    </div>
                    <button
                      onClick={suggestResponse}
                      disabled={suggestionLoading || selectedTicketIsClosed || manualGenerationBusy}
                      className="rounded-lg border border-[#456B58] px-3 py-2 text-xs font-medium text-[#345B4A] disabled:opacity-50"
                    >
                      {suggestionLoading ? "Generating suggestion..." : suggestionError ? "Retry suggestion" : draft.trim() ? "Replace draft with suggestion" : "Suggest Response"}
                    </button>
                  </div>
                  {suggestionLoading && <p className="mt-3 text-sm text-slate-500" role="status">Generating an editable draft...</p>}
                  {suggestionError && <p className="mt-3 text-sm text-red-700" role="alert">{suggestionError}</p>}
                  {suggestionApplied && <p className="mt-3 text-sm text-[#456B58]" role="status">The AI suggestion is in the reply box. It has not been sent.</p>}
                  {selectedTicketIsClosed && <p className="mt-3 text-xs text-slate-500">Closed tickets cannot receive replies.</p>}
                </article>
              </section>

              <div className="mt-6 border-t border-slate-100 pt-5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold text-[#172C46]">
                    Conversation
                  </h3>
                  <button
                    onClick={() => loadConversation(selected.id)}
                    disabled={conversationLoading}
                    className="text-sm font-medium text-[#456B58] hover:underline disabled:opacity-50"
                  >
                    Refresh
                  </button>
                </div>

                <div className="mt-4 max-h-[320px] min-h-[180px] space-y-4 overflow-y-auto rounded-xl bg-[#F8F9F7] p-4">
                  {conversationLoading ? (
                    <p className="pt-12 text-center text-sm text-slate-500">
                      Loading messages...
                    </p>
                  ) : messages.length === 0 ? (
                    <p className="pt-12 text-center text-sm text-slate-500">
                      No messages in this conversation yet.
                    </p>
                  ) : (
                    messages.map((item) => {
                      const isOfficer =
                        item.senderRole.toLowerCase() === "officer";

                      return (
                        <div
                          key={item.id}
                          className={`flex ${isOfficer ? "justify-end" : "justify-start"}`}
                        >
                          <div
                            className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                              isOfficer
                                ? "rounded-br-sm bg-[#172C46] text-white"
                                : "rounded-bl-sm border border-slate-100 bg-white text-[#25354A]"
                            }`}
                          >
                            <p className="mb-1 text-xs font-semibold opacity-70">
                              {isOfficer ? "You" : "Customer"}
                            </p>
                            <p className="whitespace-pre-wrap break-words text-sm leading-6">
                              {item.message}
                            </p>
                            <p className="mt-2 text-right text-[10px] opacity-60">
                              {new Date(item.sentAt).toLocaleString("en-IN")}
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {selected.status.toLowerCase() !== "closed" && (
                  <form onSubmit={sendMessage} className="mt-4">
                    <textarea
                      value={draft}
                      onChange={(e) => {
                        const value = e.target.value;
                        setDraft(value);
                        latestDraftRef.current = value;
                        setSuggestionApplied(false);
                        setDraftsByTicket((previous) => ({ ...previous, [selected.id]: value }));
                        setAiDraftsByTicket((previous) => ({ ...previous, [selected.id]: false }));
                      }}
                      maxLength={3000}
                      rows={3}
                      required
                      placeholder="Write your reply to the customer..."
                      className="w-full resize-y rounded-lg border border-slate-200 px-4 py-3 text-sm outline-none focus:border-[#6B8E80]"
                    />
                    <button
                      type="submit"
                      disabled={sending || !draft.trim()}
                      className="mt-3 rounded-lg bg-[#172C46] px-5 py-3 text-sm font-medium text-white disabled:opacity-50"
                    >
                      {sending ? "Sending reply..." : "Send reply"}
                    </button>
                  </form>
                )}

                {selected.status.toLowerCase() === "closed" && (
                  <p className="mt-4 text-sm text-slate-500">
                    This ticket is closed. No further replies can be sent.
                  </p>
                )}
              </div>

              <div className="mt-6 border-t border-slate-100 pt-5">
                <label className="text-sm font-medium text-[#172C46]">
                  Update ticket status
                </label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value)}
                  disabled={selected.status.toLowerCase() === "closed"}
                  className={fieldClass}
                >
                  <option value="Open">Open</option>
                  <option value="InProgress">In progress</option>
                  <option value="Resolved">Resolved</option>
                  <option value="Closed">Closed</option>
                </select>

                <button
                  onClick={updateStatus}
                  disabled={
                    saving ||
                    newStatus === selected.status ||
                    selected.status.toLowerCase() === "closed"
                  }
                  className="mt-4 w-full rounded-lg bg-[#172C46] px-5 py-3 text-sm font-medium text-white disabled:opacity-50"
                >
                  {saving ? "Updating..." : "Save status"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </OfficerShell>
  );
}
