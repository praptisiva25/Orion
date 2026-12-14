"use client";
import { useEffect, useState } from "react";
import CustomerShell from "@/components/customer/CustomerShell";
import { bankingApi, ApiError } from "@/lib/api";
import type { CustomerProfile } from "@/types/banking";
const field="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2.5 text-[13px] font-normal text-[#34465D] outline-none transition focus:border-[#7395BC] focus:ring-2 focus:ring-[#DCE8F5]";
const label="block text-xs font-medium text-slate-600";
export default function ProfilePage(){
 const [profile,setProfile]=useState<CustomerProfile|null>(null);
 const [form,setForm]=useState({phoneNumber:"",address:"",city:"",state:"",postalCode:"",dateOfBirth:""});
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
 useEffect(()=>{bankingApi.getProfile().then(data=>{setProfile(data);setForm({phoneNumber:data.phoneNumber??"",address:data.address??"",city:data.city??"",state:data.state??"",postalCode:data.postalCode??"",dateOfBirth:data.dateOfBirth?.slice(0,10)??""});}).catch(err=>{if(!(err instanceof ApiError&&err.status===404))setError(err.message||"Unable to load profile.");}).finally(()=>setLoading(false));},[]);
 function updateField(name:string,value:string){setForm(previous=>({...previous,[name]:value}));}
 async function handleSubmit(e:React.FormEvent){e.preventDefault();setSaving(true);setMessage("");setError("");try{const result=await bankingApi.updateProfile({...form,dateOfBirth:form.dateOfBirth||null});setProfile(result.profile);setMessage("Your profile has been updated successfully.");}catch(err){setError(err instanceof Error?err.message:"Update failed.");}finally{setSaving(false);}}
 return <CustomerShell title="My Profile" subtitle="Manage your personal details and contact information.">
 {loading?<p className="text-sm text-slate-500">Loading profile…</p>:<form onSubmit={handleSubmit} className="mx-auto max-w-4xl rounded-xl border border-slate-200 bg-white p-5 shadow-[0_2px_12px_rgba(23,44,70,0.04)] md:p-7">
  <div className="mb-5 border-b border-slate-100 pb-4"><div className="flex items-center gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#EAF1F8] text-base font-medium text-[#294C73]">{profile?.fullName?.charAt(0).toUpperCase()??"U"}</div><div><h2 className="font-medium text-[#172C46]">{profile?.fullName||"Your profile"}</h2><p className="mt-0.5 text-xs text-slate-500">Customer account details</p></div></div></div>
  <section><h3 className="text-sm font-medium text-[#172C46]">Personal information</h3><p className="mt-1 text-xs text-slate-500">These details are linked to your registered account.</p><div className="mt-4 grid gap-4 sm:grid-cols-2">
   <label className={label}>Full name<input value={profile?.fullName??""} readOnly className={field+" bg-slate-50 text-slate-500"}/></label>
   <label className={label}>Email address<input type="email" value={profile?.email??""} readOnly className={field+" bg-slate-50 text-slate-500"}/></label>
   <label className={label}>Phone number<input type="tel" value={form.phoneNumber} onChange={e=>updateField("phoneNumber",e.target.value)} className={field} required placeholder="Enter phone number"/></label>
   <label className={label}>Date of birth<input type="date" value={form.dateOfBirth} onChange={e=>updateField("dateOfBirth",e.target.value)} className={field}/></label>
  </div></section>
  <section className="mt-6 border-t border-slate-100 pt-5"><h3 className="text-sm font-semibold text-[#172C46]">Residential address</h3><div className="mt-4 grid gap-4 sm:grid-cols-2">
   <label className={label+" sm:col-span-2"}>Street address<input value={form.address} onChange={e=>updateField("address",e.target.value)} className={field} required placeholder="House number, street and area"/></label>
   <label className={label}>City<input value={form.city} onChange={e=>updateField("city",e.target.value)} className={field} required placeholder="City"/></label>
   <label className={label}>State<input value={form.state} onChange={e=>updateField("state",e.target.value)} className={field} required placeholder="State"/></label>
   <label className={label}>Postal code<input inputMode="numeric" value={form.postalCode} onChange={e=>updateField("postalCode",e.target.value)} className={field} required placeholder="PIN code"/></label>
   <label className={label}>Country<input value="India" readOnly className={field+" bg-slate-50 text-slate-500"}/></label>
  </div></section>
  {message&&<p role="status" className="mt-5 rounded-lg bg-emerald-50 px-3 py-2.5 text-xs text-emerald-700">{message}</p>}
  {error&&<p role="alert" className="mt-5 rounded-lg bg-red-50 px-3 py-2.5 text-xs text-red-700">{error}</p>}
  <div className="mt-6 flex justify-end border-t border-slate-100 pt-4"><button disabled={saving} className="rounded-lg bg-[#172C46] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#243F60] disabled:opacity-50">{saving?"Saving…":"Save profile"}</button></div>
 </form>}
 </CustomerShell>;
}
