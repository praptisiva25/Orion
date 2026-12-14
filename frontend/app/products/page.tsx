"use client";
import { useEffect, useMemo, useState } from "react";
import CustomerShell from "@/components/customer/CustomerShell";
import { bankingApi } from "@/lib/api";
import type { BankingProduct } from "@/types/banking";
const field="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-normal text-[#34465D] outline-none focus:border-[#7395BC] focus:ring-2 focus:ring-[#DCE8F5]";
const label="block text-[11px] font-medium text-slate-600";
export default function ProductsPage(){
 const [products,setProducts]=useState<BankingProduct[]>([]);
 const [loading,setLoading]=useState(true);
 const [selected,setSelected]=useState<BankingProduct|null>(null);
 const [amount,setAmount]=useState("");
 const [remarks,setRemarks]=useState("");
 const [submitting,setSubmitting]=useState(false);
 const [message,setMessage]=useState("");
 const [error,setError]=useState("");
 const [search,setSearch]=useState("");
 const [category,setCategory]=useState("all");
 const [rate,setRate]=useState("all");
 const [sort,setSort]=useState("featured");
 useEffect(()=>{bankingApi.getProducts().then(setProducts).catch(err=>setError(err.message||"Unable to load products.")).finally(()=>setLoading(false));},[]);
 const categories=useMemo(()=>Array.from(new Set(products.map(p=>p.category).filter(Boolean)),),[products]);
 const filtered=useMemo(()=>products.filter(p=>{
  const q=search.trim().toLowerCase();
  return (!q||[p.name,p.category,p.description].some(v=>v.toLowerCase().includes(q)))&&(category==="all"||p.category===category)&&(rate==="all"||(rate==="under5"&&p.interestRate<5)||(rate==="5to10"&&p.interestRate>=5&&p.interestRate<=10)||(rate==="over10"&&p.interestRate>10));
 }).sort((a,b)=>sort==="rateAsc"?a.interestRate-b.interestRate:sort==="rateDesc"?b.interestRate-a.interestRate:sort==="amountAsc"?a.minimumAmount-b.minimumAmount: a.id-b.id),[products,search,category,rate,sort]);
 async function submitApplication(e:React.FormEvent){
  e.preventDefault();if(!selected)return;setSubmitting(true);setError("");setMessage("");
  try{await bankingApi.createApplication({bankingProductId:selected.id,requestedAmount:Number(amount),remarks});setMessage(`Your application for ${selected.name} was submitted.`);setSelected(null);setAmount("");setRemarks("");}
  catch(err){setError(err instanceof Error?err.message:"Application failed.");}finally{setSubmitting(false);}
 }
 return <CustomerShell title="Banking Products" subtitle="Explore products designed around your financial needs.">
  {message&&<p className="mb-4 rounded-lg border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{message}</p>}
  {error&&<p role="alert" className="mb-4 rounded-lg border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
  <section className="mb-5 rounded-xl border border-slate-200 bg-[#F7F9FC] p-3.5 shadow-none">
   <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-semibold text-[#172C46]">Find a banking product</h2><p className="mt-0.5 text-xs text-slate-500">{filtered.length} products available</p></div><button type="button" onClick={()=>{setSearch("");setCategory("all");setRate("all");setSort("featured");}} className="text-xs font-semibold text-[#315F91] hover:underline">Clear filters</button></div>
   <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
    <label className={label+" xl:col-span-2"}>Search products<input value={search} onChange={e=>setSearch(e.target.value)} className={field+" mt-1"} placeholder="Search by product name or features"/></label>
    <label className={label}>Product category<select value={category} onChange={e=>setCategory(e.target.value)} className={field+" mt-1.5"}><option value="all">All categories</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
    <label className={label}>Interest rate<select value={rate} onChange={e=>setRate(e.target.value)} className={field+" mt-1.5"}><option value="all">Any interest rate</option><option value="under5">Below 5%</option><option value="5to10">5% – 10%</option><option value="over10">Above 10%</option></select></label>
   </div>
   <div className="mt-3 flex justify-end"><label className="flex items-center gap-2 text-xs text-slate-500">Sort by<select value={sort} onChange={e=>setSort(e.target.value)} className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px]"><option value="featured">Default</option><option value="rateAsc">Interest: low to high</option><option value="rateDesc">Interest: high to low</option><option value="amountAsc">Minimum amount: low to high</option></select></label></div>
  </section>
  {loading?<p className="text-sm text-slate-500">Loading products…</p>:filtered.length===0?<div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">No products match your filters. Try a different search or category.</div>:<div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">{filtered.map(product=><article key={product.id} className="flex h-full flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
   <div className="flex items-center justify-between gap-2"><span className="rounded-full bg-[#EAF1F8] px-2.5 py-1 text-[11px] font-semibold text-[#315F91]">{product.category}</span><span className="text-[10px] font-medium tracking-wider text-slate-400">ORION BANK</span></div>
   <h3 className="mt-3 text-[15px] font-medium text-[#203750]">{product.name}</h3><p className="mt-1.5 min-h-10 text-xs leading-5 text-slate-500">{product.description}</p>
   <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3"><div><p className="text-[11px] text-slate-400">Interest rate</p><p className="mt-1 text-base font-semibold text-[#172C46]">{product.interestRate}%</p></div><div><p className="text-[11px] text-slate-400">Minimum amount</p><p className="mt-1 text-base font-semibold text-[#172C46]">₹{product.minimumAmount.toLocaleString("en-IN")}</p></div></div>
   <button onClick={()=>{setSelected(product);setAmount(String(product.minimumAmount));setError("");setMessage("");}} className="mt-4 w-full rounded-lg bg-[#172C46] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#243F60]">Apply now</button>
  </article>)}</div>}
  {selected&&<div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"><form onSubmit={submitApplication} className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
   <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Product application</p><h2 className="mt-1 text-lg font-semibold text-[#172C46]">{selected.name}</h2><p className="mt-1 text-xs text-slate-500">Enter your requested amount and any additional details.</p></div><button type="button" onClick={()=>setSelected(null)} aria-label="Close" className="rounded-md border border-slate-200 px-2 py-1 text-slate-500">×</button></div>
   <label className={label+" mt-5"}>Requested amount (₹)<input type="number" min={selected.minimumAmount} value={amount} onChange={e=>setAmount(e.target.value)} required className={field+" mt-1.5"}/></label>
   <label className={label+" mt-4"}>Remarks (optional)<textarea value={remarks} onChange={e=>setRemarks(e.target.value)} rows={3} maxLength={1000} className={field+" mt-1.5"}/></label>
   {error&&<p className="mt-3 text-xs text-red-600">{error}</p>}
   <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={()=>setSelected(null)} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm text-slate-600">Cancel</button><button disabled={submitting} className="rounded-lg bg-[#172C46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{submitting?"Submitting…":"Submit application"}</button></div>
  </form></div>}
 </CustomerShell>;
}
