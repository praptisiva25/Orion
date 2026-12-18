"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { bankingApi } from "@/lib/api";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";

type Version = Record<string, unknown>;
type DocumentGroup = { document_id: string; versions: Version[] };
const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#172C46]";
const requiredFields = ["document_id", "title", "issuing_organization", "applicability", "jurisdiction", "language", "version"] as const;

export default function KnowledgeBasePage() {
  const authorized = useAdminAuth();
  const [documents, setDocuments] = useState<DocumentGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    document_id: "", title: "", issuing_organization: "", applicability: "",
    jurisdiction: "India", language: "en", version: "1.0", source_type: "illustrative_internal",
    canonical_url: "", publication_date: "", updated_date: "", effective_date: "", expiry_date: "",
    regulatory_status: "unknown", review_status: "draft", scenario_tags: "",
  });

  const load = useCallback(async () => {
    try { setDocuments(await bankingApi.getKnowledgeBaseDocuments()); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load knowledge-base documents. Please try again."); }
    finally { setLoading(false); }
  }, []);
  // Loading is asynchronous; this effect fetches data when admin authorization becomes available.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (authorized) void load(); }, [authorized, load]);
  const change = (key: keyof typeof form, value: string) => setForm(current => ({ ...current, [key]: value }));

  async function upload(event: FormEvent) {
    event.preventDefault();
    setError(""); setNotice("");
    if (!file) { setError("Choose a PDF before uploading."); return; }
    if (!file.name.toLowerCase().endsWith(".pdf") || (file.type && file.type !== "application/pdf")) { setError("This file does not look like a PDF. Choose a valid PDF and try again."); return; }
    if (file.size <= 0 || file.size > 25_000_000) { setError("Choose a PDF smaller than 25 MB."); return; }
    for (const key of requiredFields) {
      if (!form[key].trim()) { setError(`${key.replaceAll("_", " ")} is required.`); return; }
    }
    if (form.source_type === "official_public" && !form.canonical_url.startsWith("https://")) { setError("Official public documents must have a canonical HTTPS URL."); return; }
    if (form.effective_date && form.expiry_date && form.expiry_date < form.effective_date) { setError("Expiry date must be on or after the effective date."); return; }
    setBusy("upload");
    try {
      const nullable = (value: string) => value.trim() || null;
      const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      const content_hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      const manifest = {
        ...form, canonical_url: nullable(form.canonical_url), publication_date: nullable(form.publication_date),
        updated_date: nullable(form.updated_date), effective_date: nullable(form.effective_date),
        expiry_date: nullable(form.expiry_date), reviewer: null, approval_date: null, approval_scope: null,
        content_hash, scenario_tags: form.scenario_tags.split(",").map(tag => tag.trim()).filter(Boolean),
      };
      const result = await bankingApi.uploadKnowledgeBaseDocument(file, manifest);
      setNotice(`Uploaded ${result.document_id} (version ${result.document_version}). ${result.chunk_count} chunks prepared. This document is not searchable until an Admin approves it.`);
      setFile(null);
      setForm(current => ({ ...current, document_id: "", title: "", version: "1.0", scenario_tags: "" }));
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Upload failed. Please check the details and try again."); }
    finally { setBusy(""); }
  }

  async function approve(id: string, version: Version) {
    const versionName = String(version.version ?? "");
    const hash = String(version.content_hash ?? "");
    if (!/^[a-fA-F0-9]{64}$/.test(hash)) { setError("This version has no valid content hash and cannot be approved. Re-upload the PDF."); return; }
    if (!window.confirm(`Approve ${id} version ${versionName}? The PDF will be checked against its SHA-256 hash and added to the searchable knowledge index. Your signed-in Admin account name will be recorded as reviewer.`)) return;
    setBusy(`approve:${id}:${versionName}`); setError(""); setNotice("");
    try {
      const result = await bankingApi.approveKnowledgeBaseDocument(id, versionName, hash);
      setNotice(`${result.message} Reviewer: ${result.reviewer}. ${result.indexed_count} chunks indexed.`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Approval failed. No approval was recorded; please try again."); }
    finally { setBusy(""); }
  }

  async function remove(id: string) {
    if (!window.confirm(`Delete ${id} and every saved version? Its source PDFs, metadata and indexed chunks will be removed. This cannot be undone.`)) return;
    setBusy(`delete:${id}`); setError(""); setNotice("");
    try {
      const result = await bankingApi.deleteKnowledgeBaseDocument(id);
      setNotice(result.message || `Deleted ${id} and its indexed content.`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Deletion failed. The document has not been confirmed as deleted."); }
    finally { setBusy(""); }
  }

  const fields: Array<[keyof typeof form, string, string?]> = [
    ["document_id","Document ID"],["title","Title"],["issuing_organization","Issuing organization"],
    ["applicability","Applicability"],["jurisdiction","Jurisdiction"],["language","Language"],
    ["version","Version"],["canonical_url","Canonical HTTPS URL"],["publication_date","Publication date","date"],
    ["updated_date","Updated date","date"],["effective_date","Effective date","date"],["expiry_date","Expiry date","date"],
    ["scenario_tags","Scenario tags (comma separated)"],
  ];
  return <div className="space-y-8">
    <div><p className="text-xs font-medium tracking-[0.16em] text-[#78917E]">ADMINISTRATION</p><h1 className="mt-2 text-3xl font-semibold text-[#172C46]">Knowledge Base</h1><p className="mt-2 text-sm text-slate-600">Upload source PDFs, review each version, approve it for retrieval, or remove it from the knowledge base.</p></div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
    <form onSubmit={upload} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-[#172C46]">Upload a document</h2>
      <p className="mt-1 text-sm text-slate-500">Uploads are always saved as Draft. Approval is a separate, auditable action.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(([key,label,type]) => <label key={key} className="space-y-1 text-sm text-slate-600"><span>{label}{requiredFields.includes(key as typeof requiredFields[number]) ? " *" : ""}</span><input className={input} type={type ?? "text"} required={requiredFields.includes(key as typeof requiredFields[number])} value={form[key]} onChange={e => change(key,e.target.value)} /></label>)}
        <label className="space-y-1 text-sm text-slate-600"><span>Source type *</span><select className={input} value={form.source_type} onChange={e=>change("source_type",e.target.value)}><option value="illustrative_internal">Internal</option><option value="official_public">Official public</option></select></label>
        <label className="space-y-1 text-sm text-slate-600"><span>Regulatory status *</span><select className={input} value={form.regulatory_status} onChange={e=>change("regulatory_status",e.target.value)}>{["unknown","current","current_as_amended","superseded","withdrawn","not_applicable"].map(x=><option key={x} value={x}>{x.replaceAll("_"," ")}</option>)}</select></label>
        <label className="space-y-1 text-sm text-slate-600 sm:col-span-2"><span>PDF file * (max 25 MB)</span><input className={input} type="file" accept="application/pdf,.pdf" required onChange={e=>setFile(e.target.files?.[0] ?? null)} /></label>
      </div>
      <button disabled={!!busy} className="mt-5 rounded-lg bg-[#172C46] px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50">{busy === "upload" ? "Uploading…" : "Upload as draft"}</button>
    </form>
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold text-[#172C46]">Saved documents</h2><button disabled={!!busy} onClick={() => { setLoading(true); void load(); }} className="text-sm font-medium text-[#456B58] disabled:opacity-50">Refresh</button></div>
      {loading ? <p className="py-8 text-sm text-slate-500">Loading documents…</p> : documents.length === 0 ? <p className="py-8 text-sm text-slate-500">No documents saved yet. Upload a PDF to get started.</p> : <div className="mt-4 space-y-4">
        {documents.map(doc=><article key={doc.document_id} className="rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-[#172C46]">{doc.document_id}</h3><p className="mt-1 text-xs text-slate-500">{doc.versions.length} saved version(s)</p></div><button disabled={!!busy} onClick={()=>void remove(doc.document_id)} className="rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-700 disabled:opacity-50">{busy===`delete:${doc.document_id}` ? "Deleting…" : "Delete all versions"}</button></div>
          <div className="mt-3 divide-y divide-slate-100">{doc.versions.map(v=>{
            const status=String(v.review_status ?? "unknown"), versionName=String(v.version ?? "");
            const isBusy=busy===`approve:${doc.document_id}:${versionName}`;
            return <div key={versionName} className="grid gap-2 py-3 text-sm sm:grid-cols-[1fr_auto]">
              <div><p className="font-medium text-slate-800">{String(v.title ?? doc.document_id)} · v{versionName}</p><p className="mt-1 text-slate-600">Status: <span className="font-medium">{status.replaceAll("_"," ")}</span> · Indexed chunks: {String(v.chunk_count ?? 0)}</p><p className="mt-1 break-all text-xs text-slate-500">SHA-256: {String(v.content_hash ?? "Not available")}</p>{v.reviewer ? <p className="mt-1 text-xs text-slate-500">Reviewed by {String(v.reviewer)} on {String(v.approval_date ?? "")}</p> : null}</div>
              <div className="flex items-start">{status==="draft" || status==="in_review" ? <button disabled={!!busy} onClick={()=>void approve(doc.document_id,v)} className="rounded-lg bg-[#456B58] px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">{isBusy ? "Approving…" : "Approve & index"}</button> : status==="approved" ? <span className="rounded-lg bg-green-50 px-3 py-1.5 text-xs font-medium text-green-800">Approved</span> : <span className="text-xs text-slate-500">Not eligible for approval</span>}</div>
            </div>;
          })}</div>
        </article>)}
      </div>}
    </section>
  </div>;
}
