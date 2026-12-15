"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { bankingApi } from "@/lib/api";
import type { AdminAccount } from "@/types/banking";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";

const control = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#6B8E80]";

export default function AdminsDirectoryPage() {
  const [admins,setAdmins] = useState<AdminAccount[]>([]);
  const [search,setSearch] = useState("");
  const [status,setStatus] = useState("All");
  const [fromDate,setFromDate] = useState("");
  const [toDate,setToDate] = useState("");
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  const authorized = useAdminAuth();

  useEffect(()=>{
    if(!authorized) return;
    let active=true;
    bankingApi.getAdminAdmins().then(items=>{if(active)setAdmins(items);})
      .catch(err=>{if(active)setError(err instanceof Error?err.message:"Unable to load admin accounts.");})
      .finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[authorized]);

  const visible=useMemo(()=>admins.filter(item=>{
    const query=search.trim().toLowerCase();
    const created=new Date(item.createdAt).toISOString().slice(0,10);
    return (!query||[item.fullName,item.email,String(item.id)].some(value=>value.toLowerCase().includes(query))) &&
      (status==="All"||(status==="Active"?item.isActive:!item.isActive)) &&
      (!fromDate||created>=fromDate)&&(!toDate||created<=toDate);
  }),[admins,search,status,fromDate,toDate]);

  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><Link href="/admin/accounts" className="text-xs font-semibold text-[#456B58] hover:underline">← Accounts</Link><h1 className="mt-2 text-3xl font-semibold text-[#172C46]">Admin directory</h1><p className="mt-1 text-sm text-slate-500">Review administrator accounts and their access status.</p></div><span className="rounded-full bg-white px-3 py-1.5 text-xs text-slate-600 shadow-sm">{visible.length} of {admins.length} admins</span></div>
    {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="grid gap-3 border-b border-slate-100 bg-[#FBFCFB] p-4 sm:grid-cols-2 xl:grid-cols-4">
        <input aria-label="Search admins" placeholder="Search name, email or ID" value={search} onChange={e=>setSearch(e.target.value)} className={control}/>
        <select aria-label="Filter admin status" value={status} onChange={e=>setStatus(e.target.value)} className={control}><option>All</option><option>Active</option><option>Deactivated</option></select>
        <label className="text-[11px] font-medium text-slate-500">Created from<input aria-label="Created from" type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)} className={control}/></label>
        <label className="text-[11px] font-medium text-slate-500">Created to<input aria-label="Created to" type="date" value={toDate} onChange={e=>setToDate(e.target.value)} className={control}/></label>
      </div>
      {loading?<p className="p-8 text-sm text-slate-500">Loading administrators…</p>:!visible.length?<p className="p-10 text-center text-sm text-slate-500">No administrators match these filters.</p>:
      <div className="divide-y divide-slate-100">{visible.map(item=><details key={item.id} className="group px-4 py-3.5 sm:px-5"><summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3"><span className="min-w-0"><span className="flex flex-wrap items-center gap-2"><span className="font-semibold text-[#172C46]">{item.fullName}</span><span className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${item.isActive?"bg-emerald-50 text-emerald-700":"bg-slate-100 text-slate-600"}`}>{item.isActive?"Active":"Deactivated"}</span></span><span className="mt-1 block truncate text-xs text-slate-500">{item.email}</span></span><span className="text-xs font-medium text-[#456B58]">Details ▾</span></summary><div className="mt-3 grid gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 sm:grid-cols-3"><p>Account ID: #{item.id}</p><p>Created: {new Date(item.createdAt).toLocaleString("en-IN")}</p><p>Role: Administrator</p></div></details>)}</div>}
    </section>
  </div>;
}