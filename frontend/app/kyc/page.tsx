"use client";

import { useEffect, useMemo, useState } from "react";
import CustomerShell from "@/components/customer/CustomerShell";
import { bankingApi } from "@/lib/api";
import type { KycDocument } from "@/types/banking";

const control = "w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] font-normal text-[#34465D] outline-none transition focus:border-[#7395BC] focus:ring-2 focus:ring-[#DCE8F5]";
const label = "block text-[11px] font-medium tracking-[0.01em] text-slate-600";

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
    setDocuments(await bankingApi.getKycDocuments());
  }

  useEffect(() => {
    let active = true;
    bankingApi.getKycDocuments()
      .then((data) => { if (active) setDocuments(data); })
      .catch((err) => { if (active) setError(err.message || "Unable to load documents."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function handleUpload(event: React.FormEvent) {
    event.preventDefault();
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
    if (status.toLowerCase() === "verified") return "border border-emerald-100 bg-emerald-50/70 text-emerald-700";
    if (status.toLowerCase() === "rejected") return "border border-rose-100 bg-rose-50/70 text-rose-700";
    return "border border-amber-100 bg-amber-50/70 text-amber-700";
  }

  function clearFilters() {
    setStatusFilter("all"); setTypeFilter("all"); setFromDate(""); setToDate("");
  }

  return (
    <CustomerShell title="KYC Documents" subtitle="Submit identity documents and track their verification progress.">
      <form onSubmit={handleUpload} className="mb-5 rounded-xl border border-[#DCE5EF] bg-gradient-to-r from-white via-white to-[#F4F8FD] p-4 shadow-[0_2px_10px_rgba(23,44,70,0.035)] md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6683A4]">Identity verification</p><h2 className="mt-1 text-[15px] font-medium text-[#1B304A]">Upload a document</h2><p className="mt-1 text-xs text-slate-500">Choose a clear PAN or Aadhaar copy. PDF, JPG or PNG · Maximum 5 MB.</p></div>
          <span className="rounded-full border border-[#DCE6F1] bg-white/80 px-2.5 py-1 text-[10px] font-medium text-[#557496]">Secure document upload</span>
        </div>
        <div className="mt-4 grid items-end gap-3 md:grid-cols-[190px_minmax(0,1fr)_auto]">
          <label className={label}>Document type<select value={documentType} onChange={(event) => setDocumentType(event.target.value)} className={control+" mt-1.5"}><option value="PAN">PAN Card</option><option value="Aadhaar">Aadhaar Card</option></select></label>
          <label className={label}>Choose file<input id="kyc-upload" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="mt-1.5 block w-full rounded-md border border-slate-200 bg-white px-2 py-[5px] text-xs font-normal text-slate-600 file:mr-3 file:rounded border-0 file:border-0 file:bg-[#EAF1F8] file:px-3 file:py-2 file:text-[11px] file:font-medium file:text-[#315F91]"/></label>
          <button disabled={uploading} className="rounded-md bg-[#1B3554] px-4 py-2.5 text-xs font-medium text-white shadow-sm transition hover:bg-[#29496D] disabled:opacity-50">{uploading ? "Uploading…" : "Upload document"}</button>
        </div>
        {file && <p className="mt-2 text-[11px] text-slate-500">Selected: {file.name}</p>}
        {message && <p role="status" className="mt-3 text-xs text-emerald-700">{message}</p>}
        {error && <p role="alert" className="mt-3 text-xs text-rose-700">{error}</p>}
      </form>

      <section className="mb-4 rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_5px_rgba(23,44,70,0.025)]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-medium text-[#1B304A]">Filter documents</h2><p className="mt-0.5 text-[11px] text-slate-500">Narrow your submissions by status, type or upload date.</p></div><button type="button" onClick={clearFilters} className="text-[11px] font-medium text-[#42688F] hover:text-[#1B3554]">Reset filters</button></div>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          <label className={label}>Verification status<select className={control+" mt-1"} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="pending">Pending</option><option value="verified">Verified</option><option value="rejected">Rejected</option></select></label>
          <label className={label}>Document type<select className={control+" mt-1"} value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="all">All documents</option><option value="pan">PAN Card</option><option value="aadhaar">Aadhaar Card</option></select></label>
          <label className={label}>Uploaded from<input className={control+" mt-1"} type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)}/></label>
          <label className={label}>Uploaded to<input className={control+" mt-1"} type="date" value={toDate} onChange={(event) => setToDate(event.target.value)}/></label>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_8px_rgba(23,44,70,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 md:px-5"><div><h2 className="text-sm font-medium text-[#1B304A]">Submitted documents</h2><p className="mt-0.5 text-[11px] text-slate-500">{filteredDocuments.length} of {documents.length} documents</p></div><span className="text-[10px] text-slate-400">Latest submissions first</span></div>
        {loading ? <p className="p-6 text-sm text-slate-500">Loading documents…</p> : filteredDocuments.length === 0 ? <div className="px-5 py-10 text-center"><p className="text-sm font-medium text-[#1B304A]">No documents found</p><p className="mt-1 text-xs text-slate-500">There are no submissions matching these filters.</p></div> : <div className="divide-y divide-slate-100">
          {filteredDocuments.map((doc) => <article key={doc.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 md:px-5">
            <div className="flex min-w-0 items-start gap-3"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2EAF3] bg-[#F4F8FC] text-[11px] font-semibold text-[#58789B]">ID</div><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="text-[13px] font-medium text-[#203750]">{doc.documentType}</h3><span className={"rounded-full px-2 py-0.5 text-[10px] font-medium "+statusStyle(doc.status)}>{doc.status}</span></div><p className="mt-1 max-w-xl break-all text-[11px] text-slate-500">{doc.fileName}</p><div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-400"><span>Uploaded {new Date(doc.uploadedAt).toLocaleDateString("en-IN")}</span>{doc.reviewedAt && <span>Reviewed {new Date(doc.reviewedAt).toLocaleDateString("en-IN")}</span>}</div>{doc.status.toLowerCase() === "rejected" && doc.reviewReason && <p className="mt-2 text-xs text-rose-700">Review reason: {doc.reviewReason}</p>}</div></div>
          </article>)}
        </div>}
      </section>
    </CustomerShell>
  );
}
