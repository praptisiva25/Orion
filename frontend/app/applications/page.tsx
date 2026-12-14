"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import CustomerShell from "@/components/customer/CustomerShell";
import { bankingApi } from "@/lib/api";
import type { Application } from "@/types/banking";
const field = "w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-normal text-[#34465D] outline-none focus:border-[#7395BC] focus:ring-2 focus:ring-[#DCE8F5]";
const label = "block text-[11px] font-medium text-slate-600";
function StatusBadge({ status }: { status: string }) {
 const styles: Record<string,string> = {pending:"bg-amber-50 text-amber-700",approved:"bg-emerald-50 text-emerald-700",rejected:"bg-red-50 text-red-700","in review":"bg-blue-50 text-blue-700",inprogress:"bg-blue-50 text-blue-700","in progress":"bg-blue-50 text-blue-700"};
 return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${styles[status.toLowerCase()]??"bg-slate-100 text-slate-600"}`}>{status}</span>;
}
export default function ApplicationsPage() {
 const [applications,setApplications]=useState<Application[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [search,setSearch]=useState("");
 const [status,setStatus]=useState("all");
 const [fromDate,setFromDate]=useState("");
 const [toDate,setToDate]=useState("");
 const [sort,setSort]=useState("newest");
 useEffect(()=>{bankingApi.getApplications().then(setApplications).catch(err=>setError(err.message||"Unable to load applications.")).finally(()=>setLoading(false));},[]);
 const filtered=useMemo(()=>applications.filter(item=>{
  const q=search.toLowerCase().trim(), date=new Date(item.appliedAt).toISOString().slice(0,10);
  return (!q||[item.product,item.remarks??"",item.reviewReason??"",String(item.id)].some(v=>v.toLowerCase().includes(q)))&&(status==="all"||item.status.toLowerCase()===status)&&(!fromDate||date>=fromDate)&&(!toDate||date<=toDate);
 }).sort((a,b)=>sort==="oldest"?new Date(a.appliedAt).getTime()-new Date(b.appliedAt).getTime():new Date(b.appliedAt).getTime()-new Date(a.appliedAt).getTime()),[applications,search,status,fromDate,toDate,sort]);
 return <CustomerShell title="My Applications" subtitle="Track the progress and review outcomes of your banking applications.">
 {error&&<p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
 <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
  <div className="border-b border-slate-200 bg-[#F7F9FC] px-4 py-3.5 md:px-5">
   <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold text-[#172C46]">Application history</h2><p className="mt-1 text-xs text-slate-500">{filtered.length} of {applications.length} applications</p></div><Link href="/products" className="rounded-lg bg-[#172C46] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#243F60]">Browse products</Link></div>
   <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
    <label className={label+" lg:col-span-2"}>Search applications<input value={search} onChange={e=>setSearch(e.target.value)} className={field+" mt-1"} placeholder="Product, remarks or application ID"/></label>
    <label className={label}>Status<select value={status} onChange={e=>setStatus(e.target.value)} className={field+" mt-1.5"}><option value="all">All statuses</option><option value="pending">Pending</option><option value="in review">In review</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></label>
    <label className={label}>Applied from<input type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)} className={field+" mt-1.5"}/></label>
    <label className={label}>Applied to<input type="date" value={toDate} onChange={e=>setToDate(e.target.value)} className={field+" mt-1.5"}/></label>
   </div>
   <div className="mt-2.5 flex flex-wrap justify-end gap-3"><label className="flex items-center gap-2 text-xs text-slate-500">Sort by<select value={sort} onChange={e=>setSort(e.target.value)} className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px]"><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></label><button type="button" onClick={()=>{setSearch("");setStatus("all");setFromDate("");setToDate("");setSort("newest");}} className="text-xs font-semibold text-[#315F91] hover:underline">Clear filters</button></div>
  </div>
  {loading?<p className="p-8 text-sm text-slate-500">Loading applications…</p>:filtered.length===0?<p className="p-10 text-center text-sm text-slate-500">No applications match your filters.</p>:<div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-[#F6F8FB] text-[11px] uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Product</th><th className="px-5 py-3">Requested amount</th><th className="px-5 py-3">Applied on</th><th className="px-5 py-3">Status</th><th className="px-5 py-3">Remarks / review reason</th></tr></thead><tbody>{filtered.map(item=><tr key={item.id} className="border-t border-slate-100 align-top hover:bg-slate-50/60"><td className="px-5 py-4 font-semibold text-[#172C46]">{item.product}<p className="mt-1 text-[11px] font-normal text-slate-400">Application #{item.id}</p></td><td className="whitespace-nowrap px-5 py-4 text-slate-600">₹{item.requestedAmount.toLocaleString("en-IN")}</td><td className="whitespace-nowrap px-5 py-4 text-slate-600">{new Date(item.appliedAt).toLocaleDateString("en-IN")}</td><td className="px-5 py-4"><StatusBadge status={item.status}/></td><td className="max-w-64 px-5 py-4 text-xs leading-5 text-slate-500"><p>{item.remarks||"—"}</p>{item.status.toLowerCase()==="rejected"&&item.reviewReason&&<p className="mt-1 text-red-700">Review reason: {item.reviewReason}</p>}</td></tr>)}</tbody></table></div>}
 </section></CustomerShell>;
}
