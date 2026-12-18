"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { bankingApi } from "@/lib/api";
import type { AdminOfficer } from "@/types/banking";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";

const departments = ["Cards & Payments", "Accounts & Transfers", "Loans & Credit", "Digital Banking", "KYC & Profile", "General Support"];
const control = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#6B8E80]";

export default function OfficersDirectoryPage() {
  const [officers, setOfficers] = useState<AdminOfficer[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All");
  const [department, setDepartment] = useState("All");
  const [drafts, setDrafts] = useState<Record<number, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const authorized = useAdminAuth();

  useEffect(() => {
    function closeOtherMenus(event: PointerEvent) {
      const target = event.target;
      const clickedDetails = target instanceof Element ? target.closest("details") : null;
      document.querySelectorAll<HTMLDetailsElement>("details[open]").forEach(menu => {
        if (menu !== clickedDetails) menu.removeAttribute("open");
      });
    }
    document.addEventListener("pointerdown", closeOtherMenus);
    return () => document.removeEventListener("pointerdown", closeOtherMenus);
  }, []);

  async function load() { setOfficers(await bankingApi.getAdminOfficers()); }
  useEffect(() => {
    if (!authorized) return;
    let active = true;
    bankingApi.getAdminOfficers().then(items => { if(active) setOfficers(items); })
      .catch(err => { if(active) setError(err instanceof Error ? err.message : "Unable to load officers."); })
      .finally(() => { if(active) setLoading(false); });
    return () => { active = false; };
  }, [authorized]);

  const visible = useMemo(() => officers.filter(item => {
    const query = search.trim().toLowerCase();
    return (!query || [item.fullName,item.email,String(item.id),...item.departments].some(value=>value.toLowerCase().includes(query))) &&
      (status==="All" || (status==="Active" ? item.isActive : !item.isActive)) &&
      (department==="All" || item.departments.includes(department));
  }),[officers,search,status,department]);

  async function toggle(item: AdminOfficer) {
    setBusyId(item.id); setError(""); setNotice("");
    try { await bankingApi.setAdminOfficerStatus(item.id,!item.isActive); setNotice(`${item.fullName} was ${item.isActive?"deactivated":"activated"}.`); await load(); }
    catch(err) { setError(err instanceof Error ? err.message : "Unable to update officer status."); }
    finally { setBusyId(null); }
  }

  async function saveDepartments(item: AdminOfficer) {
    const selected = drafts[item.id] ?? item.departments;
    if (!selected.length) { setError("An officer must belong to at least one department."); return; }
    setBusyId(item.id); setError(""); setNotice("");
    try {
      await bankingApi.updateAdminOfficerDepartments(item.id,selected);
      setNotice(`Departments updated for ${item.fullName}.`);
      setDrafts(current=>{const next={...current};delete next[item.id];return next;});
      await load();
    } catch(err) { setError(err instanceof Error ? err.message : "Unable to update departments."); }
    finally { setBusyId(null); }
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><Link href="/admin/accounts" className="text-xs font-semibold text-[#456B58] hover:underline">← Accounts</Link><h1 className="mt-2 text-3xl font-semibold text-[#172C46]">Officer directory</h1><p className="mt-1 text-sm text-slate-500">Search, filter and manage officer access.</p></div><span className="rounded-full bg-white px-3 py-1.5 text-xs text-slate-600 shadow-sm">{visible.length} of {officers.length} officers</span></div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="grid gap-3 border-b border-slate-100 bg-[#FBFCFB] p-4 md:grid-cols-3">
        <input aria-label="Search officers" placeholder="Search name, email, ID or department" value={search} onChange={e=>setSearch(e.target.value)} className={control}/>
        <select aria-label="Filter officer status" value={status} onChange={e=>setStatus(e.target.value)} className={control}><option>All</option><option>Active</option><option>Deactivated</option></select>
        <select aria-label="Filter officer department" value={department} onChange={e=>setDepartment(e.target.value)} className={control}><option value="All">All departments</option>{departments.map(item=><option key={item}>{item}</option>)}</select>
      </div>
      {loading ? <p className="p-8 text-sm text-slate-500">Loading officers…</p> : !visible.length ? <p className="p-10 text-center text-sm text-slate-500">No officers match these filters.</p> :
      <div className="divide-y divide-slate-100">{visible.map(item=><article key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-[#172C46]">{item.fullName}</p><span className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${item.isActive?"bg-emerald-50 text-emerald-700":"bg-slate-100 text-slate-600"}`}>{item.isActive?"Active":"Deactivated"}</span></div><p className="mt-1 truncate text-xs text-slate-500">{item.email} · #{item.id} · Joined {new Date(item.createdAt).toLocaleDateString("en-IN")}</p><div className="mt-2 flex flex-wrap gap-1">{item.departments.map(value=><span key={value} className="rounded-md bg-slate-50 px-2 py-1 text-[10px] text-slate-600">{value}</span>)}</div></div>
        <div className="flex items-center gap-2"><details className="relative"><summary className="cursor-pointer list-none rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">Manage ▾</summary><div className="absolute right-0 z-20 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-4 shadow-xl"><p className="mb-3 text-xs font-semibold text-[#172C46]">Department access</p><div className="space-y-2">{departments.map(value=><label key={value} className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={(drafts[item.id]??item.departments).includes(value)} onChange={e=>setDrafts(current=>({...current,[item.id]:e.target.checked?[...(current[item.id]??item.departments),value]:(current[item.id]??item.departments).filter(v=>v!==value)}))}/>{value}</label>)}</div><button type="button" disabled={busyId===item.id || !(drafts[item.id]?.length)} onClick={()=>void saveDepartments(item)} className="mt-3 w-full rounded-lg bg-[#172C46] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Save departments</button></div></details><button type="button" disabled={busyId===item.id} onClick={()=>void toggle(item)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-[#456B58] disabled:opacity-40">{busyId===item.id?"Saving…":item.isActive?"Deactivate":"Activate"}</button></div>
      </article>)}</div>}
    </section>
  </div>;
}