"use client";

import { useEffect, useMemo, useState } from "react";
import CustomerShell from "@/components/customer/CustomerShell";
import { bankingApi } from "@/lib/api";
import type { KycDocument } from "@/types/banking";

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-[#26384e] outline-none focus:border-[#5B83B5] focus:ring-2 focus:ring-blue-100";
const label = "block text-xs font-semibold text-slate-600";

export default function KycPage() {
  const [documents, setDocuments] = useState<KycDocument[]>([]);
  const [documentType, setDocumentType] = useState("PAN");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  async function loadDocuments() {
    const data = await bankingApi.getKycDocuments();
    setDocuments(data);
  }

  useEffect(() => {
    let active = true;
    bankingApi.getKycDocuments().then((data) => { if (active) setDocuments(data); })
      .catch((err) => { if (active) setError(err.message || "Unable to load documents."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) { setError("Please select a document."); return; }
    if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type)) { setError("Only PDF, JPG, JPEG and PNG files are accepted."); return; }
    if (file.size > 5 * 1024 * 1024) { setError("The file must be smaller than 5 MB."); return; }
    setUploading(true); setError(""); setMessage("");
    try {
      await bankingApi.uploadKyc(file, documentType);
      setMessage("Document uploaded successfully.");
      setFile(null);
      const input = document.getElementById("kyc-upload") as HTMLInputElement | null;
      if (input) input.value = "";
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally { setUploading(false); }
  }

  const filteredDocuments = useMemo(() => documents.filter((doc) => {
    const uploaded = new Date(doc.uploadedAt).toISOString().slice(0, 10);
    return (statusFilter === "all" || doc.status.toLowerCase() === statusFilter) &&
      (typeFilter === "all" || doc.documentType.toLowerCase() === typeFilter) &&
      (!fromDate || uploaded >= fromDate) && (!toDate || uploaded <= toDate);
  }), [documents, statusFilter, typeFilter, fromDate, toDate]);

  function statusStyle(status: string) {
    if (status.toLowerCase() === "verified") return "bg-emerald-50 text-emerald-700";
    if (status.toLowerCase() === "rejected") return "bg-red-50 text-red-700";
    return "bg-amber-50 text-amber-700";
  }

  return (
    <CustomerShell title="KYC Documents" subtitle="Submit identity documents and track their verification progress.">
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(320px,0.75fr)_minmax(0,1.5fr)]">
        <form onSubmit={handleUpload} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-5"><h2 className="font-semibold text-[#172C46]">Upload a document</h2><p className="mt-1 text-xs leading-5 text-slate-500">Submit a clear copy of your PAN or Aadhaar document.</p></div>
          <label className={label}>Document type</label>
          <select value={documentType} onChange={(e) => setDocumentType(e.target.value)} className={`${field} mt-1.5`}><option value="PAN">PAN Card</option><option value="Aadhaar">Aadhaar Card</option></select>
          <label className={`${label} mt-4`}>Choose file</label>
          <input id="kyc-upload" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="mt-1.5 w-full rounded-lg border border-slate-200 p-2.5 text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-[#EAF1F8] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#294C73]" />
          <p className="mt-2 text-[11px] text-slate-400">PDF, JPG or PNG · Maximum 5 MB</p>
          {file && <p className="mt-2 break-all text-xs text-slate-500">{file.name}</p>}
          {message && <p role="status" className="mt-4 text-xs text-emerald-700">{message}</p>}
          {error && <p role="alert" className="mt-4 text-xs text-red-600">{error}</p>}
          <button disabled={uploading} className="mt-5 rounded-lg bg-[#172C46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{uploading ? "Uploading…" : "Upload document"}</button>
        </form>

        <section className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold text-[#172C46]">Submitted documents</h2><p className="mt-1 text-xs text-slate-500">{filteredDocuments.length} of {documents.length} documents</p></div><span className="text-xs text-slate-400">Latest submissions first</span></div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <label className={label}>Verification status<select className={`${field} mt-1.5`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="all">All statuses</option><option value="pending">Pending</option><option value="verified">Verified</option><option value="rejected">Rejected</option></select></label>
              <label className={label}>Document type<select className={`${field} mt-1.5`} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}><option value="all">All documents</option><option value="pan">PAN Card</option><option value="aadhaar">Aadhaar Card</option></select></label>
              <label className={label}>Uploaded from<input className={`${field} mt-1.5`} type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></label>
              <label className={label}>Uploaded to<input className={`${field} mt-1.5`} type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></label>
            </div>
            <div className="mt-2 text-right"><button type="button" onClick={() => { setStatusFilter("all"); setTypeFilter("all"); setFromDate(""); setToDate(""); }} className="text-xs font-semibold text-[#315F91] hover:underline">Clear filters</button></div>
          </div>
          {loading ? <p className="p-6 text-sm text-slate-500">Loading documents…</p> : filteredDocuments.length === 0 ? <p className="p-10 text-center text-sm text-slate-500">No documents match these filters.</p> : (
            <div className="divide-y divide-slate-100">
              {filteredDocuments.map((doc) => (
                <article key={doc.id} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold text-[#172C46]">{doc.documentType}</h3><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusStyle(doc.status)}`}>{doc.status}</span></div><p className="mt-1 max-w-xl break-all text-xs text-slate-500">{doc.fileName}</p><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400"><span>Uploaded {new Date(doc.uploadedAt).toLocaleDateString("en-IN")}</span>{doc.reviewedAt && <span>Reviewed {new Date(doc.reviewedAt).toLocaleDateString("en-IN")}</span>}</div>{doc.status.toLowerCase() === "rejected" && doc.reviewReason && <p className="mt-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">Review reason: {doc.reviewReason}</p>}</div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </CustomerShell>
  );
}
