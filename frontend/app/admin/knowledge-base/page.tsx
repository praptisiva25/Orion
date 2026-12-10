"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { bankingApi } from "@/lib/api";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";

type Version = Record<string, unknown>;
type DocumentGroup = { document_id: string; versions: Version[] };
const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#172C46]";

export default function KnowledgeBasePage() {
  const authorized = useAdminAuth();
  const [documents, setDocuments] = useState<DocumentGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState({ document_id: "", title: "", issuing_organization: "", applicability: "", jurisdiction: "India", language: "en", version: "1.0", source_type: "illustrative_internal", canonical_url: "", publication_date: "", updated_date: "", effective_date: "", expiry_date: "", regulatory_status: "unknown", review_status: "draft", reviewer: "", approval_date: "", approval_scope: "", scenario_tags: "" });
  const fetchDocuments = useCallback(() => bankingApi.getKnowledgeBaseDocuments(), []);
  const load = useCallback(async () => { setLoading(true); try { setDocuments(await fetchDocuments()); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "Could not load documents."); } finally { setLoading(false); } }, [fetchDocuments]);
  useEffect(() => {
    if (!authorized) return;
    let active = true;
    void fetchDocuments()
      .then((result) => { if (active) { setDocuments(result); setError(""); } })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : "Could not load documents."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [authorized, fetchDocuments]);
  const change = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));

  async function upload(event: FormEvent) {
    event.preventDefault(); if (!file) { setError("Choose a PDF to upload."); return; }
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) { setError("Only PDF files are accepted."); return; }
    setBusy(true); setError(""); setNotice("");
    const nullable = (value: string) => value || null;
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    const content_hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const manifest = { ...form, canonical_url: nullable(form.canonical_url), publication_date: nullable(form.publication_date), updated_date: nullable(form.updated_date), effective_date: nullable(form.effective_date), expiry_date: nullable(form.expiry_date), reviewer: nullable(form.reviewer), approval_date: nullable(form.approval_date), approval_scope: nullable(form.approval_scope), content_hash, scenario_tags: form.scenario_tags.split(",").map((tag) => tag.trim()).filter(Boolean) };
    try { const result = await bankingApi.uploadKnowledgeBaseDocument(file, manifest); setNotice(`${result.message} ${result.chunk_count} chunks prepared; ${result.indexed_count} indexed (${result.review_status}).`); setFile(null); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Upload failed."); } finally { setBusy(false); }
  }

  async function remove(id: string) {
    if (!window.confirm(`Delete ${id} and all of its versions? This also removes its source files and indexed chunks.`)) return;
    setBusy(true); setError(""); setNotice(""); try { await bankingApi.deleteKnowledgeBaseDocument(id); setNotice(`Deleted ${id}.`); await load(); } catch (e) { setError(e instanceof Error ? e.message : "Deletion failed."); } finally { setBusy(false); }
  }

  const fields: Array<[keyof typeof form, string, string?]> = [["document_id","Document ID"],["title","Title"],["issuing_organization","Issuing organization"],["applicability","Applicability"],["jurisdiction","Jurisdiction"],["language","Language"],["version","Version"],["canonical_url","Canonical HTTPS URL"],["publication_date","Publication date","date"],["updated_date","Updated date","date"],["effective_date","Effective date","date"],["expiry_date","Expiry date","date"],["reviewer","Reviewer"],["approval_date","Approval date","date"],["approval_scope","Approval scope"],["scenario_tags","Scenario tags (comma separated)"]];
  return <div className="space-y-8">
    <div><p className="text-xs font-medium tracking-[0.16em] text-[#78917E]">ADMINISTRATION</p><h1 className="mt-2 text-3xl font-semibold text-[#172C46]">Knowledge Base</h1><p className="mt-2 text-sm text-slate-600">Manage source documents and reviewed knowledge versions.</p></div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
    <form onSubmit={upload} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><h2 className="text-lg font-semibold text-[#172C46]">Upload a document</h2><div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {fields.map(([key,label,type]) => <label key={key} className="space-y-1 text-sm text-slate-600"><span>{label}{["document_id","title","issuing_organization","applicability","jurisdiction","language","version"].includes(key) ? " *" : ""}</span><input className={input} type={type ?? "text"} required={["document_id","title","issuing_organization","applicability","jurisdiction","language","version"].includes(key)} value={form[key]} onChange={(e) => change(key,e.target.value)} /></label>)}
      <label className="space-y-1 text-sm text-slate-600"><span>Source type</span><select className={input} value={form.source_type} onChange={(e)=>change("source_type",e.target.value)}><option value="illustrative_internal">Internal</option><option value="official_public">Official public</option></select></label>
      <label className="space-y-1 text-sm text-slate-600"><span>Regulatory status</span><select className={input} value={form.regulatory_status} onChange={(e)=>change("regulatory_status",e.target.value)}>{["unknown","current","current_as_amended","superseded","withdrawn","not_applicable"].map(x=><option key={x}>{x}</option>)}</select></label>
      <label className="space-y-1 text-sm text-slate-600"><span>Review status</span><select className={input} value={form.review_status} onChange={(e)=>change("review_status",e.target.value)}>{["draft","in_review","approved","retired"].map(x=><option key={x}>{x}</option>)}</select></label>
      <label className="space-y-1 text-sm text-slate-600 sm:col-span-2"><span>PDF file *</span><input className={input} type="file" accept="application/pdf,.pdf" required onChange={(e)=>setFile(e.target.files?.[0] ?? null)} /></label>
    </div><button disabled={busy} className="mt-5 rounded-lg bg-[#172C46] px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50">{busy ? "Processing…" : "Upload document"}</button><p className="mt-3 text-xs text-slate-500">Approved sources require matching content hash, reviewer, and approval date. Uploading a new version requires a new version identifier.</p></form>
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold text-[#172C46]">Saved documents</h2><button onClick={()=>void load()} className="text-sm font-medium text-[#456B58]">Refresh</button></div>
      {loading ? <p className="py-8 text-sm text-slate-500">Loading documents…</p> : documents.length === 0 ? <p className="py-8 text-sm text-slate-500">No documents saved yet.</p> : <div className="mt-4 space-y-4">{documents.map((doc)=><article key={doc.document_id} className="rounded-xl border border-slate-200 p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-[#172C46]">{doc.document_id}</h3><p className="mt-1 text-xs text-slate-500">{doc.versions.length} version(s)</p></div><button disabled={busy} onClick={()=>void remove(doc.document_id)} className="rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-700 disabled:opacity-50">Delete all versions</button></div><div className="mt-3 divide-y divide-slate-100">{doc.versions.map((v)=><div key={String(v.version)} className="grid gap-1 py-3 text-sm sm:grid-cols-2"><p className="font-medium text-slate-800">{String(v.title)} · v{String(v.version)}</p><p className="text-slate-600">Review: {String(v.review_status)} · Chunks: {String(v.chunk_count ?? 0)}</p><p className="break-all text-xs text-slate-500 sm:col-span-2">SHA-256: {String(v.content_hash ?? "Not available")}</p></div>)}</div></article>)}</div>}
    </section>
  </div>;
}
