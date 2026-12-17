"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import CustomerShell from "@/components/customer/CustomerShell";
import { bankingApi } from "@/lib/api";
import type { SupportTicket, TicketMessage } from "@/types/banking";

type ConversationState = "all" | "none" | "waiting" | "replied";
type TicketMeta = { messages: TicketMessage[]; loading: boolean; error?: string };

const departments = ["Cards & Payments", "Accounts & Transfers", "Loans & Credit", "Digital Banking", "KYC & Profile", "General Support"];
const fieldClass = "mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-normal text-[#34465D] outline-none transition focus:border-[#7395BC] focus:ring-2 focus:ring-[#DCE8F5]";
const labelClass = "block text-[11px] font-medium text-slate-600";

function statusStyle(status: string) {
  switch (status.toLowerCase()) {
    case "resolved":
    case "closed": return "bg-emerald-50 text-emerald-700";
    case "inprogress":
    case "in progress": return "bg-blue-50 text-blue-700";
    default: return "bg-amber-50 text-amber-700";
  }
}

function dateValue(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

export default function SupportPage() {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selected, setSelected] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [ticketMeta, setTicketMeta] = useState<Record<number, TicketMeta>>({});
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("Normal");
  const [department, setDepartment] = useState("General Support");
  const [draft, setDraft] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [view, setView] = useState<"create" | "list">("create");
  const [search, setSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [conversationFilter, setConversationFilter] = useState<ConversationState>("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [conversationLoading, setConversationLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function loadTickets() {
    const data = await bankingApi.getMyTickets();
    setTickets(data);
    return data;
  }

  useEffect(() => {
    let active = true;
    bankingApi.getMyTickets()
      .then((data) => { if (active) setTickets(data); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : "Unable to load tickets."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  // Conversation status is derived from actual message history, not the ticket's updatedAt timestamp.
  useEffect(() => {
    let active = true;
    const missing = tickets.filter((ticket) => !ticketMeta[ticket.id]);
    if (!missing.length) return;
    missing.forEach((ticket) => {
      setTicketMeta((previous) => ({ ...previous, [ticket.id]: { messages: [], loading: true } }));
      bankingApi.getCustomerTicketMessages(ticket.id)
        .then((data) => {
          if (active) setTicketMeta((previous) => ({ ...previous, [ticket.id]: { messages: data, loading: false } }));
        })
        .catch((err) => {
          if (active) setTicketMeta((previous) => ({ ...previous, [ticket.id]: { messages: [], loading: false, error: err instanceof Error ? err.message : "Unable to inspect conversation" } }));
        });
    });
    return () => { active = false; };
  }, [tickets, ticketMeta]);

  async function openConversation(ticket: SupportTicket) {
    setSelected(ticket);
    setMessages([]);
    setDraft("");
    setSelectedFiles([]);
    setError("");
    setConversationLoading(true);
    setView("list");
    try {
      const data = await bankingApi.getCustomerTicketMessages(ticket.id);
      setMessages(data);
      setTicketMeta((previous) => ({ ...previous, [ticket.id]: { messages: data, loading: false } }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load messages.");
    } finally {
      setConversationLoading(false);
    }
  }

  async function refreshConversation() {
    if (!selected) return;
    setConversationLoading(true);
    try {
      const data = await bankingApi.getCustomerTicketMessages(selected.id);
      setMessages(data);
      setTicketMeta((previous) => ({ ...previous, [selected.id]: { messages: data, loading: false } }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to refresh messages.");
    } finally {
      setConversationLoading(false);
    }
  }

  async function createTicket(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setNotice("");
    setError("");
    try {
      await bankingApi.createTicket({ subject: subject.trim(), description: description.trim(), priority, department });
      setSubject("");
      setDescription("");
      setPriority("Normal");
      setDepartment("General Support");
      setNotice("Your support ticket has been submitted successfully.");
      await loadTickets();
      setView("list");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create ticket.");
    } finally {
      setSubmitting(false);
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

  async function sendMessage(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || (!draft.trim() && selectedFiles.length === 0)) return;
    setSending(true);
    setError("");
    try {
      if (selectedFiles.length) await bankingApi.sendCustomerTicketMessageWithAttachments(selected.id, draft.trim(), selectedFiles);
      else await bankingApi.sendCustomerTicketMessage(selected.id, draft.trim());
      setDraft("");
      setSelectedFiles([]);
      await refreshConversation();
      await loadTickets();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send message.");
    } finally {
      setSending(false);
    }
  }

  const filteredTickets = useMemo(() => tickets.filter((ticket) => {
    const query = search.trim().toLowerCase();
    const matchesSearch = !query || [ticket.subject, ticket.description, String(ticket.id), ticket.department, ticket.priority, ticket.status].some((value) => value.toLowerCase().includes(query));
    const created = dateValue(ticket.createdAt);
    const matchesDates = (!fromDate || created >= fromDate) && (!toDate || created <= toDate);
    const messagesForTicket = ticketMeta[ticket.id];
    const hasMessages = (messagesForTicket?.messages.length ?? 0) > 0;
    const hasOfficerReply = messagesForTicket?.messages.some((item) => item.senderRole.toLowerCase() !== "customer") ?? false;
    const matchesConversation =
      conversationFilter === "all" ||
      (conversationFilter === "none" && !messagesForTicket?.loading && !messagesForTicket?.error && !hasMessages) ||
      (conversationFilter === "waiting" && !messagesForTicket?.loading && !messagesForTicket?.error && hasMessages && !hasOfficerReply) ||
      (conversationFilter === "replied" && hasOfficerReply);
    return matchesSearch &&
      (departmentFilter === "all" || ticket.department === departmentFilter) &&
      (statusFilter === "all" || ticket.status.toLowerCase() === statusFilter) &&
      (priorityFilter === "all" || ticket.priority.toLowerCase() === priorityFilter) &&
      matchesDates && matchesConversation;
  }), [tickets, search, departmentFilter, statusFilter, priorityFilter, conversationFilter, fromDate, toDate, ticketMeta]);

  const unreadConversationData = Object.values(ticketMeta).filter((meta) => meta.error).length;
  const conversationLabel = (ticket: SupportTicket) => {
    const meta = ticketMeta[ticket.id];
    if (meta?.loading || !meta) return "Checking conversation…";
    if (meta.error) return "Conversation status unavailable";
    if (!meta.messages.length) return "No conversation started";
    return meta.messages.some((item) => item.senderRole.toLowerCase() !== "customer") ? "Officer replied" : "Awaiting officer reply";
  };

  return (
    <CustomerShell title="Customer Support" subtitle="Create a request or follow up on an existing conversation.">
      {error && <div role="alert" className="mb-4 rounded-lg border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notice && <div role="status" className="mb-4 rounded-lg border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-800">{notice}</div>}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-medium text-[#172C46]">{view === "create" ? "Create a support ticket" : "Your support tickets"}</h2>
          <p className="mt-1 text-sm text-slate-500">{view === "create" ? "Tell us what happened. Our team will get back to you." : `${filteredTickets.length} of ${tickets.length} requests`}</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => { setView("create"); setSelected(null); }} className={`rounded-lg border px-3.5 py-2 text-sm font-medium ${view === "create" ? "border-[#172C46] bg-[#172C46] text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>Create ticket</button>
          <button type="button" onClick={() => { setView("list"); setSelected(null); }} className={`rounded-lg border px-3.5 py-2 text-sm font-medium ${view === "list" ? "border-[#172C46] bg-[#172C46] text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>View all support tickets <span className="ml-1 rounded-full bg-white/15 px-1.5 py-0.5 text-xs">{tickets.length}</span></button>
        </div>
      </div>

      {view === "create" ? (
        <form onSubmit={createTicket} className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:p-8">
          <div className="grid gap-5 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className={labelClass}>Subject</label>
              <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} required className={fieldClass} placeholder="e.g. Debit card payment not reflected" />
            </div>
            <div className="md:col-span-2">
              <label className={labelClass}>Describe your issue</label>
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={3000} rows={6} required className={fieldClass} placeholder="Include relevant dates, amounts or reference numbers. Please do not share your full card number, PIN or password." />
              <p className="mt-1.5 text-right text-xs text-slate-400">{description.length}/3000 characters</p>
            </div>
            <div>
              <label className={labelClass}>Department</label>
              <select value={department} onChange={(e) => setDepartment(e.target.value)} className={fieldClass}>
                {departments.map((item) => <option key={item}>{item}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass}>Priority</label>
              <select value={priority} onChange={(e) => setPriority(e.target.value)} className={fieldClass}>
                {["Low", "Normal", "High", "Urgent"].map((item) => <option key={item}>{item}</option>)}
              </select>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
            <p className="text-xs text-slate-500">Please avoid sharing passwords, PINs or complete card details.</p>
            <button disabled={submitting || !subject.trim() || !description.trim()} className="rounded-lg bg-[#172C46] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#243F60] disabled:cursor-not-allowed disabled:opacity-50">{submitting ? "Submitting…" : "Submit ticket"}</button>
          </div>
        </form>
      ) : (
        <div className={`grid items-start gap-5 ${selected ? "xl:grid-cols-[minmax(0,1fr)_minmax(380px,0.9fr)]" : "grid-cols-1"}`}>
          <div className="min-w-0 space-y-4">
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_5px_rgba(23,44,70,0.025)] md:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div><h3 className="text-sm font-medium text-[#172C46]">Filter support requests</h3><p className="mt-0.5 text-[11px] text-slate-500">Use the compact filters below to find a specific ticket.</p></div>
                <button type="button" onClick={() => { setSearch(""); setDepartmentFilter("all"); setStatusFilter("all"); setPriorityFilter("all"); setConversationFilter("all"); setFromDate(""); setToDate(""); }} className="text-[11px] font-medium text-[#42688F] hover:text-[#1B3554]">Clear filters</button>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                <label className={labelClass}>Search requests<input value={search} onChange={(e) => setSearch(e.target.value)} className={fieldClass} placeholder="Subject, details or ticket #" /></label>
                <label className={labelClass}>Department<select value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className={fieldClass}><option value="all">All departments</option>{departments.map((item) => <option key={item}>{item}</option>)}</select></label>
                <label className={labelClass}>Ticket status<select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={fieldClass}><option value="all">All statuses</option>{["open", "inprogress", "resolved", "closed"].map((item) => <option key={item} value={item}>{item === "inprogress" ? "In progress" : item[0].toUpperCase() + item.slice(1)}</option>)}</select></label>
                <label className={labelClass}>Priority<select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className={fieldClass}><option value="all">All priorities</option>{["urgent", "high", "normal", "low"].map((item) => <option key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</option>)}</select></label>
                <label className={labelClass}>Conversation<select value={conversationFilter} onChange={(e) => setConversationFilter(e.target.value as ConversationState)} className={fieldClass}><option value="all">All conversations</option><option value="none">No conversation started</option><option value="waiting">Waiting for officer reply</option><option value="replied">Officer has replied</option></select></label>
                <div className="grid grid-cols-2 gap-2">
                  <label className={labelClass}>From date<input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={fieldClass} /></label>
                  <label className={labelClass}>To date<input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={fieldClass} /></label>
                </div>
              </div>
            </section>

            <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_5px_rgba(23,44,70,0.025)]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 md:px-5">
                <div><h3 className="text-sm font-medium text-[#172C46]">Support request history</h3><p className="mt-0.5 text-[11px] text-slate-500">{filteredTickets.length} matching tickets{unreadConversationData ? " · Some conversation states could not be checked" : ""}</p></div>
                <button type="button" onClick={() => void loadTickets()} className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50">Refresh list</button>
              </div>
            <div className="max-h-[760px] overflow-y-auto divide-y divide-slate-100">
              {loading ? <p className="p-8 text-sm text-slate-500">Loading support requests…</p> : filteredTickets.length === 0 ? <div className="p-10 text-center"><p className="text-sm font-semibold text-[#172C46]">No matching requests</p><p className="mt-1 text-xs text-slate-500">Try changing or clearing your filters.</p></div> : filteredTickets.map((ticket) => (
                <article key={ticket.id} className={`px-5 py-4 transition ${selected?.id === ticket.id ? "bg-[#F4F8FD]" : "hover:bg-slate-50/70"}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0"><p className="text-[11px] text-slate-400">Ticket #{ticket.id} · {ticket.department}</p><h4 className="mt-1 font-semibold text-[#172C46]">{ticket.subject}</h4></div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusStyle(ticket.status)}`}>{ticket.status}</span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm leading-5 text-slate-600">{ticket.description}</p>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span>Priority: {ticket.priority} · Created {new Date(ticket.createdAt).toLocaleDateString("en-IN")}</span>
                    <span className="font-medium text-slate-500">{conversationLabel(ticket)}</span>
                  </div>
                  <button type="button" onClick={() => void openConversation(ticket)} className="mt-3 rounded-md border border-[#D7E2EF] bg-white px-3 py-1.5 text-xs font-semibold text-[#315F91] hover:bg-[#EFF5FB]">{selected?.id === ticket.id ? "Refresh conversation" : "Show conversation"} <span aria-hidden="true">→</span></button>
                </article>
              ))}
            </div>

            </section>
          </div>

          {selected && (
            <aside className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm xl:sticky xl:top-5">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div className="min-w-0"><p className="text-[11px] text-slate-400">Ticket #{selected.id} · {selected.department}</p><h3 className="mt-1 font-semibold text-[#172C46]">{selected.subject}</h3><p className="mt-1 text-xs text-slate-500">Created {new Date(selected.createdAt).toLocaleString("en-IN")}</p></div>
                <button type="button" onClick={() => setSelected(null)} aria-label="Close conversation" className="rounded-md border border-slate-200 px-2 py-1 text-sm text-slate-500 hover:bg-slate-50">×</button>
              </div>
              <div className="max-h-[560px] min-h-[300px] space-y-3 overflow-y-auto bg-[#F7F9FC] p-4">
                {conversationLoading ? <p className="py-12 text-center text-sm text-slate-500">Loading conversation…</p> : messages.length === 0 ? <div className="px-3 py-12 text-center"><p className="text-sm font-semibold text-[#172C46]">No conversation yet</p><p className="mt-1 text-xs text-slate-500">Send a message to start the conversation with our support team.</p></div> : messages.map((item) => {
                  const fromCustomer = item.senderRole.toLowerCase() === "customer";
                  return <div key={item.id} className={`flex ${fromCustomer ? "justify-end" : "justify-start"}`}><div className={`max-w-[90%] rounded-xl px-3.5 py-3 ${fromCustomer ? "bg-[#172C46] text-white" : "border border-slate-200 bg-white text-[#26384e]"}`}><p className="mb-1 text-[11px] font-semibold opacity-70">{fromCustomer ? "You" : "Support officer"}</p>{item.message && <p className="whitespace-pre-wrap break-words text-sm leading-5">{item.message}</p>}{item.attachments?.length ? <div className="mt-2 space-y-1">{item.attachments.map(attachment => <button key={attachment.id} type="button" onClick={() => void openAttachment(item.id, attachment.id, attachment.fileName)} className="block max-w-full truncate text-left text-xs font-semibold underline underline-offset-2">{attachment.fileName} · {Math.max(1, Math.round(attachment.sizeBytes / 1024))} KB</button>)}</div> : null}<p className="mt-2 text-right text-[10px] opacity-60">{new Date(item.sentAt).toLocaleString("en-IN")}</p></div></div>;
                })}
              </div>
              {selected.status.toLowerCase() === "closed" ? <p className="border-t border-slate-100 px-5 py-4 text-xs text-slate-500">This ticket is closed. You cannot send further messages.</p> : <form onSubmit={sendMessage} className="border-t border-slate-100 p-4"><label className={labelClass}>Reply to support</label><textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={3000} rows={3} placeholder="Write your message…" className={fieldClass} /><div className="mt-3"><label className={labelClass}>Attach files (up to 3, 10 MB each)<input type="file" multiple accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.doc,.docx" onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length > 3) { setError("You can attach up to 3 files per message."); return; } if (files.some(file => file.size > 10 * 1024 * 1024)) { setError("Each attachment must be 10 MB or smaller."); return; } setError(""); setSelectedFiles(files); }} className="mt-1 block w-full text-xs text-slate-500 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-slate-700" /></label>{selectedFiles.length > 0 && <ul className="mt-2 space-y-1">{selectedFiles.map((file,index)=><li key={file.name + index} className="flex items-center justify-between gap-2 text-xs text-slate-600"><span className="truncate">{file.name}</span><button type="button" onClick={()=>setSelectedFiles(current=>current.filter((_,i)=>i!==index))} className="text-red-600">Remove</button></li>)}</ul>}</div><div className="mt-3 flex justify-end"><button type="submit" disabled={sending || (!draft.trim() && selectedFiles.length===0)} className="rounded-lg bg-[#172C46] px-4 py-2 text-xs font-semibold text-white hover:bg-[#243F60] disabled:opacity-50">{sending ? "Sending…" : "Send message"}</button></div></form>}
            </aside>
          )}
        </div>
      )}
    </CustomerShell>
  );
}
