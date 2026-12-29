import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { EmailAuthProvider, GoogleAuthProvider, onAuthStateChanged, reauthenticateWithCredential, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signInWithPopup, signOut, updateProfile } from 'firebase/auth';
import { Activity, Archive, BarChart3, CalendarDays, Camera, Check, ChevronDown, ClipboardList, Download, Eye, EyeOff, FilePlus2, FileText, Filter, LayoutDashboard, LogOut, Menu, Package, Pencil, Phone, Plus, Search, Settings, ShieldCheck, Trash2, Wallet, WashingMachine, Wrench, X } from 'lucide-react';
import { auth, firebaseConfigured } from './firebase';
import { apiRequest, clearSession, connectRealtime, createSession } from './api';
import { BULK_RECORD_CONFIGS } from './bulkRecordConfig';
import { formatDate, localDateInputValue, subscribeToMinuteClock } from './dateUtils';
import { APPLIANCE_STATUSES, applianceAssignmentWarning, applianceStatus, applianceTimeline, applianceWorkflow, filterApplianceRecords, filterJobsByWorkDate, technicianAssignedJobs, technicianJobCounts, technicianKey, workingWeek } from './applianceUtils';
import { reportBreakdown, reportCsvRows, reportDateInRange, reportSheetRows, wardMovementShares } from './reportUtils';
import { decodeSerial, isTvItem, readModelFromFrame, scanLabel } from './labelOcr';
import { showSelectedTabBadge } from './tabBadge';
import { compareRecordNumbers } from './recordNumbers';
import './styles.css';

const reloadOnceForNewVersion = () => {
 if (sessionStorage.getItem('chunk-reload')) return false;
 sessionStorage.setItem('chunk-reload', '1');
 window.location.reload();
 return true;
};
window.addEventListener('vite:preloadError', event => { if (reloadOnceForNewVersion()) event.preventDefault(); });
const LazyBulkRecordTools = lazy(() => import('./BulkRecordTools')
 .then(module => { sessionStorage.removeItem('chunk-reload'); return { default: module.BulkRecordTools }; })
 .catch(error => { if (reloadOnceForNewVersion()) return new Promise(() => {}); throw error; }));
function BulkRecordTools(props) {
 return <Suspense fallback={<div className="bulk-tools-launch"><button type="button" className="secondary" disabled>Loading bulk tools…</button></div>}><LazyBulkRecordTools {...props}/></Suspense>;
}

const STATUSES = ['Pending', 'Ready', 'Waiting-Spare', 'Collected', 'Replaced with new'];
const READY_TYPES = ['Pending Collection', 'Collected'];
const nav = [
  { id:'dashboard', label:'Dashboard', icon:LayoutDashboard },
  { id:'new', label:'Register a record', icon:FilePlus2 },
  { id:'records', label:'All records', icon:ClipboardList },
  { id:'finance', label:'Finance', icon:Wallet },
  { id:'acTeam', label:'AC Team', icon:CalendarDays },
  { id:'appliances', label:'Home appliances', icon:Package },
  { id:'storeRepairs', label:'Store repairs', icon:Wrench },
  { id:'receiveNotes', label:'Delivery notes', icon:Archive },
  { id:'pendingCalls', label:'Pending calls', icon:Phone },
  { id:'reports', label:'Reports', icon:BarChart3 },
];
const pageRoutes = {
  dashboard:'/',
  new:'/register-a-record',
  records:'/records',
  finance:'/finance',
  acTeam:'/ac-team',
  appliances:'/home-appliances',
  storeRepairs:'/store-repairs',
  receiveNotes:'/delivery-notes',
  pendingCalls:'/pending-calls',
  reports:'/reports',
};
const pageFromPath = (pathname) => {
 const normalizedPath=pathname !== '/' ? pathname.replace(/\/+$/, '') : '/';
 return Object.entries(pageRoutes).find(([, route]) => route === normalizedPath)?.[0] || 'dashboard';
};
const today = () => new Date().toISOString().slice(0,10);
const currentTime = () => { const date=new Date(); return `${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`; };
const timeFromCreatedAt = (value) => { const date=new Date(value); return value&&!Number.isNaN(date.getTime())?date.toTimeString().slice(0,5):''; };
const fmt = (d) => formatDate(d);
const fmtAcDate = (value) => {
 if(!value)return '';
 const date=new Date(`${value}T00:00:00`);
 if(Number.isNaN(date.getTime()))return String(value);
 const months=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
 return `${String(date.getDate()).padStart(2,'0')}/${months[date.getMonth()]}/${date.getFullYear()}`;
};
const fmtTimestamp = (value) => { const date=new Date(value); return value&&!Number.isNaN(date.getTime())?`${formatDate(date)} ${date.toTimeString().slice(0,5)}`:'—'; };
const fmtKes = (value) => new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(value||0));
const isSameWeek = (date) => { if(!date) return false; const d=new Date(`${date}T00:00:00`), now=new Date(); const start=new Date(now); start.setHours(0,0,0,0); start.setDate(now.getDate()-((now.getDay()+6)%7)); const end=new Date(start); end.setDate(start.getDate()+7); return d>=start && d<end; };
const isSameMonth = (date) => date && date.slice(0,7)===today().slice(0,7);
const hasNoReceivedDate = (job) => job.dateReceivedNA || !String(job.date||'').trim();
const receivedDateDisplay = (job) => hasNoReceivedDate(job) ? 'N/A' : fmt(job.date);
const summarizeJobStatuses = (jobs) => ({
 pending:jobs.filter(job=>job.status==='Pending').length,
 ready:jobs.filter(job=>job.status==='Ready').length,
 spares:jobs.filter(job=>job.status==='Waiting-Spare').length,
 collection:jobs.filter(job=>job.status==='Ready'&&job.readyCategory==='Pending Collection').length,
 collected:jobs.filter(job=>job.status==='Collected'||(job.status==='Ready'&&job.readyCategory==='Collected')).length,
 replaced:jobs.filter(job=>job.status==='Replaced with new').length,
});

function AuthScreen(){
  const [mode,setMode]=useState('login');
  const [name,setName]=useState('');
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [showPassword,setShowPassword]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const isReset=mode==='reset';
  const clearFeedback=()=>{setError('');setMessage('');};
  const submit=async(e)=>{
    e.preventDefault();
    setBusy(true);
    clearFeedback();
    try{
      if(!isReset&&!name.trim())throw new Error('Please enter your name.');
      if(isReset){
        await sendPasswordResetEmail(auth,email);
        setMessage('Password reset email sent. Check your inbox for the reset link.');
      }else if(mode==='login'){
        const {user}=await signInWithEmailAndPassword(auth,email,password);
        await updateProfile(user,{displayName:name.trim()});
        await user.getIdToken(true);
      }else{
        const {user}=await createUserWithEmailAndPassword(auth,email,password);
        await updateProfile(user,{displayName:name.trim()});
        await user.getIdToken(true);
      }
    }catch(err){
      setError(err.message.replace('Firebase: ',''));
    }finally{
      setBusy(false);
    }
  };
  const continueWithGoogle=async()=>{
    setBusy(true);
    clearFeedback();
    try{
      const provider=new GoogleAuthProvider();
      provider.setCustomParameters({prompt:'select_account'});
      const {user}=await signInWithPopup(auth,provider);
      const googlePhoto=user.photoURL||user.providerData.find(profile=>profile.providerId==='google.com')?.photoURL;
      if(googlePhoto&&!user.photoURL)await updateProfile(user,{photoURL:googlePhoto});
      await user.getIdToken(true);
    }catch(err){
      setError(err.message.replace('Firebase: ',''));
    }finally{
      setBusy(false);
    }
  };
  const changeMode=(nextMode)=>{setMode(nextMode);clearFeedback();};
  return <div className="auth-wrap"><div className="auth-card">
    <div className="brand-mark"><Wrench size={22}/></div>
    <p className="eyebrow">SERVICE CENTRE MANAGEMENT</p>
    <h1>{isReset?'Reset your password':mode==='login'?'Welcome back':'Create your account'}</h1>
    <p className="muted">{isReset?'Enter your account email and we’ll send you a password reset link.':'Sign in to manage service records and reports.'}</p>
    <form onSubmit={submit} className="stack">
      {!isReset&&<label>Name<input type="text" required maxLength="80" autoComplete="name" value={name} onChange={event=>setName(event.target.value)} placeholder="Your name"/></label>}
      <label>Email address<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@company.com" autoComplete="email"/></label>
      {!isReset&&<label>Password<div className="password-input"><input type={showPassword?'text':'password'} minLength="6" required value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 6 characters" autoComplete={mode==='login'?'current-password':'new-password'}/><button type="button" className="password-toggle" onClick={()=>setShowPassword(value=>!value)} aria-label={showPassword?'Hide password':'Show password'} aria-pressed={showPassword}><span>{showPassword?'Hide':'Show'}</span>{showPassword?<EyeOff size={16}/>:<Eye size={16}/>}</button></div></label>}
      {mode==='login'&&<div className="forgot-password"><button type="button" className="link" onClick={()=>changeMode('reset')}>Forgot password?</button></div>}
      {error&&<div className="error" role="alert">{error}</div>}
      {message&&<div className="success" role="status">{message}</div>}
      <button className="primary full" disabled={busy}>{busy?'Please wait…':isReset?'Send reset link':mode==='login'?'Sign in':'Create account'}</button>
    </form>
    {isReset
      ? <p className="switch-auth"><button className="link" onClick={()=>changeMode('login')}>Back to sign in</button></p>
      : <>
        <div className="auth-divider"><span>or</span></div>
        <button type="button" className="google-auth-button" disabled={busy} onClick={continueWithGoogle}>{busy?'Please wait…':'Continue with Google'}</button>
        <p className="switch-auth">{mode==='login'?"New to the system? ":'Already registered? '}<button className="link" onClick={()=>changeMode(mode==='login'?'signup':'login')}>{mode==='login'?'Create an account':'Sign in'}</button></p>
      </>}
    <p className="tiny muted">Your records are stored securely in MongoDB.</p>
  </div></div>
}

function SplashScreen({error,onRetry,onSignOut}){
 return <main className="splash-screen">
  <div className="splash-content">
   <div className={`splash-symbol${error?' is-error':''}`} aria-hidden="true"><div className="splash-ring"/><div className="splash-icon"><Wrench size={28}/></div></div>
   <p className="splash-eyebrow">SERVICE CENTRE</p>
   <h1>{error?'Unable to load your workspace':'Getting things ready'}</h1>
   {error
    ? <><div className="splash-error" role="alert"><p>Some data could not be loaded:</p><ul>{error.map(message=><li key={message}>{message}</li>)}</ul></div><div className="splash-actions"><button type="button" className="primary" onClick={onRetry}>Try again</button><button type="button" className="secondary" onClick={onSignOut}>Sign out</button></div></>
    : <div role="status"><p>Loading your records and workspace...</p><div className="splash-progress" aria-hidden="true"><span/></div></div>}
  </div>
 </main>;
}

function App(){
 const [user,setUser]=useState(null);
 const [authReady,setAuthReady]=useState(false);
 const [initialLoad,setInitialLoad]=useState(null);
 const [loadAttempt,setLoadAttempt]=useState(0);
 const [records,setRecords]=useState([]);
 const [itemTypes,setItemTypes]=useState([]);
 const [storeCategories,setStoreCategories]=useState([]);
  const [deliveryLocations,setDeliveryLocations]=useState([]);
 const [deletingRecordIds,setDeletingRecordIds]=useState(()=>new Set());
 const deletingRecordIdsRef=useRef(new Set());
 const [pettyCashEntries,setPettyCashEntries]=useState([]);
 const [pettyCashFundLoads,setPettyCashFundLoads]=useState([]);
 const [appliances,setAppliances]=useState([]);
 const [applianceTechnicians,setApplianceTechnicians]=useState([]);
 const [storeRepairs,setStoreRepairs]=useState([]);
 const [receiveNotes,setReceiveNotes]=useState([]);
 const [calls,setCalls]=useState([]);
 const [acSurveys,setAcSurveys]=useState([]);
 const [invoices,setInvoices]=useState([]);
 const [pettyCashLoading,setPettyCashLoading]=useState(true);
 const [pettyCashFundLoadsLoading,setPettyCashFundLoadsLoading]=useState(true);
 const [appliancesLoading,setAppliancesLoading]=useState(true);
 const [storeRepairsLoading,setStoreRepairsLoading]=useState(true);
 const [receiveNotesLoading,setReceiveNotesLoading]=useState(true);
 const [callsLoading,setCallsLoading]=useState(true);
 const [acSurveysLoading,setAcSurveysLoading]=useState(true);
 const [invoicesLoading,setInvoicesLoading]=useState(true);
 const [page,setPage]=useState(()=>pageFromPath(window.location.pathname));
 const [recordType,setRecordType]=useState('jobCard');
 const [loading,setLoading]=useState(true);
 const [search,setSearch]=useState('');
 const [mobileNav,setMobileNav]=useState(false);
 const [activeNavBadge,setActiveNavBadge]=useState(()=>pageFromPath(window.location.pathname));
 const [activeNavBadgeTimer,setActiveNavBadgeTimer]=useState(0);
 const [toast,setToast]=useState(null);
 const [deleteConfirmation,setDeleteConfirmation]=useState('');
 const deleteConfirmationResolver=useRef(null);
 const [editing,setEditing]=useState(null);
 const allRecordCount=records.length+pettyCashEntries.length+pettyCashFundLoads.length+appliances.length+receiveNotes.length+calls.length+acSurveys.length;
 const tabCounts={
  records:allRecordCount,
  finance:pettyCashEntries.length+pettyCashFundLoads.length+invoices.length,
  acTeam:acSurveys.length,
  appliances:appliances.length,
  storeRepairs:storeRepairs.length,
  receiveNotes:receiveNotes.length,
  pendingCalls:calls.filter(call=>call.status!=='Sorted').length,
 };
 const selectedCount=tabCounts[page];
 useEffect(()=>{if(!auth){setAuthReady(true);return;}return onAuthStateChanged(auth,u=>{
  setInitialLoad(current=>current?.user===u?current:null);
  if(u){
   setUser(u);
   createSession(u).catch(error=>console.error('Could not create the API session:',error));
  }else{
   setUser(null);
   clearSession();
  }
  setAuthReady(true);
 });},[]);
  useEffect(()=>{
   const handlePopState=()=>setPage(pageFromPath(window.location.pathname));
   window.addEventListener('popstate',handlePopState);
   return()=>window.removeEventListener('popstate',handlePopState);
  },[]);
  useEffect(()=>{
   const route=pageRoutes[page]||'/';
   if(window.location.pathname!==route)window.history.pushState({page},'',route);
  },[page]);
  useEffect(()=>{
   setActiveNavBadge(page);
   const timer=window.setTimeout(()=>setActiveNavBadge(null),3000);
   return()=>window.clearTimeout(timer);
  },[page,activeNavBadgeTimer]);
  useEffect(()=>{
   const activeLabel=nav.find(item=>item.id===page)?.label||'Dashboard';
   return showSelectedTabBadge(activeLabel,selectedCount);
  },[page,selectedCount]);
 useEffect(()=>{if(!mobileNav)return;const closeOnOutsideClick=(event)=>{if(!(event.target instanceof Element)||!event.target.closest('.sidebar.open, .mobile-menu'))setMobileNav(false);};const closeOnEscape=event=>{if(event.key==='Escape')setMobileNav(false);};document.addEventListener('pointerdown',closeOnOutsideClick);document.addEventListener('keydown',closeOnEscape);return()=>{document.removeEventListener('pointerdown',closeOnOutsideClick);document.removeEventListener('keydown',closeOnEscape);};},[mobileNav]);
 useEffect(()=>{
  if(!mobileNav)return;
  const previousOverflow=document.body.style.overflow;
  document.body.style.overflow='hidden';
  return()=>{document.body.style.overflow=previousOverflow;};
 },[mobileNav]);
 useEffect(()=>{
  if(!user){setRecords([]);setItemTypes([]);setDeliveryLocations([]);deletingRecordIdsRef.current=new Set();setDeletingRecordIds(new Set());setPettyCashEntries([]);setPettyCashFundLoads([]);setAppliances([]);setApplianceTechnicians([]);setStoreRepairs([]);setReceiveNotes([]);setCalls([]);setAcSurveys([]);setInvoices([]);setPettyCashLoading(false);setPettyCashFundLoadsLoading(false);setAppliancesLoading(false);setStoreRepairsLoading(false);setReceiveNotesLoading(false);setCallsLoading(false);setAcSurveysLoading(false);setInvoicesLoading(false);setLoading(false);return;}
  let active=true;
  let socket;
  let initializing=true;
  const reportLoadError=(label,error)=>{
   console.error(error);
   const message=`Could not load ${label}: ${error.message}`;
   if(active&&!initializing)setToast({message,type:'error'});
   return message;
  };
  const sessionRefreshTimer=window.setInterval(async()=>{
   try{
    const token=await createSession(user,true);
    if(socket)socket.auth={token};
   }catch(error){
    console.error('Could not refresh the API session:',error);
   }
  },50*60*1000);
  setLoading(true);
  setPettyCashLoading(true);
  setPettyCashFundLoadsLoading(true);
  setAppliancesLoading(true);
  setStoreRepairsLoading(true);
  setReceiveNotesLoading(true);
  setCallsLoading(true);
  setAcSurveysLoading(true);
  setInvoicesLoading(true);
  const loadRecords=async()=>{
   try{const data=await apiRequest(user,'/api/records');if(active)setRecords(current=>{const loadedIds=new Set(data.map(record=>record.id));const recordsAnimatingOut=current.filter(record=>deletingRecordIdsRef.current.has(record.id)&&!loadedIds.has(record.id));return [...data,...recordsAnimatingOut];});}
   catch(e){return reportLoadError('records',e);}
   finally{if(active)setLoading(false);}
  };
  const loadItemTypes=async()=>{
   try{const data=await apiRequest(user,'/api/item-types');if(active)setItemTypes(data);}
   catch(e){return reportLoadError('item types',e);}
  };
  const loadStoreCategories=async()=>{
   try{const data=await apiRequest(user,'/api/store-repair-categories');if(active)setStoreCategories(data);}
   catch(e){return reportLoadError('categories',e);}
  };
  const loadResource=(path,setter,setResourceLoading,label)=>async()=>{
   try{const data=await apiRequest(user,path);if(active)setter(data);}
   catch(e){return reportLoadError(label,e);}
   finally{if(active)setResourceLoading(false);}
  };
  const loadPettyCash=loadResource('/api/petty-cash',setPettyCashEntries,setPettyCashLoading,'petty cash entries');
  const loadPettyCashFundLoads=loadResource('/api/petty-cash/loads',setPettyCashFundLoads,setPettyCashFundLoadsLoading,'petty cash fund loads');
  const loadAppliances=loadResource('/api/appliances',setAppliances,setAppliancesLoading,'home appliances');
  const loadApplianceTechnicians=loadResource('/api/appliance-technicians',setApplianceTechnicians,()=>{},'appliance technicians');
  const loadStoreRepairs=loadResource('/api/store-repairs',setStoreRepairs,setStoreRepairsLoading,'store repair items');
  const loadReceiveNotes=loadResource('/api/receive-notes',setReceiveNotes,setReceiveNotesLoading,'delivery notes');
  const loadDeliveryLocations=loadResource('/api/delivery-locations',setDeliveryLocations,()=>{},'delivery locations');
  const loadCalls=loadResource('/api/calls',setCalls,setCallsLoading,'calls');
  const loadAcSurveys=loadResource('/api/ac-surveys',setAcSurveys,setAcSurveysLoading,'AC surveys');
  const loadInvoices=loadResource('/api/invoices',setInvoices,setInvoicesLoading,'invoices');
  const reloadResources=()=>{
   loadRecords();
   loadItemTypes();
   loadStoreCategories();
   loadPettyCash();
   loadPettyCashFundLoads();
   loadAppliances();
   loadApplianceTechnicians();
   loadStoreRepairs();
   loadReceiveNotes();
   loadDeliveryLocations();
   loadCalls();
   loadAcSurveys();
   loadInvoices();
  };
  let initialResourcesLoaded=false;
  let realtimeConnected=false;
  const initialLoads=[
   loadRecords(),
   loadItemTypes(),
   loadStoreCategories(),
   loadPettyCash(),
   loadPettyCashFundLoads(),
   loadAppliances(),
   loadApplianceTechnicians(),
   loadStoreRepairs(),
   loadReceiveNotes(),
   loadDeliveryLocations(),
   loadCalls(),
   loadAcSurveys(),
   loadInvoices(),
  ];
  Promise.all(initialLoads).then(results=>{
   if(!active)return;
   initializing=false;
   setInitialLoad({user,errors:results.filter(Boolean)});
   initialResourcesLoaded=true;
   if(realtimeConnected)reloadResources();
  });
  connectRealtime(user).then(connection=>{
   if(!active){connection.disconnect();return;}
   socket=connection;
   let refreshingRealtimeSession=false;
   socket.on('connect',()=>{
    realtimeConnected=true;
    if(initialResourcesLoaded)reloadResources();
   });
   socket.on('disconnect',()=>{realtimeConnected=false;});
   socket.on('connect_error',error=>{
    console.error('Realtime connection failed:',error);
    if(error.message!=='Unauthorized'||refreshingRealtimeSession)return;
    refreshingRealtimeSession=true;
    createSession(user,true).then(token=>{
     if(!active)return;
     socket.auth={token};
     socket.disconnect();
     socket.connect();
    }).catch(refreshError=>{
     console.error('Could not refresh the realtime session:',refreshError);
    }).finally(()=>{
     refreshingRealtimeSession=false;
    });
   });
   socket.on('records:changed',loadRecords);
   socket.on('item-types:changed',loadItemTypes);
   socket.on('store-repair-categories:changed',loadStoreCategories);
   socket.on('petty-cash:changed',()=>{loadPettyCash();loadPettyCashFundLoads();});
   socket.on('appliances:changed',loadAppliances);
   socket.on('appliance-technicians:changed',loadApplianceTechnicians);
   socket.on('store-repairs:changed',loadStoreRepairs);
   socket.on('receive-notes:changed',loadReceiveNotes);
   socket.on('delivery-locations:changed',loadDeliveryLocations);
   socket.on('calls:changed',loadCalls);
   socket.on('ac-surveys:changed',loadAcSurveys);
   socket.on('invoices:changed',loadInvoices);
   socket.connect();
  }).catch(e=>{console.error('Realtime connection failed:',e);});
  return()=>{active=false;window.clearInterval(sessionRefreshTimer);socket?.disconnect();};
 },[user,loadAttempt]);
 useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(null),3500);return()=>clearTimeout(t)},[toast]);
 const counts=useMemo(()=>{const jobs=records.filter(r=>r.recordType!=='gatePass');return {total:jobs.length,...summarizeJobStatuses(jobs)}},[records]);
 const notify=(message,type='success')=>setToast({message,type});
 const createItemType=async(name)=>{
  const created=await apiRequest(user,'/api/item-types',{method:'POST',body:{name}});
  setItemTypes(current=>Array.from(new Map([...current,created.name].map(type=>[type.toLowerCase(),type])).values()).sort((first,second)=>first.localeCompare(second)));
  return created.name;
 };
 const deleteItemType=async(name)=>{
  await apiRequest(user,`/api/item-types/${encodeURIComponent(name)}`,{method:'DELETE'});
  setItemTypes(current=>current.filter(type=>type.toLowerCase()!==name.toLowerCase()));
  notify(`Item type "${name}" deleted.`);
  return true;
 };
 const createStoreCategory=async(name)=>{
  const created=await apiRequest(user,'/api/store-repair-categories',{method:'POST',body:{name}});
  setStoreCategories(current=>Array.from(new Map([...current,created.name].map(type=>[type.toLowerCase(),type])).values()).sort((first,second)=>first.localeCompare(second)));
  return created.name;
 };
 const deleteStoreCategory=async(name)=>{
  await apiRequest(user,`/api/store-repair-categories/${encodeURIComponent(name)}`,{method:'DELETE'});
  setStoreCategories(current=>current.filter(type=>type.toLowerCase()!==name.toLowerCase()));
  notify(`Category "${name}" deleted.`);
  return true;
 };
 const createDeliveryLocation=async(name)=>{
  const created=await apiRequest(user,'/api/delivery-locations',{method:'POST',body:{name}});
  setDeliveryLocations(current=>Array.from(new Map([...current,created.name].map(location=>[location.toLowerCase(),location])).values()).sort((first,second)=>first.localeCompare(second)));
  return created.name;
 };
 const deleteDeliveryLocation=async(name)=>{
  await apiRequest(user,`/api/delivery-locations/${encodeURIComponent(name)}`,{method:'DELETE'});
  setDeliveryLocations(current=>current.filter(location=>location.toLowerCase()!==name.toLowerCase()));
  notify(`Location "${name}" deleted.`);
  return true;
 };
 const setRecordDeleting=(id,deleting)=>{
  const next=new Set(deletingRecordIdsRef.current);
  if(deleting)next.add(id);else next.delete(id);
  deletingRecordIdsRef.current=next;
  setDeletingRecordIds(next);
 };
 const confirmDelete=(message)=>new Promise(resolve=>{
  if(deleteConfirmationResolver.current){resolve(false);return;}
  deleteConfirmationResolver.current=resolve;
  setDeleteConfirmation(message);
 });
 const resolveDeleteConfirmation=confirmed=>{
  deleteConfirmationResolver.current?.(confirmed);
  deleteConfirmationResolver.current=null;
  setDeleteConfirmation('');
 };
 const saveRecord=async(data,id,keepAdding=false)=>{
  try{
   const saved=await apiRequest(user,id?`/api/records/${id}`:'/api/records',{method:id?'PUT':'POST',body:data});
   const collectedJobCards=saved.collectedJobCards||[];
   if(collectedJobCards.length){
    const collectedById=new Map(collectedJobCards.map(record=>[record.id,record]));
    setRecords(current=>current.map(record=>collectedById.get(record.id)||record));
   }
   if(data.recordType==='gatePass'){
    notify(collectedJobCards.length?`Gate pass saved. ${collectedJobCards.length} matching job card${collectedJobCards.length===1?'':'s'} marked collected.`:'Gate pass saved, but no job cards matched both model and serial.',collectedJobCards.length?'success':'warning');
   }else if(id)notify('Record updated successfully.');
   else notify('New record saved successfully.');
   setRecordType(data.recordType==='gatePass'?'gatePass':'jobCard');
   setEditing(null);
   if(!keepAdding||id)setPage('records');
   return saved;
  }catch(e){notify(`Save failed: ${e.message}`,'error');return null;}
 };
 const bulkSaveRecord=async(data,id)=>{
  const response=await apiRequest(user,id?`/api/records/${id}`:'/api/records',{method:id?'PUT':'POST',body:data});
  const {collectedJobCards=[],...saved}=response;
  const collectedById=new Map(collectedJobCards.map(record=>[record.id,record]));
  setRecords(current=>{
   const updated=current.map(record=>collectedById.get(record.id)||record);
   return id?updated.map(record=>record.id===saved.id?saved:record):[saved,...updated.filter(record=>record.id!==saved.id)];
  });
  return saved;
 };
  const saveInvoice=async(data,id)=>{
  try{
    const saved=await apiRequest(user,id?`/api/invoices/${id}`:'/api/invoices',{method:id?'PUT':'POST',body:data});
   setInvoices(current=>[saved,...current.filter(invoice=>invoice.id!==saved.id)]);
    notify(id?`Invoice ${saved.invoiceNumber} updated successfully.`:`Invoice ${saved.invoiceNumber} created successfully.`);
   return saved;
   }catch(e){notify(`Could not ${id?'update':'create'} invoice: ${e.message}`,'error');return null;}
 };
 const updateInvoicePayment=async(id,paymentStatus)=>{
   try{
    const saved=await apiRequest(user,`/api/invoices/${id}`,{method:'PUT',body:{paymentStatus}});
    if(saved.paymentStatus!==paymentStatus){
     throw new Error('The backend did not save this payment status. Restart or redeploy the latest server code and try again.');
    }
    setInvoices(current=>current.map(invoice=>invoice.id===saved.id?saved:invoice));
    notify(`Invoice ${saved.invoiceNumber} marked ${paymentStatus.toLowerCase()}.`);
    return saved;
   }catch(e){notify(`Could not update payment status: ${e.message}`,'error');return null;}
 };
 const removeRecord=async(id)=>{if(!await confirmDelete('Delete this service record permanently?'))return;setRecordDeleting(id,true);try{await apiRequest(user,`/api/records/${id}`,{method:'DELETE'});await new Promise(resolve=>setTimeout(resolve,350));setRecordDeleting(id,false);setRecords(current=>current.filter(record=>record.id!==id));notify('Record deleted.');}catch(e){setRecordDeleting(id,false);notify(`Delete failed: ${e.message}`,'error')}};
 const saveResource=async(path,label,data,id)=>{
  try{
   const response=await apiRequest(user,id?`${path}/${id}`:path,{method:id?'PUT':'POST',body:data});
   let saved=response;
   let previousName;
   if(path==='/api/appliance-technicians'&&id)({previousName,...saved}=response);
   const updateEntries=setter=>setter(current=>{
    const existing=current.some(entry=>entry.id===saved.id);
    if(id)return existing?current.map(entry=>entry.id===saved.id?saved:entry):[saved,...current];
    return [saved,...current.filter(entry=>entry.id!==saved.id)];
   });
   if(path==='/api/petty-cash')updateEntries(setPettyCashEntries);
   if(path==='/api/petty-cash/loads')updateEntries(setPettyCashFundLoads);
   if(path==='/api/appliances')updateEntries(setAppliances);
   if(path==='/api/appliance-technicians'){
    updateEntries(setApplianceTechnicians);
    if(id&&previousName&&previousName!==saved.name)setAppliances(current=>current.map(entry=>!entry.technicianArchived&&technicianKey(entry.technician)===technicianKey(previousName)?{...entry,technician:saved.name}:entry));
   }
   if(path==='/api/store-repairs')updateEntries(setStoreRepairs);
   if(path==='/api/receive-notes')updateEntries(setReceiveNotes);
   if(path==='/api/calls')updateEntries(setCalls);
   if(path==='/api/ac-surveys')updateEntries(setAcSurveys);
   notify(`${label} ${id?'updated':'added'} successfully.`);
   return true;
  }catch(e){notify(`Could not save ${label.toLowerCase()}: ${e.message}`,'error');return false;}
 };
 const assignAppliance=async(id,data)=>{
  const saved=await apiRequest(user,`/api/appliances/${id}/assign`,{method:'PUT',body:data});
  setAppliances(current=>current.map(entry=>entry.id===saved.id?saved:entry));
  notify('Technician assigned successfully.');
 };
 const updateApplianceStatus=async(id,status)=>{
  const saved=await apiRequest(user,`/api/appliances/${id}/status`,{method:'PUT',body:{status}});
  setAppliances(current=>current.map(entry=>entry.id===saved.id?saved:entry));
  notify('Job status updated successfully.');
 };
 const bulkSaveResource=async(path,data,id)=>{
  const saved=await apiRequest(user,id?`${path}/${id}`:path,{method:id?'PUT':'POST',body:data});
  const updateEntries=setter=>setter(current=>id
   ?current.map(entry=>entry.id===saved.id?saved:entry)
   :[saved,...current.filter(entry=>entry.id!==saved.id)]);
  if(path==='/api/appliances')updateEntries(setAppliances);
  if(path==='/api/receive-notes')updateEntries(setReceiveNotes);
  return saved;
 };
 const removeResource=async(path,label,id)=>{
  if(!await confirmDelete(`Delete this ${label.toLowerCase()} permanently?`))return false;
  try{
   await apiRequest(user,`${path}/${id}`,{method:'DELETE'});
   if(path==='/api/petty-cash')setPettyCashEntries(current=>current.filter(entry=>entry.id!==id));
   if(path==='/api/petty-cash/loads')setPettyCashFundLoads(current=>current.filter(entry=>entry.id!==id));
   if(path==='/api/appliances')setAppliances(current=>current.filter(entry=>entry.id!==id));
   if(path==='/api/store-repairs')setStoreRepairs(current=>current.filter(entry=>entry.id!==id));
   if(path==='/api/receive-notes')setReceiveNotes(current=>current.filter(entry=>entry.id!==id));
   if(path==='/api/calls')setCalls(current=>current.filter(entry=>entry.id!==id));
   if(path==='/api/ac-surveys')setAcSurveys(current=>current.filter(entry=>entry.id!==id));
   notify(`${label} deleted.`);
   return true;
  }catch(e){notify(`Could not delete ${label.toLowerCase()}: ${e.message}`,'error');return false;}
 };
 const removeTechnician=async (technician,reassignments)=>{
  try{
   const result=await apiRequest(user,`/api/appliance-technicians/${technician.id}`,{method:'DELETE',body:{name:technician.name,reassignments}});
   const jobs=new Map(result.jobs.map(({id,...changes})=>[id,changes]));
   setApplianceTechnicians(current=>current.filter(entry=>entry.id!==technician.id));
   setAppliances(current=>current.map(entry=>jobs.has(entry.id)&&!entry.technicianArchived&&technicianKey(entry.technician)===technicianKey(result.name)?{...entry,...jobs.get(entry.id)}:entry));
   notify('Technician deleted and jobs updated.');
   return true;
  }catch(e){notify(`Could not delete technician: ${e.message}`,'error');return false;}
 };
 const createPettyCashDeleteChallenge=(transaction,challengeUser=user)=>{
  const path=transaction.direction==='IN'?'/api/petty-cash/loads':'/api/petty-cash';
  return apiRequest(challengeUser,`${path}/${transaction.sourceId}/delete-challenge`,{method:'POST'});
 };
 const removeVerifiedPettyCashResource=async(transaction,challengeId,verifiedUser)=>{
  const isFundLoad=transaction.direction==='IN';
  const path=isFundLoad?'/api/petty-cash/loads':'/api/petty-cash';
  const label=isFundLoad?'Petty cash fund load':'Petty cash entry';
  try{
  await apiRequest(verifiedUser,`${path}/${transaction.sourceId}`,{method:'DELETE',headers:{'X-Petty-Cash-Delete-Challenge':challengeId},forceRefreshToken:true});
  if(isFundLoad)setPettyCashFundLoads(current=>current.filter(entry=>entry.id!==transaction.sourceId));
  else setPettyCashEntries(current=>current.filter(entry=>entry.id!==transaction.sourceId));
  notify(`${label} deleted.`);
  return true;
  }catch(e){notify(`Could not delete ${label.toLowerCase()}: ${e.message}`,'error');return false;}
 };
 if(!firebaseConfigured)return <div className="setup-screen"><div className="setup-card"><div className="brand-mark"><Wrench/></div><p className="eyebrow">INITIAL SETUP</p><h1>Connect your Firebase project</h1><p className="muted">The app is ready. Add your Firebase web app credentials to the <code>.env</code> file, then restart the development server.</p><ol><li>Open Firebase Console and create a project.</li><li>Add a Web App and copy its configuration.</li><li>Enable Email/Password and Google under Authentication → Sign-in method.</li><li>Configure MongoDB and Firebase Admin credentials for the API.</li><li>Copy <code>.env.example</code> to <code>.env</code> and fill in the values.</li></ol><p className="tiny muted">Full instructions are in README.md.</p></div></div>;
 if(!authReady)return <SplashScreen/>;
 if(!user)return <AuthScreen/>;
 if(initialLoad?.user!==user)return <SplashScreen/>;
 if(initialLoad.errors.length)return <SplashScreen error={initialLoad.errors} onRetry={()=>{setInitialLoad(null);setLoadAttempt(attempt=>attempt+1);}} onSignOut={async()=>{await clearSession();await signOut(auth);}}/>;
 const active=nav.find(n=>n.id===page)?.label||'Dashboard';
 return <div className="app-shell">
  <aside id="workspace-navigation" className={`sidebar ${mobileNav?'open':''}`}>
   <div className="side-brand"><div className="brand-mark small"><Wrench size={18}/></div><div><strong>Service Centre</strong><span>RECORDS MANAGEMENT</span></div><button className="mobile-close" aria-label="Close navigation" onClick={()=>setMobileNav(false)}><X/></button></div>
   <div className="workspace-label">WORKSPACE</div>
   <nav>{nav.map(item=>{
    const Icon=item.icon;
    const count=tabCounts[item.id];
    return <a key={item.id} href={pageRoutes[item.id]} className={`nav-item ${page===item.id?'active':''}`} aria-current={page===item.id?'page':undefined} onClick={event=>{if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();setActiveNavBadgeTimer(timer=>timer+1);setPage(item.id);setEditing(null);setMobileNav(false)}}>
     <Icon size={18}/><span>{item.label}</span>{page===item.id&&activeNavBadge===item.id&&count!=null&&count>0&&<span className="nav-count" aria-label={`${count} items`}>{count}</span>}
    </a>;
   })}</nav>
   <div className="sidebar-bottom"><div className="secure-note"><ShieldCheck size={16}/><span>Connected securely</span></div><div className="user-row"><div className="avatar">{user.photoURL?<img src={user.photoURL} alt=""/>:(user.displayName||user.email||'U')[0].toUpperCase()}</div><div className="user-info"><strong>{user.displayName||user.email}</strong><span>{user.email}</span></div><button className="icon-btn" title="Sign out" onClick={async()=>{await clearSession();await signOut(auth)}}><LogOut size={17}/></button></div></div>
  </aside>
  {mobileNav&&<button type="button" className="sidebar-backdrop" aria-label="Close navigation" onClick={()=>setMobileNav(false)}/>}
  <main className="main-area">
   <header className="topbar"><button className="mobile-menu icon-btn" aria-label="Open navigation" aria-controls="workspace-navigation" aria-expanded={mobileNav} onClick={()=>setMobileNav(true)}><Menu/></button><div><p className="breadcrumb">WORKSPACE <span>/</span> {active.toUpperCase()}</p><h2>{active}</h2></div><div className="top-actions"><div className="today-chip"><CalendarDays size={15}/>{formatDate(today())}</div><div className="top-avatar" title={user.displayName||user.email}>{user.photoURL?<img src={user.photoURL} alt=""/>:(user.displayName||user.email||'U')[0].toUpperCase()}</div></div></header>
   <div className="content">
    {page==='dashboard'&&<Dashboard records={records} counts={counts} loading={loading} setPage={setPage} setSearch={setSearch} onEdit={r=>setEditing(r)}/>}
    {page==='new'&&<RecordForm initial={editing} itemTypes={itemTypes} onCreateItemType={createItemType} onDeleteItemType={deleteItemType} onSave={saveRecord} onCancel={()=>{setEditing(null);setPage('records')}}/>}
    {page==='records'&&<AllRecordsPage serviceRecords={records} serviceRecordCount={records.length} deletingRecordIds={deletingRecordIds} pettyCashEntries={pettyCashEntries} pettyCashFundLoads={pettyCashFundLoads} appliances={appliances} receiveNotes={receiveNotes} calls={calls} pettyCashLoading={pettyCashLoading} pettyCashFundLoadsLoading={pettyCashFundLoadsLoading} appliancesLoading={appliancesLoading} receiveNotesLoading={receiveNotesLoading} callsLoading={callsLoading} search={search} setSearch={setSearch} recordType={recordType} setRecordType={setRecordType} loading={loading} onEdit={record=>setEditing(record)} onDelete={removeRecord} onBulkSaveRecord={bulkSaveRecord} onBulkSaveAppliance={(data,id)=>bulkSaveResource('/api/appliances',data,id)} onBulkSaveDeliveryNote={(data,id)=>bulkSaveResource('/api/receive-notes',data,id)}/>}
    {page==='finance'&&<FinancePage entries={pettyCashEntries} fundLoads={pettyCashFundLoads} pettyCashLoading={pettyCashLoading} fundLoadsLoading={pettyCashFundLoadsLoading} invoices={invoices} invoicesLoading={invoicesLoading} onSaveEntry={(entry,id)=>saveResource('/api/petty-cash','Petty cash entry',entry,id)} onDeleteEntry={removeVerifiedPettyCashResource} onCreateDeleteChallenge={createPettyCashDeleteChallenge} onLoadFunds={(data,id)=>saveResource('/api/petty-cash/loads','Petty cash fund load',data,id)} onSaveInvoice={saveInvoice} onUpdateInvoicePayment={updateInvoicePayment}/>}
    {page==='acTeam'&&<ACTeamPage surveys={acSurveys} loading={acSurveysLoading} invoices={invoices} invoicesLoading={invoicesLoading} onSaveSurvey={(survey,id)=>saveResource('/api/ac-surveys','AC survey',survey,id)} onDeleteSurvey={id=>removeResource('/api/ac-surveys','AC survey',id)} onSaveInvoice={saveInvoice} onUpdateInvoicePayment={updateInvoicePayment}/>}
    {page==='appliances'&&<AppliancesPage entries={appliances} technicians={applianceTechnicians} itemTypes={itemTypes} onCreateItemType={createItemType} onDeleteItemType={deleteItemType} loading={appliancesLoading} onSave={(entry,id)=>saveResource('/api/appliances','Home appliance entry',entry,id)} onAssign={assignAppliance} onUpdateStatus={updateApplianceStatus} onSaveTechnician={(data,id)=>saveResource('/api/appliance-technicians','Technician',data,id)} onDeleteTechnician={removeTechnician} onDelete={id=>removeResource('/api/appliances','Home appliance entry',id)} onBulkSave={(data,id)=>bulkSaveResource('/api/appliances',data,id)}/>}
    {page==='storeRepairs'&&<StoreRepairsPage entries={storeRepairs} categories={storeCategories} onCreateCategory={createStoreCategory} onDeleteCategory={deleteStoreCategory} loading={storeRepairsLoading} onExit={()=>setPage('dashboard')} onSave={(entry,id)=>saveResource('/api/store-repairs','Store repair item',entry,id)} onDelete={id=>removeResource('/api/store-repairs','Store repair item',id)} onBulkSave={(data,id)=>bulkSaveResource('/api/store-repairs',data,id)}/>}
    {page==='receiveNotes'&&<DeliveryNotesPage entries={receiveNotes} itemTypes={itemTypes} deliveryLocations={deliveryLocations} onCreateItemType={createItemType} onDeleteItemType={deleteItemType} onCreateDeliveryLocation={createDeliveryLocation} onDeleteDeliveryLocation={deleteDeliveryLocation} loading={receiveNotesLoading} onSave={(note,id)=>saveResource('/api/receive-notes','Delivery note',note,id)} onDelete={id=>removeResource('/api/receive-notes','Delivery note',id)} onBulkSave={(data,id)=>bulkSaveResource('/api/receive-notes',data,id)}/>}
    {page==='pendingCalls'&&<CallsPage calls={calls} loading={callsLoading} view="pending" onSave={(call,id)=>saveResource('/api/calls','Call',call,id)} onDelete={id=>removeResource('/api/calls','Call',id)}/>}
    {page==='reports'&&<Reports user={user} records={records} appliances={appliances} invoices={invoices} pettyCashEntries={pettyCashEntries} pettyCashFundLoads={pettyCashFundLoads} receiveNotes={receiveNotes} calls={calls} loading={loading} appliancesLoading={appliancesLoading} invoicesLoading={invoicesLoading} pettyCashLoading={pettyCashLoading} fundLoadsLoading={pettyCashFundLoadsLoading} receiveNotesLoading={receiveNotesLoading} callsLoading={callsLoading}/>}
    {editing&&page!=='new'&&<RecordForm initial={editing} itemTypes={itemTypes} onCreateItemType={createItemType} onDeleteItemType={deleteItemType} onSave={saveRecord} onCancel={()=>setEditing(null)} overlay/>}
   </div>
  </main>
  {deleteConfirmation&&<Overlay title="Confirm deletion" className="delete-confirmation" onClose={()=>resolveDeleteConfirmation(false)}>
    <p className="muted">{deleteConfirmation}</p>
    <div className="delete-confirmation-actions"><button type="button" className="secondary" onClick={()=>resolveDeleteConfirmation(false)}>Cancel</button><button type="button" className="secondary danger-action" onClick={()=>resolveDeleteConfirmation(true)}>Delete</button></div>
  </Overlay>}
  {toast&&<div className={`toast toast-${toast.type}`} role="status" aria-live="polite">{toast.type==='success'?<Check size={16} aria-hidden="true"/>:toast.type==='warning'?<Activity size={16} aria-hidden="true"/>:<X size={16} aria-hidden="true"/>}<span>{toast.message}</span></div>}
 </div>
}
function FinancePage({entries,fundLoads,pettyCashLoading,fundLoadsLoading,invoices,invoicesLoading,onSaveEntry,onDeleteEntry,onCreateDeleteChallenge,onLoadFunds,onSaveInvoice,onUpdateInvoicePayment}){
 const [section,setSection]=useState('overview');
 const [invoicePeriod,setInvoicePeriod]=useState('month');
 const [cashPeriod,setCashPeriod]=useState('month');
 const [cashMetric,setCashMetric]=useState('balance');
 const dateKey=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
 const [invoiceMonth,setInvoiceMonth]=useState(()=>today().slice(0,7));
 const [cashMonth,setCashMonth]=useState(()=>today().slice(0,7));
 const [invoiceDay,setInvoiceDay]=useState(()=>dateKey(new Date()));
 const [cashDay,setCashDay]=useState(()=>dateKey(new Date()));
 const weekStart=new Date();
 weekStart.setHours(0,0,0,0);
 weekStart.setDate(weekStart.getDate()-((weekStart.getDay()+6)%7));
 const weekDays=Array.from({length:7},(_,index)=>{
  const day=new Date(weekStart);
  day.setDate(weekStart.getDate()+index);
  return {value:dateKey(day),label:formatDate(dateKey(day))};
 });
 const monthRange=month=>{
  const [year,monthNumber]=month.split('-').map(Number);
  return {start:`${month}-01`,end:dateKey(new Date(year,monthNumber,1))};
 };
 const invoiceMonthRange=monthRange(invoiceMonth);
 const periodInvoices=invoices.filter(invoice=>invoice.department!=='AC'&&(invoicePeriod==='alltime'||(invoicePeriod==='week'?invoice.invoiceDate===invoiceDay:invoice.invoiceDate>=invoiceMonthRange.start&&invoice.invoiceDate<invoiceMonthRange.end)));
 const invoiceTotalCents=periodInvoices.reduce((sum,invoice)=>sum+Math.round(Number(invoice.total||0)*100),0);
 const paidInvoices=periodInvoices.filter(invoice=>invoice.paymentStatus==='Already Paid');
 const pendingInvoices=periodInvoices.filter(invoice=>invoice.paymentStatus!=='Already Paid');
 const invoiceStatusSummary=[
  {label:'Already Paid',invoices:paidInvoices,className:'paid'},
  {label:'Pending Payment',invoices:pendingInvoices,className:'pending'},
 ].map(status=>({...status,totalCents:status.invoices.reduce((sum,invoice)=>sum+Math.round(Number(invoice.total||0)*100),0)}));
 const cashMonthRange=monthRange(cashMonth);
 const cashPeriodEnd=cashPeriod==='week'?cashDay:cashPeriod==='month'?dateKey(new Date(Number(cashMonth.slice(0,4)),Number(cashMonth.slice(5,7)),0)):'';
 const isInCashPeriod=date=>cashPeriod==='alltime'||(cashPeriod==='week'?date===cashDay:date>=cashMonthRange.start&&date<cashMonthRange.end);
 const periodFundLoads=fundLoads.filter(load=>isInCashPeriod(load.date));
 const periodExpenses=entries.filter(entry=>isInCashPeriod(entry.date));
 const periodFundsCents=periodFundLoads.reduce((sum,load)=>sum+Math.round(Number(load.amount||0)*100),0);
 const periodExpensesCents=periodExpenses.reduce((sum,entry)=>sum+Math.round(Number(entry.amount||0)*100),0);
 const cashBalanceCents=fundLoads.reduce((sum,load)=>cashPeriod==='alltime'||load.date<=cashPeriodEnd?sum+Math.round(Number(load.amount||0)*100):sum,0)-entries.reduce((sum,entry)=>cashPeriod==='alltime'||entry.date<=cashPeriodEnd?sum+Math.round(Number(entry.amount||0)*100):sum,0);
 const cashMetricDetails={
  funds:{title:'Petty-cash funds',value:fmtKes(periodFundsCents/100),note:`${periodFundLoads.length} fund loads in selected period`,icon:Wallet,tone:'green'},
  expenses:{title:'Petty-cash expenses',value:fmtKes(periodExpensesCents/100),note:`${periodExpenses.length} expenses in selected period`,icon:Activity,tone:'amber'},
  balance:{title:'Petty-cash balance',value:fmtKes(cashBalanceCents/100),note:`Balance through ${cashPeriod==='alltime'?'all time':fmt(cashPeriodEnd)}${cashBalanceCents<0?` · overdrawn by ${fmtKes(Math.abs(cashBalanceCents)/100)}`:''}`,icon:Wallet,tone:cashBalanceCents<0?'purple':'green'},
 }[cashMetric];
 return <div className="finance-page data-register">
  {section==='overview'&&<>
   <div className="page-intro"><div><p className="eyebrow">MONEY MANAGEMENT</p><h1>Overview</h1><p className="muted">Invoice totals and petty-cash position.</p></div></div>
   <div className="stats-grid finance-summary">
    <FinanceOverviewCard title="Total invoiced" value={invoicesLoading?'…':fmtKes(invoiceTotalCents/100)} note={invoicesLoading?'Loading invoices':`${periodInvoices.length} invoices in selected period`} icon={FileText} tone="navy" period={invoicePeriod} onPeriodChange={setInvoicePeriod} periodMonth={invoiceMonth} onPeriodMonthChange={setInvoiceMonth} periodDay={invoiceDay} onPeriodDayChange={setInvoiceDay} weekDays={weekDays} footer={!invoicesLoading&&<div className="invoice-status-breakdown">{invoiceStatusSummary.map(status=><div key={status.label}><span className={`invoice-status-label ${status.className}`}>{status.label}</span><strong>{fmtKes(status.totalCents/100)}</strong><small>{status.invoices.length} invoices</small></div>)}</div>}/>
    <FinanceOverviewCard {...cashMetricDetails} value={pettyCashLoading||fundLoadsLoading?'…':cashMetricDetails.value} note={pettyCashLoading||fundLoadsLoading?'Loading cash records':cashMetricDetails.note} period={cashPeriod} onPeriodChange={setCashPeriod} periodMonth={cashMonth} onPeriodMonthChange={setCashMonth} periodDay={cashDay} onPeriodDayChange={setCashDay} weekDays={weekDays} selectedOption={cashMetric} options={[{value:'funds',label:'Funds'},{value:'expenses',label:'Expenses'},{value:'balance',label:'Balance'}]} onOptionChange={setCashMetric}/>
   </div>
   <div className="finance-links">
    <section className="panel finance-link-card"><div className="finance-link-icon"><Wallet size={19}/></div><div className="finance-link-copy"><h2>Petty cash</h2><p>Manage fund loads, cash expenses, and the running balance.</p></div><button type="button" className="secondary" onClick={()=>setSection('pettyCash')}>Open petty cash</button></section>
    <section className="panel finance-link-card"><div className="finance-link-icon"><FileText size={19}/></div><div className="finance-link-copy"><h2>Invoices</h2><p>Create, review, and print client invoices.</p></div><button type="button" className="secondary" onClick={()=>setSection('invoices')}>Open invoices</button></section>
   </div>
  </>}
  {section==='pettyCash'&&<>
   <div className="finance-back"><button type="button" className="secondary" onClick={()=>setSection('overview')}>Back to overview</button></div>
   <PettyCashPage entries={entries} fundLoads={fundLoads} loading={pettyCashLoading} fundLoadsLoading={fundLoadsLoading} onSave={onSaveEntry} onDelete={onDeleteEntry} onCreateDeleteChallenge={onCreateDeleteChallenge} onLoadFunds={onLoadFunds}/>
  </>}
  {section==='invoices'&&<>
   <div className="finance-back"><button type="button" className="secondary" onClick={()=>setSection('overview')}>Back to overview</button></div>
   <InvoicePage invoices={invoices} loading={invoicesLoading} onSave={onSaveInvoice} onUpdatePayment={onUpdateInvoicePayment}/>
  </>}
 </div>;
}

function Stat({title,value,note,icon:Icon,tone}){
 return <div className="stat-card">
  <div className={`stat-icon ${tone}`}><Icon size={19}/></div>
  <p>{title}</p><strong>{value}</strong><span>{note}</span>
 </div>;
}

function FinanceOverviewCard({title,value,note,icon:Icon,tone,period,onPeriodChange,periodMonth,onPeriodMonthChange,periodDay,onPeriodDayChange,weekDays,options,selectedOption,onOptionChange,footer}){
 return <div className="stat-card finance-stat-card">
  <div className="finance-stat-top"><div className={`stat-icon ${tone}`}><Icon size={19}/></div><div className="finance-period-selectors">
   <label className="finance-period-select"><span>Period</span><select aria-label={`${title} period`} value={period} onChange={event=>onPeriodChange(event.target.value)}><option value="month">By month</option><option value="week">This week</option><option value="alltime">All time</option></select></label>
   {period==='month'&&<label className="finance-period-select"><span>Month</span><input aria-label={`${title} month`} type="month" value={periodMonth} onChange={event=>onPeriodMonthChange(event.target.value)}/></label>}
   {period==='week'&&<label className="finance-period-select"><span>Day</span><select aria-label={`${title} day`} value={periodDay} onChange={event=>onPeriodDayChange(event.target.value)}>{weekDays.map(day=><option key={day.value} value={day.value}>{day.label}</option>)}</select></label>}
  </div></div>
  {options&&<div className="finance-stat-options" role="group" aria-label="Petty-cash metric">{options.map(option=><button type="button" key={option.value} className={selectedOption===option.value?'selected':''} aria-pressed={selectedOption===option.value} onClick={()=>onOptionChange(option.value)}>{option.label}</button>)}</div>}
  <p>{title}</p><strong>{value}</strong><span>{note}</span>{footer}
 </div>;
}

function InvoicePage({invoices,loading,onSave,onUpdatePayment,department='General'}){
 const emptyForm=()=>department==='AC'
  ?({paymentStatus:'Pending Payment',invoiceDate:today(),dueDate:'',clientName:'',clientContact:'',clientEmail:'',billingAddress:'',paymentTerms:'payment : cash in Advance',bankName:'',payBillNumber:'',accountNumber:'',taxRate:'0',lineItems:[{model:'',description:'',quantity:'1',unitPrice:''}]})
  :({paymentStatus:'Pending Payment',invoiceDate:today(),dueDate:'',clientName:'',clientContact:'',clientEmail:'',billingAddress:'',paymentTerms:'Due on receipt',bankName:'',payBillNumber:'',accountNumber:'',taxRate:'0',lineItems:[{model:'',description:'',quantity:'1',unitPrice:''}]});
 const [form,setForm]=useState(emptyForm);
 const [showForm,setShowForm]=useState(false);
 const [editingId,setEditingId]=useState(null);
 const [viewingInvoice,setViewingInvoice]=useState(null);
 const [search,setSearch]=useState('');
 const [invoiceOutput,setInvoiceOutput]=useState('print');
 const [pdfBusy,setPdfBusy]=useState(false);
 const [pdfError,setPdfError]=useState('');
 const [busy,setBusy]=useState(false);
 const [updatingPaymentIds,setUpdatingPaymentIds]=useState(()=>new Set());
 const [paymentConfirmation,setPaymentConfirmation]=useState(null);
 const [addItemStep,setAddItemStep]=useState('');
 const [selectedItemName,setSelectedItemName]=useState('');
 const subtotalCents=form.lineItems.reduce((sum,item)=>sum+Math.round((Number(item.quantity)||0)*(Number(item.unitPrice)||0)*100),0);
 const taxCents=Math.round(subtotalCents*(Number(form.taxRate)||0)/100);
 const searchTerm=search.trim().toLowerCase();
 const departmentInvoices=invoices.filter(invoice=>department==='AC' ? invoice.department==='AC' : invoice.department!=='AC');
 const acItemNames=[...new Set(form.lineItems.map(item=>String(item.model||'').trim()).filter(Boolean))];
 const visibleInvoices=departmentInvoices.filter(invoice=>!searchTerm||[invoice.invoiceNumber,invoice.paymentStatus,invoice.invoiceDate,invoice.clientName,invoice.clientContact,invoice.clientEmail,invoice.billingAddress,invoice.bankName,invoice.payBillNumber,invoice.accountNumber,invoice.total,fmtKes(invoice.total),invoice.createdBy].some(value=>String(value??'').toLowerCase().includes(searchTerm)));
 const change=(field,value)=>setForm(current=>({...current,[field]:value}));
 const updateLine=(index,field,value)=>setForm(current=>({...current,lineItems:current.lineItems.map((item,itemIndex)=>itemIndex===index?{...item,[field]:value}:item)}));
 const addLine=()=>setForm(current=>({...current,lineItems:[...current.lineItems,{model:'',description:'',quantity:'1',unitPrice:''}]}));
 const addDescriptionForItem=itemName=>setForm(current=>{
  const lineItems=[...current.lineItems];
  const index=lineItems.map(item=>String(item.model||'').trim()).lastIndexOf(itemName);
  if(index<0)return current;
  lineItems.splice(index+1,0,{model:itemName,description:'',quantity:'',unitPrice:''});
  return {...current,lineItems};
 });
 const beginAddItem=()=>{
  setSelectedItemName(acItemNames[acItemNames.length-1]||'');
  setAddItemStep('choose');
 };
 const createAcItem=()=>{
  addLine();
  setAddItemStep('');
 };
 const createAcDescription=()=>{
  addDescriptionForItem(selectedItemName);
  setAddItemStep('');
 };
 const removeLine=index=>setForm(current=>({...current,lineItems:current.lineItems.filter((_,itemIndex)=>itemIndex!==index)}));
 const closeForm=()=>{setShowForm(false);setEditingId(null);setAddItemStep('');setForm(emptyForm());};
 const editInvoice=invoice=>{
  setEditingId(invoice.id);
  setForm({
   paymentStatus:invoice.paymentStatus||'Pending Payment',
   invoiceDate:invoice.invoiceDate||today(),
   dueDate:invoice.dueDate||'',
   clientName:invoice.clientName||'',
   clientContact:invoice.clientContact||'',
   clientEmail:invoice.clientEmail||'',
   billingAddress:invoice.billingAddress||'',
   paymentTerms:invoice.paymentTerms||'Due on receipt',
   bankName:invoice.bankName||'',
   payBillNumber:invoice.payBillNumber||'',
   accountNumber:invoice.accountNumber||'',
   taxRate:String(invoice.taxRate||0),
   lineItems:(invoice.lineItems||[]).length?invoice.lineItems.map(item=>({model:item.model||'',description:item.description||'',quantity:String(item.quantity||1),unitPrice:String(item.unitPrice||0)})):[{model:'',description:'',quantity:'1',unitPrice:''}],
  });
  setViewingInvoice(null);
  setShowForm(true);
 };
 const savePaymentStatus=async(invoice,paymentStatus)=>{
  setUpdatingPaymentIds(current=>new Set(current).add(invoice.id));
  try{
   return await onUpdatePayment(invoice.id,paymentStatus);
  }finally{
   setUpdatingPaymentIds(current=>{const next=new Set(current);next.delete(invoice.id);return next;});
  }
 };
 const updatePaymentStatus=(invoice,paymentStatus)=>{
  if(paymentStatus==='Already Paid'){
   setPaymentConfirmation(invoice);
   return;
  }
  void savePaymentStatus(invoice,paymentStatus);
 };
 const confirmPayment=async()=>{
  if(!paymentConfirmation)return;
  const saved=await savePaymentStatus(paymentConfirmation,'Already Paid');
  if(saved)setPaymentConfirmation(null);
 };
 const handleInvoiceOutput=async()=>{
  if(invoiceOutput==='print'){window.print();return;}
  setPdfError('');
  setPdfBusy(true);
  try{const {downloadInvoicePdf}=await import('./invoicePdf');await downloadInvoicePdf(viewingInvoice);}
  catch(error){console.error(error);setPdfError(`Could not download invoice PDF: ${error instanceof Error?error.message:String(error)}`);}
  finally{setPdfBusy(false);}
 };
 const submit=async(event)=>{
  event.preventDefault();
  setBusy(true);
  try{
   const saved=await onSave({
    department,
    paymentStatus:form.paymentStatus,
    invoiceDate:form.invoiceDate,
    dueDate:form.dueDate,
    clientName:form.clientName.trim(),
    clientContact:department==='AC'?(form.clientContact.trim()||'N/A'):form.clientContact.trim(),
    clientEmail:department==='AC'?'':form.clientEmail.trim(),
    billingAddress:department==='AC'?(form.billingAddress.trim()||'N/A'):form.billingAddress.trim(),
    paymentTerms:department==='AC'?'payment : cash in Advance':form.paymentTerms.trim(),
    bankName:form.bankName.trim(),
    payBillNumber:form.payBillNumber.trim(),
    accountNumber:form.accountNumber.trim(),
    currency:'KES',
    taxRate:Number(form.taxRate),
    lineItems:form.lineItems.map(item=>({model:department==='AC'?item.model.trim():'',description:item.description.trim(),quantity:Number(item.quantity),unitPrice:Number(item.unitPrice)})),
   },editingId);
   if(saved){closeForm();setViewingInvoice(saved);}
  }finally{setBusy(false);}
 };
 return <div className="data-register invoice-page">
  <div className="page-intro"><div><p className="eyebrow">{department==='AC'?'AC CLIENT BILLING':'CLIENT BILLING'}</p><h1>Invoices</h1><p className="muted">{department==='AC'?'Create, view, and print AC client invoices.':'Create, view, and print client invoices.'}</p></div><button type="button" className="primary" onClick={()=>setShowForm(true)}><Plus size={17}/> Create invoice</button></div>
  <div className="panel table-panel data-table">
   <div className="table-toolbar"><label className="search-box"><Search size={16}/><input type="search" aria-label="Search invoices" placeholder="Search invoice number, client, contact, amount…" value={search} onChange={event=>setSearch(event.target.value)}/></label><span className="muted">{visibleInvoices.length} of {departmentInvoices.length} invoices</span></div>
   {loading?<div className="empty">Loading invoices…</div>:departmentInvoices.length===0?<Empty text={department==='AC'?'No AC invoices have been created yet.':'No invoices have been created yet.'}/>:visibleInvoices.length===0?<Empty text="No invoices match your search."/>:
    <div className="table-scroll"><table className="invoice-register-table"><thead><tr><th>Invoice number</th><th>Invoice date</th><th>Client</th><th>Contact</th><th>Total</th><th>Payment confirmation</th><th>Created by</th><th>Actions</th></tr></thead><tbody>
     {visibleInvoices.map(invoice=><tr key={invoice.id} className="invoice-register-row" tabIndex={0} aria-label={`View invoice ${invoice.invoiceNumber}`} onClick={()=>setViewingInvoice(invoice)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();setViewingInvoice(invoice);}}}>
      <td><strong className="job-number">{invoice.invoiceNumber}</strong></td><td>{fmt(invoice.invoiceDate)}</td><td>{invoice.clientName}</td><td>{invoice.clientContact}</td><td><strong>{fmtKes(invoice.total)}</strong></td>
      <td onClick={event=>event.stopPropagation()}><button type="button" className={`invoice-payment-status ${(invoice.paymentStatus||'Pending Payment')==='Already Paid'?'paid':'pending'}`} aria-label={`Payment status for ${invoice.invoiceNumber}: ${invoice.paymentStatus||'Pending Payment'}`} title={invoice.paymentStatus==='Already Paid'?'Paid status cannot be changed':'Confirm payment received'} disabled={invoice.paymentStatus==='Already Paid'||updatingPaymentIds.has(invoice.id)} onClick={()=>updatePaymentStatus(invoice,'Already Paid')}>{updatingPaymentIds.has(invoice.id)?'Saving…':invoice.paymentStatus||'Pending Payment'}</button></td>
      <td>{invoice.createdBy||'—'}</td>
      <td onClick={event=>event.stopPropagation()}><div className="action-buttons"><button className="icon-btn" title="Edit invoice for reprinting" aria-label={`Edit invoice ${invoice.invoiceNumber}`} onClick={()=>editInvoice(invoice)}><Settings size={16}/></button></div></td>
     </tr>)}
    </tbody></table></div>}
   <div className="table-foot">Showing {visibleInvoices.length} of {departmentInvoices.length} invoices. Select a row to view or print. <span>Amounts in KES</span></div>
  </div>
  {paymentConfirmation&&<Overlay title="Confirm payment received" className="invoice-payment-confirmation" onClose={()=>setPaymentConfirmation(null)}>
   <p className="muted">Confirm that payment has been received for this invoice.</p>
   <div className="invoice-payment-confirmation-summary"><strong>{paymentConfirmation.invoiceNumber}</strong><span>{paymentConfirmation.clientName}</span><strong>{fmtKes(paymentConfirmation.total)}</strong></div>
   <div className="delete-confirmation-actions"><button type="button" className="secondary" disabled={updatingPaymentIds.has(paymentConfirmation.id)} onClick={()=>setPaymentConfirmation(null)}>Cancel</button><button type="button" className="primary" disabled={updatingPaymentIds.has(paymentConfirmation.id)} onClick={confirmPayment}>{updatingPaymentIds.has(paymentConfirmation.id)?'Saving…':'Confirm as paid'}</button></div>
  </Overlay>}
  {showForm&&<Overlay title={editingId?'Edit client invoice':'Create client invoice'} className="invoice-form-overlay" onClose={closeForm}>
   <form className="panel data-form invoice-form" onSubmit={submit}>
    <div className="invoice-company-banner">{department==='AC'?<img className="invoice-ac-logo" src="/logo.jpeg" alt="Hisense and Googa Electronics"/>:<><strong>Hisense</strong><span>Under Googa Electronics Limited</span><span>Funzi Road Industrial Area, Nairobi</span><span>+25470011311</span></>}</div>
    <div className="data-form-grid">
     <Field label="Invoice date *"><input type="date" required value={form.invoiceDate} onChange={event=>change('invoiceDate',event.target.value)}/></Field>
     {department!=='AC'&&<Field label="Due date"><input type="date" value={form.dueDate} onChange={event=>change('dueDate',event.target.value)}/></Field>}
     <Field label="Payment confirmation"><select value={form.paymentStatus} onChange={event=>change('paymentStatus',event.target.value)}><option>Pending Payment</option><option>Already Paid</option></select></Field>
     <Field label="Client name *"><input required maxLength="120" value={form.clientName} onChange={event=>change('clientName',event.target.value)}/></Field>
     {department!=='AC'&&<><Field label="Client contact *"><input required maxLength="40" value={form.clientContact} onChange={event=>change('clientContact',event.target.value)} placeholder="+254…"/></Field>
     <Field label="Client email"><input type="email" maxLength="160" value={form.clientEmail} onChange={event=>change('clientEmail',event.target.value)}/></Field>
     <Field label="Billing address *" wide><textarea required maxLength="300" rows="2" value={form.billingAddress} onChange={event=>change('billingAddress',event.target.value)}/></Field>
     <Field label="Payment terms *"><input required maxLength="200" value={form.paymentTerms} onChange={event=>change('paymentTerms',event.target.value)}/></Field>
     </>}
     <Field label="VAT rate (%) *"><input type="number" required min="0" max="100" step="0.01" value={form.taxRate} onChange={event=>change('taxRate',event.target.value)}/></Field>
     {department!=='AC'&&<div className="invoice-payment-fields field wide"><span>Payment details (optional)</span><div className="invoice-payment-grid">
      <Field label="Bank"><input maxLength="100" value={form.bankName} onChange={event=>change('bankName',event.target.value)} placeholder="Bank name"/></Field>
      <Field label="PayBill"><input maxLength="40" value={form.payBillNumber} onChange={event=>change('payBillNumber',event.target.value)} placeholder="PayBill number"/></Field>
      <Field label="Account"><input maxLength="80" value={form.accountNumber} onChange={event=>change('accountNumber',event.target.value)} placeholder="Account number"/></Field>
     </div></div>}
     <div className="invoice-line-items field wide">
      <span>{department==='AC'?'Items and descriptions *':'Invoice items *'}</span>
      <div className="invoice-line-list">{form.lineItems.map((item,index)=><div className={`invoice-line-row ${department==='AC'?'ac-invoice-line-row':''}`} key={index}>
      {department==='AC'&&<label>Item<input required maxLength="120" value={item.model} onChange={event=>updateLine(index,'model',event.target.value)} placeholder="Item name"/></label>}
       <label className="invoice-description-field">Description<input required maxLength="240" value={item.description} onChange={event=>updateLine(index,'description',event.target.value)} placeholder="Item or service"/></label>
       <label>Quantity<input type="number" required min="0.01" step="0.01" value={item.quantity} onChange={event=>updateLine(index,'quantity',event.target.value)}/></label>
       <label>{department==='AC'?'Rate (KES)':'Unit price (KES)'}<input type="number" required min="0" step="0.01" value={item.unitPrice} onChange={event=>updateLine(index,'unitPrice',event.target.value)}/></label>
      {department==='AC'&&<label className="ac-invoice-amount-field">Amount (KES)<output>{fmtKes((Number(item.quantity)||0)*(Number(item.unitPrice)||0))}</output></label>}
       <button type="button" className="icon-btn danger" title="Remove invoice item" aria-label="Remove invoice item" disabled={form.lineItems.length===1} onClick={()=>removeLine(index)}><Trash2 size={16}/></button>
      </div>)}</div>
     <button type="button" className="secondary invoice-add-line" onClick={department==='AC'?beginAddItem:addLine}><Plus size={15}/> Add item</button>
     {department==='AC'&&addItemStep==='choose'&&<div className="ac-add-item-choice"><span>What would you like to add?</span><button type="button" className="secondary" onClick={createAcItem}>Item</button><button type="button" className="secondary" disabled={!selectedItemName} onClick={createAcDescription}>Description{selectedItemName?` under ${selectedItemName}`:''}</button><button type="button" className="link" onClick={()=>setAddItemStep('')}>Cancel</button></div>}
     </div>
    </div>
    <div className="invoice-form-totals"><span>Subtotal <strong>{fmtKes(subtotalCents/100)}</strong></span><span>VAT ({Number(form.taxRate)||0}%) <strong>{fmtKes(taxCents/100)}</strong></span><span className="invoice-grand-total">Total <strong>{fmtKes((subtotalCents+taxCents)/100)}</strong></span></div>
    <div className="form-actions"><span className="muted tiny">{editingId?'The existing invoice number will be kept.':'Invoice number will be generated automatically.'}</span><div className="data-form-actions"><button type="button" className="secondary" disabled={busy} onClick={closeForm}>Cancel</button><button className="primary" disabled={busy}>{busy?(editingId?'Saving…':'Creating…'):(editingId?'Save and prepare reprint':'Create invoice')}</button></div></div>
   </form>
  </Overlay>}
  {viewingInvoice&&<Overlay title={`Invoice ${viewingInvoice.invoiceNumber}`} className="invoice-preview-overlay" onClose={()=>setViewingInvoice(null)}>
   <InvoiceDocument invoice={viewingInvoice}/>
   {pdfError&&<div className="error invoice-pdf-error" role="alert">{pdfError}</div>}
   <div className="invoice-print-actions"><button type="button" className="secondary" onClick={()=>editInvoice(viewingInvoice)}><Settings size={16}/> Edit</button><button type="button" className="secondary" onClick={()=>setViewingInvoice(null)}>Close</button><label className="invoice-output-select">Output<select value={invoiceOutput} onChange={event=>{setInvoiceOutput(event.target.value);setPdfError('');}}><option value="print">Print invoice</option><option value="pdf">Download PDF</option></select></label><button type="button" className="primary" disabled={pdfBusy} onClick={handleInvoiceOutput}>{pdfBusy?'Preparing PDF…':invoiceOutput==='pdf'?'Download PDF':'Print invoice'}</button></div>
  </Overlay>}
 </div>;
}

function InvoiceDocument({invoice}){
 if(invoice.department==='AC') return <ACInvoiceDocument invoice={invoice}/>;
 return <article className="invoice-document">
  <header className="invoice-document-header">
   <div className="invoice-company-banner"><strong>Hisense</strong><span>Under Googa Electronics Limited</span><span>Funzi Road Industrial Area, Nairobi</span><span>+25470011311</span></div>
   <div className="invoice-document-title"><h1>INVOICE</h1><strong>{invoice.invoiceNumber}</strong></div>
  </header>
  <div className="invoice-client-details">
   <div><h2>Bill to</h2><strong>{invoice.clientName}</strong><span>{invoice.clientContact}</span>{invoice.clientEmail&&<span>{invoice.clientEmail}</span>}<span>{invoice.billingAddress}</span></div>
   <div><h2>Invoice details</h2><span>Invoice date: {fmt(invoice.invoiceDate)}</span>{invoice.dueDate&&<span>Due date: {fmt(invoice.dueDate)}</span>}<span>Currency: {invoice.currency}</span><span>Payment: {invoice.paymentStatus||'Pending Payment'}</span></div>
  </div>
  <div className="table-scroll invoice-document-table"><table><thead><tr><th>Description</th><th>Quantity</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>
   {invoice.lineItems.map((item,index)=><tr key={`${item.description}-${index}`}><td>{item.description}</td><td>{item.quantity}</td><td>{fmtKes(item.unitPrice)}</td><td>{fmtKes(Math.round(item.quantity*item.unitPrice*100)/100)}</td></tr>)}
  </tbody></table></div>
  <div className="invoice-document-totals"><span>Subtotal<strong>{fmtKes(invoice.subtotal)}</strong></span><span>VAT ({invoice.taxRate}%)<strong>{fmtKes(invoice.taxAmount)}</strong></span><span className="invoice-grand-total">Total<strong>{fmtKes(invoice.total)}</strong></span></div>
  <div className="invoice-payment-grid">
   <section className="invoice-payment-terms"><h2>Payment terms</h2><p>{invoice.paymentTerms}</p></section>
   {(invoice.bankName||invoice.payBillNumber||invoice.accountNumber)&&<section className="invoice-payment-details"><h2>Payment details</h2>
    {invoice.bankName&&<p><span>Bank</span><strong>{invoice.bankName}</strong></p>}
    {invoice.payBillNumber&&<p><span>PayBill</span><strong>{invoice.payBillNumber}</strong></p>}
    {invoice.accountNumber&&<p><span>Account</span><strong>{invoice.accountNumber}</strong></p>}
   </section>}
  </div>
  <section className="invoice-confirmation">
   <h2>Confirmation</h2>
   <div className="invoice-confirmation-fields">
    <div className="invoice-signature-area"><span>Authorized signature</span><div className="invoice-signature-line"/><small>Name / Date</small></div>
    <div className="invoice-stamp-area"><span>Company rubber stamp</span></div>
   </div>
  </section>
  <footer className="invoice-footer">Thank you for your business.</footer>
 </article>;
}

function ACInvoiceDocument({invoice}) {
  return <article className="invoice-document ac-invoice-document">
   <header className="ac-invoice-header">
    <img className="ac-invoice-logo" src="/logo.jpeg" alt="Hisense and Googa Electronics"/>
    <address><strong>GOOGA ELECTRONICS FUNZI RD,</strong><span>Nairobi</span><strong>P.O.BOX 16174-00610,</strong><strong>Servicemanager@googa.co.ke</strong></address>
   </header>
   <div className="ac-invoice-meta"><strong>CLIENT: <span>{invoice.clientName}</span></strong><strong>DATE: <span>{fmtAcDate(invoice.invoiceDate)}</span></strong></div>
   <div className="ac-invoice-title">PERFORM INVOICE</div>
   <div className="table-scroll ac-invoice-table ac-invoice-screen-table">
    <table>
     <thead><tr><th>SN</th><th>ITEM</th><th>DESCRIPTION</th><th>QTY</th><th>RATE</th><th>AMOUNT</th></tr></thead>
     <tbody>
      {invoice.lineItems.map((item,index)=>{
       const model=(item.model||'');
       const previousModel=index>0?(invoice.lineItems[index-1].model||''):null;
       const mergesModel=index===0||model!==previousModel;
       let rowSpan=1;
       if(mergesModel){
        for(let next=index+1;next<invoice.lineItems.length&&((invoice.lineItems[next].model||'')===model);next++)rowSpan++;
       }
       return <tr key={`${item.description}-${index}`}>
        <td>{index+1}</td>
        {mergesModel&&<td className="ac-item-cell" rowSpan={rowSpan}>{model}</td>}
        <td className="ac-description-cell">{item.description}</td>
        <td>{item.quantity}</td>
        <td>{fmtKes(item.unitPrice).replace('KES ','')}</td>
        <td>{fmtKes(Math.round(item.quantity*item.unitPrice*100)/100).replace('KES ','')}</td>
       </tr>;
      })}
     </tbody>
    </table>
   </div>
   <div className="ac-invoice-table ac-invoice-print-table">
    <table>
     <thead><tr><th>SN</th><th>ITEM</th><th>DESCRIPTION</th><th>QTY</th><th>RATE</th><th>AMOUNT</th></tr></thead>
     <tbody>{invoice.lineItems.map((item,index)=><tr key={`${item.description}-${index}`}>
      <td>{index+1}</td><td className="ac-item-cell">{item.model||''}</td><td className="ac-description-cell">{item.description}</td><td>{item.quantity}</td><td>{fmtKes(item.unitPrice).replace('KES ','')}</td><td>{fmtKes(Math.round(item.quantity*item.unitPrice*100)/100).replace('KES ','')}</td>
     </tr>)}</tbody>
    </table>
   </div>
   <div className="ac-invoice-subtotal"><strong>SUB TOTAL</strong><strong>{fmtKes(invoice.subtotal).replace('KES ','')}</strong></div>
   <div className="ac-invoice-warranty ac-invoice-conditions">
    <h3>Conditions</h3>
    <p><b>[ ]</b><span>We offer one free service and maintenance after 3 months</span></p>
    <p><b>[ ]</b><span>Hisense provides 2 years warranty for the product (NB: The warranty becomes null and void if installation is done by other than Hisense technicians)</span></p>
    <p><b>[ ]</b><span>Incase of any changes in materials after the quotation is provided, then the client provides extra charges</span></p>
    <p><b>[ ]</b><span>The quotation is only valid for 15 days</span></p>
   </div>
   <section className="ac-invoice-payment-details">
     <h3>Payment details</h3>
     <div className="ac-invoice-payment-grid">
       <div className="ac-payment-card"><span className="ac-payment-method">PAYBILL</span><p><strong>PayBill number</strong><b>247247</b></p><p><strong>Account number</strong><b>113221</b></p><span className="ac-payment-account">GOOGA SERVICE</span></div>
       <div className="ac-payment-card"><span className="ac-payment-method">EQUITY BANK</span><p><strong>Account number</strong><b>1290287994125</b></p><span className="ac-payment-account">GOOGA SERVICE</span></div>
     </div>
   </section>
  </article>;
}

function Dashboard({records,counts,loading,setPage,setSearch,onEdit}){
 const jobs=records.filter(r=>r.recordType!=='gatePass'); const recent=[...jobs].sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||''))); const week=jobs.filter(r=>hasNoReceivedDate(r)||isSameWeek(r.date)); const month=jobs.filter(r=>hasNoReceivedDate(r)||isSameMonth(r.date)); const weekCounts=summarizeJobStatuses(week); const monthCounts=summarizeJobStatuses(month);
 return <>
  <div className="welcome-row">
   <div><p className="eyebrow">OVERVIEW</p><p className="muted">Track repair records, follow up pending work and monitor collections.</p></div>
   <button className="primary" onClick={()=>setPage('new')}><Plus size={17}/> Register new record</button>
  </div>
  <section className="dashboard-overview panel">
   <div className="dashboard-overview-head">
    <div><p className="eyebrow">OVERVIEW</p><h3>Service record counts</h3></div>
    <div className="dashboard-overview-total"><strong className="dashboard-count-badge total">{counts.total}</strong><span>Total job cards</span></div>
    <button className="text-action" onClick={()=>setPage('records')}>View all records →</button>
   </div>
   <div className="dashboard-overview-counts">
    <div className="dashboard-overview-count ready"><span>Ready</span><strong className="dashboard-count-badge">{counts.ready}</strong><small>{counts.collection} pending collection</small></div>
    <div className="dashboard-overview-count pending"><span>Pending</span><strong className="dashboard-count-badge">{counts.pending}</strong><small>Awaiting action</small></div>
    <div className="dashboard-overview-count spares"><span>Waiting for spare parts</span><strong className="dashboard-count-badge">{counts.spares}</strong><small>Parts required</small></div>
    <div className="dashboard-overview-count collected"><span>Collected</span><strong className="dashboard-count-badge">{counts.collected}</strong><small>Jobs collected</small></div>
    <div className="dashboard-overview-count replaced"><span>Replaced with new</span><strong className="dashboard-count-badge">{counts.replaced}</strong><small>Replacement issued</small></div>
   </div>
  </section>
  <div className="two-col">
   <div className="panel"><div className="panel-head"><div><h3>Recent records</h3><p className="muted">Latest jobs added to the system</p></div><button className="text-action" onClick={()=>setPage('records')}>See register →</button></div>{loading?<div className="empty">Loading records…</div>:recent.length===0?<Empty text="No records have been registered yet."/>:<div className="recent-list">{recent.map(r=><button className="recent-row" key={r.id} onClick={()=>onEdit(r)}><div className="job-icon"><Wrench size={17}/></div><div className="recent-main"><strong>{r.jobCard}</strong><span>{r.model} · {r.issue}</span></div><div className="recent-right"><StatusBadge status={r.status} category={r.readyCategory}/><small>{receivedDateDisplay(r)}</small></div></button>)}</div>}</div>
   <div className="panel report-preview"><div className="panel-head"><div><h3>Reporting snapshot</h3><p className="muted">Received date · N/A included in both periods</p></div><BarChart3 size={19} className="muted-icon"/></div><div className="period-block"><div><span>This week</span><strong>{week.length}</strong></div><span className="period-detail">{weekCounts.ready} ready · {weekCounts.collection} pending collection · {weekCounts.pending} pending · {weekCounts.spares} spares · {weekCounts.collected} collected · {weekCounts.replaced} replaced</span></div><div className="period-block"><div><span>This month</span><strong>{month.length}</strong></div><span className="period-detail">{monthCounts.ready} ready · {monthCounts.collection} pending collection · {monthCounts.pending} pending · {monthCounts.spares} spares · {monthCounts.collected} collected · {monthCounts.replaced} replaced</span></div><button className="secondary full" onClick={()=>setPage('reports')}>Open detailed reports</button></div>
  </div>
 </>
}
function StatusBadge({status,category}){const cls=status==='Pending'?'pending':status==='Ready'?'ready':status==='Collected'?'collected':status==='Replaced with new'?'replaced':'spares';return <span className={`badge ${cls}`}>{status==='Waiting-Spare'?'Waiting for spares':status}{status==='Ready'&&category?` · ${category}`:''}</span>}
function Empty({text}){return <div className="empty"><div className="empty-icon"><ClipboardList size={22}/></div><strong>Nothing to show</strong><span>{text}</span></div>}
function RecordForm({initial,itemTypes,onCreateItemType,onDeleteItemType,onSave,onCancel,overlay=false}){
 const emptyForm=recordType=>({gatePassNumber:'',jobCard:'',date:today(),dateReceivedNA:false,model:'',replacementModel:'',itemType:'',serial:'',collectionDate:today(),destination:'',clientName:'',customerName:'',issue:'',status:'Pending',readyCategory:'Pending Collection',contact:'',technician:'',remarks:'',recordType});
 const [form,setForm]=useState(()=>({...emptyForm('jobCard'),...(initial||{}),recordType:initial?.recordType==='gatePass'?'gatePass':'jobCard'}));
 const [busy,setBusy]=useState(false);
 const [keepAdding,setKeepAdding]=useState(false);
 const [allowDuplicateNumber,setAllowDuplicateNumber]=useState(false);
 const [formResetKey,setFormResetKey]=useState(0);
 const change=(key,value)=>setForm(current=>({...current,[key]:value}));
 const isGatePass=form.recordType==='gatePass';
 const submit=async(event)=>{
  event.preventDefault();
  setBusy(true);
  try{
   const data=isGatePass
    ?{recordType:'gatePass',gatePassNumber:form.gatePassNumber.trim(),model:form.model.trim(),itemType:form.itemType.trim(),serial:form.serial.trim(),collectionDate:form.collectionDate,destination:form.destination.trim(),clientName:form.clientName.trim()}
    :{recordType:'jobCard',jobCard:form.jobCard.trim(),date:form.dateReceivedNA?'':form.date,dateReceivedNA:form.dateReceivedNA,model:form.model.trim(),replacementModel:form.status==='Replaced with new'?form.replacementModel.trim():'',itemType:form.itemType.trim(),serial:form.serial.trim(),issue:form.issue.trim(),status:form.status,readyCategory:form.status==='Ready'?form.readyCategory:'',contact:form.contact.trim(),technician:form.technician.trim(),customerName:form.customerName.trim()};
   const saved=await onSave({...data,allowDuplicateNumber},initial?.id,keepAdding);
   if(saved&&keepAdding&&!initial){
    setForm(emptyForm(data.recordType));
    setAllowDuplicateNumber(false);
    setFormResetKey(current=>current+1);
    window.scrollTo({top:0,behavior:'smooth'});
   }
  }finally{setBusy(false);}
 };
 const formElement=<form className="panel record-form" onSubmit={submit}>
  {!initial&&<div className="segmented record-type-tabs" role="group" aria-label="Record category">
   <button type="button" className={!isGatePass?'selected':''} aria-pressed={!isGatePass} onClick={()=>change('recordType','jobCard')}>Job card</button>
   <button type="button" className={isGatePass?'selected':''} aria-pressed={isGatePass} onClick={()=>change('recordType','gatePass')}>Gate pass</button>
  </div>}
  <div className="form-section-title"><span>01</span><div><h3>{isGatePass?'Gate pass details':'Job information'}</h3><p>{isGatePass?'Collection and destination details':'Reference and product details'}</p></div></div>
  <div className="form-grid">
   {isGatePass?<>
    <ItemTypeField key={formResetKey} itemTypes={itemTypes} value={form.itemType} onChange={value=>change('itemType',value)} onCreateItemType={onCreateItemType} onDeleteItemType={onDeleteItemType}/>
    <Field label="Gate pass number *"><input required value={form.gatePassNumber} onChange={event=>change('gatePassNumber',event.target.value)} placeholder="Gate pass number"/></Field>
    <Field label="Model number *"><input required value={form.model} onChange={event=>change('model',event.target.value)} placeholder="Model number"/></Field>
    <Field label="Serial number *"><input required value={form.serial} onChange={event=>change('serial',event.target.value)} placeholder="Serial number"/></Field>
    {isTvItem(form.itemType)&&<LabelScanButton onResult={({model,serial})=>setForm(current=>({...current,...(model&&{model}),...(serial&&{serial})}))}/>}
    <Field label="Date of collection *"><input required type="date" value={form.collectionDate} onChange={event=>change('collectionDate',event.target.value)}/></Field>
    <Field label="Destination *"><input required value={form.destination} onChange={event=>change('destination',event.target.value)} placeholder="Destination"/></Field>
    <Field label="Client name *"><input required value={form.clientName} onChange={event=>change('clientName',event.target.value)} placeholder="Client name"/></Field>
   </>:<>
    <Field label="Job card number *"><input required value={form.jobCard} onChange={event=>change('jobCard',event.target.value)} placeholder="e.g. SC-2026-001"/></Field>
    <div className="field">
     <span>Date received</span>
     <div className="date-received-control"><input aria-label="Date received" required={!form.dateReceivedNA} disabled={form.dateReceivedNA} type="date" value={form.date} onChange={event=>change('date',event.target.value)}/><label className="date-na-toggle"><input aria-label="Date received is not available" type="checkbox" checked={form.dateReceivedNA} onChange={event=>{const checked=event.target.checked;change('dateReceivedNA',checked);if(checked)change('date','');}}/><span>N/A</span></label></div>
    </div>
    <ItemTypeField key={formResetKey} itemTypes={itemTypes} value={form.itemType} onChange={value=>change('itemType',value)} onCreateItemType={onCreateItemType} onDeleteItemType={onDeleteItemType}/>
    <Field label="Product model *"><input required value={form.model} onChange={event=>change('model',event.target.value)} placeholder="e.g. 65A6K"/></Field>
    <Field label="Serial number"><input value={form.serial} onChange={event=>change('serial',event.target.value)} placeholder="Enter serial number"/></Field>
    {isTvItem(form.itemType)&&<LabelScanButton onResult={({model,serial})=>setForm(current=>({...current,...(model&&{model}),...(serial&&{serial})}))}/>}
    <Field label="Issue / reported fault *" wide><textarea required rows="3" value={form.issue} onChange={event=>change('issue',event.target.value)} placeholder="Describe the reported issue…"/></Field>
   </>}
  </div>
  {!isGatePass&&<>
   <div className="form-divider"/>
   <div className="form-section-title"><span>02</span><div><h3>Contact and progress</h3><p>Customer contact and current work status</p></div></div>
   <div className="form-grid">
    <Field label="Customer contact *"><input required value={form.contact} onChange={event=>change('contact',event.target.value)} placeholder="Phone number"/></Field>
    <Field label="Current status *"><select value={form.status} onChange={event=>change('status',event.target.value)}>{STATUSES.map(status=><option key={status}>{status}</option>)}</select></Field>
    {form.status==='Ready'&&<Field label="Ready category *"><select value={form.readyCategory} onChange={event=>change('readyCategory',event.target.value)}>{READY_TYPES.map(category=><option key={category}>{category}</option>)}</select></Field>}
    {form.status==='Replaced with new'&&<Field label="New item model *"><input required value={form.replacementModel} onChange={event=>change('replacementModel',event.target.value)} placeholder="Model of the item given out"/></Field>}
    <Field label="Assigned technician"><input value={form.technician} onChange={event=>change('technician',event.target.value)} placeholder="Optional"/></Field>
    <Field label="Customer name"><input maxLength="120" value={form.customerName} onChange={event=>change('customerName',event.target.value)} placeholder="Customer name"/></Field>
   </div>
  </>}
  <div className="form-actions"><div className="record-form-options"><div className="record-continue-option"><button type="button" role="switch" aria-checked={allowDuplicateNumber} aria-label="Allow duplicate record number" className={`record-continue-toggle ${allowDuplicateNumber?'enabled':''}`} onClick={()=>setAllowDuplicateNumber(value=>!value)}><span/></button><span>Allow an existing {isGatePass?'gate pass':'job card'} number for this save</span></div>{!initial&&!overlay&&<div className="record-continue-option"><button type="button" role="switch" aria-checked={keepAdding} aria-label="Add another record after saving" className={`record-continue-toggle ${keepAdding?'enabled':''}`} onClick={()=>setKeepAdding(value=>!value)}><span/></button><span>Add another record after saving</span></div>}<span className="muted tiny">Records save directly to MongoDB.</span></div><div className="data-form-actions">{overlay&&<button className="secondary" type="button" onClick={onCancel}>Cancel</button>}<button className="primary" disabled={busy}>{busy?'Saving…':initial?'Save changes':isGatePass?'Save gate pass':'Save job card'}</button></div></div>
 </form>;
 if(overlay)return <Overlay title={`Edit ${isGatePass?'gate pass':'job card'}`} onClose={onCancel}>{formElement}</Overlay>;
 return <div className="form-page"><div className="page-intro"><div><p className="eyebrow">RECORD INTAKE</p><h1>{initial?`Update ${isGatePass?'gate pass':'job card'}`:'Register a new record'}</h1><p className="muted">Choose a record category and complete its required details.</p></div><button className="secondary" onClick={onCancel}>Cancel</button></div>{formElement}</div>;
}
function ItemTypeField({itemTypes,value,onChange,onCreateItemType,onDeleteItemType,fieldLabel='Item type *',showDelete=true,noun='item type'}){
 const [open,setOpen]=useState(false);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 const [activeIndex,setActiveIndex]=useState(-1);
 const [deletingType,setDeletingType]=useState('');
 const [deleteBusy,setDeleteBusy]=useState(false);
 const [deleteError,setDeleteError]=useState('');
 const controlRef=useRef(null);
 const name=value.trim();
 const exactMatch=itemTypes.find(type=>type.toLowerCase()===name.toLowerCase());
 const filteredTypes=itemTypes.filter(type=>type.toLowerCase().includes(name.toLowerCase()));
 const canCreate=Boolean(name)&&!exactMatch;
 useEffect(()=>{
  const closeOnOutsideClick=event=>{
   if(!controlRef.current?.contains(event.target))setOpen(false);
  };
  document.addEventListener('pointerdown',closeOnOutsideClick);
  return()=>document.removeEventListener('pointerdown',closeOnOutsideClick);
 },[]);
 const selectType=type=>{
  onChange(type);
  setOpen(false);
  setError('');
  setActiveIndex(-1);
 };
 const createType=async()=>{
  if(!canCreate||saving)return;
  setSaving(true);
  setError('');
  try{
   const createdName=await onCreateItemType(name);
   selectType(createdName);
  }catch(createError){
   setError(createError.message||'Could not create this item type.');
  }finally{setSaving(false);}
 };
 const confirmDeleteType=async()=>{
  if(!deletingType||deleteBusy)return;
  setDeleteBusy(true);
  setDeleteError('');
  try{
   await onDeleteItemType(deletingType);
   if(value.toLowerCase()===deletingType.toLowerCase())onChange('');
   setDeletingType('');
   setOpen(false);
  }catch(deleteTypeError){
   setDeleteError(deleteTypeError.message||'Could not delete this item type.');
  }finally{setDeleteBusy(false);}
 };
 const handleKeyDown=event=>{
  if(event.key==='Escape'){setOpen(false);return;}
  if(event.key==='ArrowDown'){
   event.preventDefault();
   setOpen(true);
   setActiveIndex(index=>Math.min(index+1,filteredTypes.length-1));
  }else if(event.key==='ArrowUp'){
   event.preventDefault();
   setOpen(true);
   setActiveIndex(index=>Math.max(index-1,-1));
  }else if(event.key==='Enter'&&open){
   if(activeIndex>=0&&filteredTypes[activeIndex]){
    event.preventDefault();
    selectType(filteredTypes[activeIndex]);
   }else if(canCreate){
    event.preventDefault();
    createType();
   }else if(exactMatch){
    event.preventDefault();
    selectType(exactMatch);
   }
  }
 };
 return <div className="field">
  <span>{fieldLabel}</span>
  <div className="item-type-autocomplete" ref={controlRef}>
   <input required maxLength="80" role="combobox" aria-label={fieldLabel.replace(' *','')} aria-autocomplete="list" aria-expanded={open} aria-controls="item-type-options" aria-activedescendant={open&&activeIndex>=0?`item-type-option-${activeIndex}`:undefined} value={value} placeholder={`Type or select ${noun==='item type'?'an item type':`a ${noun}`}`} onFocus={()=>setOpen(true)} onChange={event=>{onChange(event.target.value);setOpen(true);setError('');setActiveIndex(-1);}} onKeyDown={handleKeyDown}/>
   {open&&<div className="item-type-dropdown">
    {canCreate&&<button type="button" className="item-type-create-option" disabled={saving} onMouseDown={event=>event.preventDefault()} onClick={createType}><Plus size={15}/><span>{saving?'Creating…':<>Create <strong>“{name}”</strong></>}</span></button>}
    <div id="item-type-options" role="listbox" aria-label="Available item types">
     {filteredTypes.map((type,index)=><div className="item-type-option-row" role="group" key={type}>
      <button type="button" role="option" id={`item-type-option-${index}`} aria-selected={type.toLowerCase()===value.toLowerCase()} className={`item-type-option ${index===activeIndex?'active':''}`} onMouseDown={event=>event.preventDefault()} onClick={()=>selectType(type)}>{type}</button>
      {showDelete&&<button type="button" className="item-type-delete" aria-label={`Delete ${noun} ${type}`} title={`Delete ${type}`} onMouseDown={event=>event.preventDefault()} onClick={()=>{setDeletingType(type);setDeleteError('');}}><Trash2 size={14}/></button>}
     </div>)}
     {!filteredTypes.length&&!canCreate&&<div className="item-type-no-results">No matching {noun}s.</div>}
    </div>
   </div>}
  </div>
  {error&&<p className="error" role="alert">{error}</p>}
  {deletingType&&<Overlay title={`Delete ${noun}?`} className="item-type-delete-dialog" onClose={()=>{if(!deleteBusy)setDeletingType('');}}>
   <p className="muted">Delete <strong>{deletingType}</strong> from the available {noun}s? Entries used by existing records cannot be deleted.</p>
   {deleteError&&<p className="error" role="alert">{deleteError}</p>}
   <div className="delete-confirmation-actions"><button type="button" className="secondary" disabled={deleteBusy} onClick={()=>setDeletingType('')}>Cancel</button><button type="button" className="secondary danger-action" disabled={deleteBusy} onClick={confirmDeleteType}>{deleteBusy?'Deleting…':`Delete ${noun==='item type'?'type':noun}`}</button></div>
  </Overlay>}
 </div>;
}
function LiveBarcodeScanner({onResult,onClose}){
 const videoRef=useRef(null);
 const [status,setStatus]=useState('Starting camera…');
 const [error,setError]=useState('');
 useEffect(()=>{
  let cancelled=false;
  let stream=null;
  let timer=null;
  const canvas=document.createElement('canvas');
  const loop=async()=>{
   const video=videoRef.current;
   if(cancelled||!video)return;
   if(video.videoWidth){
    const scale=Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight));
    canvas.width=Math.round(video.videoWidth*scale);
    canvas.height=Math.round(video.videoHeight*scale);
    const context=canvas.getContext('2d',{willReadFrequently:true});
    context.drawImage(video,0,0,canvas.width,canvas.height);
    try{
     const serial=await decodeSerial(context.getImageData(0,0,canvas.width,canvas.height));
     if(serial&&!cancelled){
      setStatus('Barcode read. Reading the model number…');
      video.pause();
      let model='';
      try{model=await readModelFromFrame(canvas,serial);}catch(modelError){console.error(modelError);}
      if(!cancelled){onResult({serial,model});onClose();}
      return;
     }
    }catch(decodeError){console.error(decodeError);if(!cancelled)setError('Could not start the barcode reader. Use “Upload photo” instead.');return;}
   }
   timer=setTimeout(loop,250);
  };
  (async()=>{
   try{
    if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera access needs a secure (https) connection.');
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});
    if(cancelled){stream.getTracks().forEach(track=>track.stop());return;}
    const video=videoRef.current;
    video.srcObject=stream;
    await video.play();
    setStatus('Point the camera at the barcode on the sticker.');
    loop();
   }catch(cameraError){if(!cancelled)setError(cameraError.name==='NotAllowedError'?'Camera permission was denied. Allow camera access, or use “Upload photo”.':cameraError.message||'Could not open the camera.');}
  })();
  return()=>{cancelled=true;clearTimeout(timer);stream?.getTracks().forEach(track=>track.stop());};
 },[]);
 return <Overlay title="Scan TV barcode" className="barcode-scan-dialog" onClose={onClose}>
  <div className="barcode-scan-view"><video ref={videoRef} playsInline muted/><div className="barcode-scan-guide"/></div>
  {error?<p className="error" role="alert">{error}</p>:<p className="muted tiny" role="status">{status}</p>}
  <div className="delete-confirmation-actions"><button type="button" className="secondary" onClick={onClose}>Cancel</button></div>
 </Overlay>;
}
function LabelScanButton({onResult}){
 const [busy,setBusy]=useState(false);
 const [progress,setProgress]=useState(0);
 const [message,setMessage]=useState('');
 const [live,setLive]=useState(false);
 const inputRef=useRef(null);
 const apply=({model,serial})=>{
  if(!model&&!serial){setMessage('No model or serial number found. Try again closer to the label, or type them in.');return;}
  onResult({model,serial});
  setMessage(`Filled in${model?` model ${model}`:''}${model&&serial?' and':''}${serial?` serial ${serial}`:''}. Please check they are correct.`);
 };
 const scan=async event=>{
  const file=event.target.files?.[0];
  event.target.value='';
  if(!file)return;
  setBusy(true);setProgress(0);setMessage('');
  try{apply(await scanLabel(file,setProgress));}
  catch(error){setMessage(`Could not read the label: ${error.message||'unknown error'}`);}
  finally{setBusy(false);}
 };
 return <div className="field wide label-scan">
  <input ref={inputRef} type="file" accept="image/*" capture="environment" hidden onChange={scan}/>
  <div className="label-scan-actions">
   <button type="button" className="secondary" disabled={busy} onClick={()=>{setMessage('');setLive(true);}}><Camera size={16}/> Scan barcode</button>
   <button type="button" className="secondary" disabled={busy} onClick={()=>inputRef.current?.click()}>{busy?`Reading photo… ${progress}%`:'Upload photo'}</button>
  </div>
  {message&&<p className="muted tiny" role="status">{message}</p>}
  {live&&<LiveBarcodeScanner onResult={apply} onClose={()=>setLive(false)}/>}
 </div>;
}
function Field({label,wide,children}){return <label className={`field ${wide?'wide':''}`}><span>{label}</span>{children}</label>}

function Overlay({title,onClose,children,className='',disableClose=false,autoFocusClose=false}){
 const onCloseRef=useRef(onClose);
 const disableCloseRef=useRef(disableClose);
 const closeTimer=useRef(null);
 const closingRef=useRef(false);
 const [closing,setClosing]=useState(false);
 onCloseRef.current=onClose;
 disableCloseRef.current=disableClose;
 const handleClose=()=>{
  if(closingRef.current||disableCloseRef.current)return;
  closingRef.current=true;
  setClosing(true);
  closeTimer.current=window.setTimeout(()=>onCloseRef.current(),window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:300);
 };
 useEffect(()=>{
  const previousOverflow=document.body.style.overflow;
  const closeOnEscape=event=>{if(event.key==='Escape')handleClose();};
  document.body.style.overflow='hidden';
  document.addEventListener('keydown',closeOnEscape);
  return()=>{document.body.style.overflow=previousOverflow;document.removeEventListener('keydown',closeOnEscape);window.clearTimeout(closeTimer.current);};
 },[]);
 return <div className="overlay-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)handleClose();}}>
  <section className={`overlay-card ${closing?'is-closing':''} ${className}`} role="dialog" aria-modal="true" aria-label={title}>
   <div className="overlay-header"><h2>{title}</h2><button type="button" className="icon-btn" aria-label="Close dialog" autoFocus={autoFocusClose} disabled={disableClose} onClick={handleClose}><X size={19}/></button></div>
   {children}
  </section>
 </div>
}

function PettyCashDeleteVerification({transaction,onCancel,onCreateDeleteChallenge,onDelete,onDeleted}){
 const [password,setPassword]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const submit=async(event)=>{
  event.preventDefault();
  setBusy(true);
  setError('');
  try{
   const currentUser=auth?.currentUser;
   if(!currentUser?.email)throw new Error('Sign in with an email and password to verify petty-cash deletion.');
   const challenge=await onCreateDeleteChallenge(transaction,currentUser);
   await reauthenticateWithCredential(currentUser,EmailAuthProvider.credential(currentUser.email,password));
   await currentUser.getIdToken(true);
   const deleted=await onDelete(transaction,challenge.challengeId,currentUser);
   if(deleted)onDeleted();
   else setError('Deletion did not complete. Enter your password to try again.');
  }catch(submitError){
   setError(submitError.message?.replace(/^Firebase:\s*/,'')||'Verification failed. Try again.');
  }finally{setBusy(false);}
 };
 const amount=(Math.abs(transaction.amountCents)/100).toFixed(2);
 return <form className="panel data-form cash-delete-verification" onSubmit={submit}>
  <div className="petty-cash-entry-intro"><span className="petty-cash-entry-icon"><ShieldCheck size={19}/></span><div><h3>Verify before deletion</h3><p>{transaction.direction} transaction · {transaction.details} · {amount}</p></div></div>
  <Field label="Account password *"><input type="password" required autoComplete="current-password" value={password} onChange={event=>setPassword(event.target.value)} placeholder="Enter your account password"/></Field>
  {error&&<p className="error" role="alert">{error}</p>}
  <div className="form-actions"><span className="muted tiny">Confirm your password to delete this record.</span><div className="data-form-actions">
   <button className="secondary" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
   <button className="primary" disabled={busy}>{busy?'Verifying…':'Verify & delete'}</button>
  </div></div>
 </form>;
}

function RegisterFilters({search,setSearch,sort,setSort,sortOptions,placeholder}){
 return <div className="register-filter-controls">
  <div className="search-box"><Search size={16}/><input value={search} onChange={event=>setSearch(event.target.value)} placeholder={placeholder}/>{search&&<button type="button" className="icon-btn" title="Clear search" onClick={()=>setSearch('')}><X size={15}/></button>}</div>
  <label className="sort-select"><Filter size={15}/><select value={sort} onChange={event=>setSort(event.target.value)}>{sortOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
 </div>
}

function AllRecordsPage({serviceRecords,serviceRecordCount,deletingRecordIds,pettyCashEntries,pettyCashFundLoads,appliances,receiveNotes,calls,pettyCashLoading,pettyCashFundLoadsLoading,appliancesLoading,receiveNotesLoading,callsLoading,search,setSearch,recordType,setRecordType,loading,onEdit,onDelete,onBulkSaveRecord,onBulkSaveAppliance,onBulkSaveDeliveryNote}){
 const [category,setCategory]=useState('service');
 return <div className="all-records-page">
  <div className="all-records-tabs" role="group" aria-label="Record category">
   <button type="button" className={`segmented-tab ${category==='service'?'selected':''}`} aria-pressed={category==='service'} onClick={()=>setCategory('service')}>Service records<span className="status-filter-count">{serviceRecordCount}</span></button>
   <label className="all-records-category-select">
    <span className="sr-only">Choose record category</span>
    <select value={category==='service'?'':category} onChange={event=>setCategory(event.target.value)}>
     <option value="" disabled>Other categories</option>
     <option value="pettyCash">Petty cash ({pettyCashEntries.length+pettyCashFundLoads.length})</option>
     <option value="appliances">Home appliances ({appliances.length})</option>
     <option value="receiveNotes">Delivery notes ({receiveNotes.length})</option>
     <option value="pendingCalls">Pending calls ({calls.filter(call=>call.status!=='Sorted').length})</option>
     <option value="archiveCalls">Archive calls ({calls.filter(call=>call.status==='Sorted').length})</option>
    </select>
   </label>
  </div>
  {category==='service'&&<RecordsPage page="records" records={serviceRecords} allCount={serviceRecordCount} deletingRecordIds={deletingRecordIds} search={search} setSearch={setSearch} recordType={recordType} setRecordType={setRecordType} loading={loading} readOnly={false} rowActionOverlay tableScrollClass="all-records-table-scroll" onEdit={onEdit} onDelete={onDelete} onBulkSave={onBulkSaveRecord}/>}
  {category==='pettyCash'&&<PettyCashPage entries={pettyCashEntries} fundLoads={pettyCashFundLoads} loading={pettyCashLoading} fundLoadsLoading={pettyCashFundLoadsLoading} readOnly/>}
  {category==='appliances'&&<AppliancesPage entries={appliances} loading={appliancesLoading} onBulkSave={onBulkSaveAppliance} readOnly/>}
  {category==='receiveNotes'&&<DeliveryNotesPage entries={receiveNotes} loading={receiveNotesLoading} onBulkSave={onBulkSaveDeliveryNote} readOnly/>}
  {category==='pendingCalls'&&<CallsPage calls={calls} loading={callsLoading} view="pending" readOnly/>}
  {category==='archiveCalls'&&<CallsPage calls={calls} loading={callsLoading} view="archive" readOnly/>}
 </div>
}

function PettyCashPage({entries,fundLoads=[],loading,fundLoadsLoading=false,onSave,onDelete,onCreateDeleteChallenge,onLoadFunds,readOnly=false}){
 const emptyForm=()=>({date:today(),time:currentTime(),whereUsed:'',amount:''});
 const emptyFundForm=()=>({date:today(),time:currentTime(),amount:''});
 const [form,setForm]=useState(emptyForm);
 const [fundForm,setFundForm]=useState(emptyFundForm);
 const [editingId,setEditingId]=useState(null);
 const [fundEditingId,setFundEditingId]=useState(null);
 const [busy,setBusy]=useState(false);
 const [fundBusy,setFundBusy]=useState(false);
 const [showFundOverlay,setShowFundOverlay]=useState(false);
 const [showEntryOverlay,setShowEntryOverlay]=useState(false);
 const [selectedTransaction,setSelectedTransaction]=useState(null);
 const [showDeleteVerification,setShowDeleteVerification]=useState(false);
 const [search,setSearch]=useState('');
 const [sort,setSort]=useState('newest');
 const toCents=amount=>Math.round(Number(amount||0)*100);
 const totalGivenOutCents=entries.reduce((sum,entry)=>sum+toCents(entry.amount),0);
 const totalSetAsideCents=fundLoads.reduce((sum,load)=>sum+toCents(load.amount),0);
 const amountInStoreCents=totalSetAsideCents-totalGivenOutCents;
 const money=cents=>(cents/100).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
 const ledger=[
  ...fundLoads.map(load=>({id:`in-${load.id}`,source:load,sourceId:load.id,date:load.date,time:load.time||timeFromCreatedAt(load.createdAt),createdAt:load.createdAt||'',direction:'IN',details:'Funds set aside',amountCents:toCents(load.amount)})),
  ...entries.map(entry=>({id:`out-${entry.id}`,source:entry,sourceId:entry.id,date:entry.date,time:entry.time||timeFromCreatedAt(entry.createdAt),createdAt:entry.createdAt||'',direction:'OUT',details:entry.whereUsed,amountCents:-toCents(entry.amount)})),
 ];
 const compareChronological=(a,b)=>String(a.date).localeCompare(String(b.date))||String(a.time).localeCompare(String(b.time))||String(a.createdAt).localeCompare(String(b.createdAt))||a.id.localeCompare(b.id);
 let runningBalanceCents=0;
 const ledgerWithBalances=[...ledger].sort(compareChronological).map(item=>{runningBalanceCents+=item.amountCents;return {...item,balanceAfterCents:runningBalanceCents};});
 const term=search.trim().toLowerCase();
 const visibleLedger=ledgerWithBalances.filter(item=>!term||[item.date,item.time,item.direction,item.details,money(Math.abs(item.amountCents)),money(item.balanceAfterCents)].some(value=>String(value??'').toLowerCase().includes(term)));
 const sortedLedger=[...visibleLedger].sort((a,b)=>{
  if(sort==='oldest')return compareChronological(a,b);
  if(sort==='amount-high')return Math.abs(b.amountCents)-Math.abs(a.amountCents);
  if(sort==='amount-low')return Math.abs(a.amountCents)-Math.abs(b.amountCents);
  return compareChronological(b,a);
 });
 const ledgerLoading=loading||fundLoadsLoading;
 const reset=()=>{setForm(emptyForm());setEditingId(null);setShowEntryOverlay(false);};
 const closeFundOverlay=()=>{setFundForm(emptyFundForm());setFundEditingId(null);setShowFundOverlay(false);};
 const submit=async(event)=>{
  event.preventDefault();
  setBusy(true);
  const saved=await onSave({date:form.date,time:form.time,whereUsed:form.whereUsed.trim(),amount:Number(form.amount)},editingId);
  if(saved)reset();
  setBusy(false);
 };
 const submitFundLoad=async(event)=>{
  event.preventDefault();
  setFundBusy(true);
  try{
   const saved=await onLoadFunds({date:fundForm.date,time:fundForm.time,amount:Number(fundForm.amount)},fundEditingId);
   if(saved)closeFundOverlay();
  }finally{setFundBusy(false);}
 };
 const edit=entry=>{
  setEditingId(entry.id);
  setForm({date:entry.date,time:entry.time||timeFromCreatedAt(entry.createdAt),whereUsed:entry.whereUsed,amount:String(entry.amount)});
  setShowEntryOverlay(true);
 };
 const editFundLoad=load=>{
  setFundEditingId(load.id);
  setFundForm({date:load.date,time:load.time||timeFromCreatedAt(load.createdAt),amount:String(load.amount)});
  setShowFundOverlay(true);
 };
 const editSelectedTransaction=()=>{
  const transaction=selectedTransaction;
  setShowDeleteVerification(false);
  setSelectedTransaction(null);
  if(transaction.direction==='IN')editFundLoad(transaction.source);
  else edit(transaction.source);
 };
 const closeTransactionDetails=()=>{setShowDeleteVerification(false);setSelectedTransaction(null);};
 const selectedEditHistory=selectedTransaction?[...(selectedTransaction.source.editHistory||[])].sort((a,b)=>new Date(b.editedAt).getTime()-new Date(a.editedAt).getTime()):[];
 const formElement=<form className="panel data-form petty-cash-entry-form" onSubmit={submit}>
  <div className="petty-cash-entry-intro"><span className="petty-cash-entry-icon"><Wallet size={19}/></span><div><h3>Expense details</h3><p>Record when the cash was used, what it covered, and the amount given out.</p></div></div>
  <div className="data-form-grid">
   <Field label="Date *"><input type="date" required value={form.date} onChange={event=>setForm(current=>({...current,date:event.target.value}))}/></Field>
   <Field label="Time *"><input type="time" required value={form.time} onChange={event=>setForm(current=>({...current,time:event.target.value}))}/></Field>
   <Field label="Amount given out *"><input type="number" min="0.01" step="0.01" required value={form.amount} onChange={event=>setForm(current=>({...current,amount:event.target.value}))} placeholder="0.00"/></Field>
   <Field label="Where was the cash used? *" wide><textarea required rows="3" value={form.whereUsed} onChange={event=>setForm(current=>({...current,whereUsed:event.target.value}))} placeholder="Describe the expense (for example, transport or supplies)…"/></Field>
  </div>
  <div className="petty-cash-entry-note"><Activity size={16}/><span>This expense adds to <strong>Amount given out</strong> and reduces <strong>Amount in store</strong>.</span></div>
  <div className="form-actions"><span className="muted tiny">Amounts must be greater than zero. Negative balances are allowed.</span><div className="data-form-actions"><button className="secondary" type="button" onClick={reset}>Cancel</button><button className="primary" disabled={busy}>{busy?'Saving…':editingId?'Save changes':'Add cash entry'}</button></div></div>
 </form>;
 return <div className="data-register">
  <div className="page-intro"><div><p className="eyebrow">FINANCE REGISTER</p><h1>Petty cash</h1><p className="muted">{entries.length} expenses · {fundLoads.length} fund loads</p></div>{!readOnly&&<div className="petty-cash-actions"><button type="button" className="secondary" onClick={()=>{setFundForm(emptyFundForm());setFundEditingId(null);setShowFundOverlay(true)}}><Plus size={16}/> Load funds</button><button type="button" className="primary" onClick={()=>{setForm(emptyForm());setShowEntryOverlay(true)}}><Plus size={16}/> Add cash entry</button></div>}</div>
  <div className={`stats-grid petty-cash-summary ${amountInStoreCents<0?'has-deficit':''}`}>
   <Stat title="Amount set aside" value={fundLoadsLoading?'…':money(totalSetAsideCents)} note={fundLoadsLoading?'Loading fund loads':`${fundLoads.length} fund loads`} icon={Wallet} tone="navy"/>
   <Stat title="Amount given out" value={loading?'…':money(totalGivenOutCents)} note={loading?'Loading expenses':`${entries.length} expenses`} icon={Activity} tone="amber"/>
   <Stat title="Amount in store" value={loading||fundLoadsLoading?'…':money(amountInStoreCents)} note={amountInStoreCents<0?`Overdrawn by ${money(Math.abs(amountInStoreCents))}`:'Available petty-cash balance'} icon={Wallet} tone={amountInStoreCents<0?'purple':'green'}/>
  </div>
  {showFundOverlay&&<Overlay title={fundEditingId?'Edit fund load':'Load petty-cash funds'} onClose={closeFundOverlay}><form className="panel data-form" onSubmit={submitFundLoad}>
   <div className="data-form-grid">
    <Field label="Date set aside *"><input type="date" required value={fundForm.date} onChange={event=>setFundForm(current=>({...current,date:event.target.value}))}/></Field>
    <Field label="Time *"><input type="time" required value={fundForm.time} onChange={event=>setFundForm(current=>({...current,time:event.target.value}))}/></Field>
    <Field label="Amount set aside *"><input type="number" min="0.01" step="0.01" required value={fundForm.amount} onChange={event=>setFundForm(current=>({...current,amount:event.target.value}))} placeholder="0.00"/></Field>
   </div>
   <div className="form-actions"><span className="muted tiny">{fundEditingId?'Save the updated date and amount.':'This amount will be added to the petty-cash fund.'}</span><div className="data-form-actions"><button className="secondary" type="button" onClick={closeFundOverlay}>Cancel</button><button className="primary" disabled={fundBusy}>{fundBusy?'Saving…':fundEditingId?'Save changes':'Load funds'}</button></div></div>
  </form></Overlay>}
  {!readOnly&&showEntryOverlay&&<Overlay title={editingId?'Edit petty cash entry':'Add petty cash entry'} onClose={reset}>{formElement}</Overlay>}
  {selectedTransaction&&<Overlay className={showDeleteVerification?'':'petty-cash-detail-overlay'} title={showDeleteVerification?'Verify petty-cash deletion':selectedTransaction.direction==='IN'?'Fund load details':'Expense details'} onClose={closeTransactionDetails}>
   {showDeleteVerification?<PettyCashDeleteVerification transaction={selectedTransaction} onCancel={()=>setShowDeleteVerification(false)} onCreateDeleteChallenge={onCreateDeleteChallenge} onDelete={onDelete} onDeleted={closeTransactionDetails}/>:<>
   <div className="ledger-detail-view">
    <div className="ledger-detail-heading"><span className={`cash-direction ${selectedTransaction.direction.toLowerCase()}`}>{selectedTransaction.direction}</span><strong className={`cash-ledger-amount ${selectedTransaction.direction.toLowerCase()}`}>{selectedTransaction.amountCents>0?'+':'-'}{money(Math.abs(selectedTransaction.amountCents))}</strong></div>
    <dl className="ledger-detail-grid">
     <div><dt>Date</dt><dd>{fmt(selectedTransaction.date)}</dd></div>
      <div><dt>Time</dt><dd>{selectedTransaction.time||'—'}</dd></div>
     <div><dt>Type</dt><dd>{selectedTransaction.direction==='IN'?'Funds set aside':'Amount given out'}</dd></div>
     <div className="wide"><dt>Details</dt><dd>{selectedTransaction.details}</dd></div>
     <div><dt>Balance after transaction</dt><dd className={selectedTransaction.balanceAfterCents<0?'negative':''}>{money(selectedTransaction.balanceAfterCents)}</dd></div>
     <div><dt>Registered by</dt><dd>{selectedTransaction.source.createdBy||'—'}</dd></div>
     <div><dt>Updated by</dt><dd>{selectedTransaction.source.updatedBy||'—'}</dd></div>
    </dl>
     <div className="cash-edit-history">
      <div className="cash-edit-history-title"><h3>Amount edit history</h3><span>{selectedEditHistory.length} edits</span></div>
      {selectedEditHistory.length===0?<p className="muted tiny">No edits have been recorded for this transaction.</p>:<div className={`cash-edit-history-list ${selectedEditHistory.length>3?'scrollable':''}`}>
       {selectedEditHistory.map((editRecord,index)=><div className="cash-edit-record" key={`${editRecord.editedAt}-${index}`}>
        <div className="cash-edit-values"><span>Initial amount<strong>{money(toCents(editRecord.initialAmount))}</strong></span><span>Final amount<strong>{money(toCents(editRecord.finalAmount))}</strong></span></div>
        <div className="cash-edit-meta"><span>Edited by <strong>{editRecord.editedBy}</strong></span><time>Edited at <strong>{fmtTimestamp(editRecord.editedAt)}</strong></time></div>
       </div>)}
      </div>}
     </div>
    <div className="form-actions"><span className="muted tiny">This transaction is included in the petty-cash balance.</span><div className="data-form-actions">
     {!readOnly&&<button className="secondary danger-action" type="button" onClick={()=>setShowDeleteVerification(true)}>Delete</button>}
     <button className="secondary" type="button" onClick={()=>setSelectedTransaction(null)}>Close</button>
     {!readOnly&&<button className="primary" type="button" onClick={editSelectedTransaction}>Edit transaction</button>}
    </div></div>
   </div>
   </>}
  </Overlay>}
  <div className="panel table-panel data-table">
   <div className="table-toolbar">
    <RegisterFilters search={search} setSearch={setSearch} sort={sort} setSort={setSort} placeholder="Search date, time, IN/OUT, details, amount…" sortOptions={[{value:'newest',label:'Newest first'},{value:'oldest',label:'Oldest first'},{value:'amount-high',label:'Amount: largest first'},{value:'amount-low',label:'Amount: smallest first'}]}/>
   </div>
   {ledgerLoading?<div className="empty">Loading petty-cash ledger…</div>:sortedLedger.length===0?<Empty text={ledger.length?'No matching transactions.':'No petty-cash transactions yet.'}/>:
    <div className="table-scroll petty-cash-ledger-scroll"><table className="petty-cash-ledger-table"><thead><tr><th>Date</th><th>Time</th><th>Type</th><th>Details</th><th>Amount</th><th>Balance after</th><th>Registered by</th><th>Updated by</th></tr></thead><tbody>
     {sortedLedger.map(item=><tr key={item.id} className="petty-cash-ledger-row" role="button" tabIndex={0} aria-label={`View ${item.direction.toLowerCase()} transaction: ${item.details}`} onClick={()=>setSelectedTransaction(item)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();setSelectedTransaction(item);}}}>
      <td>{fmt(item.date)}</td>
      <td>{item.time||'—'}</td>
      <td><span className={`cash-direction ${item.direction.toLowerCase()}`}>{item.direction}</span></td>
      <td>{item.details}</td>
      <td><strong className={`cash-ledger-amount ${item.direction.toLowerCase()}`}>{item.amountCents>0?'+':'-'}{money(Math.abs(item.amountCents))}</strong></td>
      <td><strong className={`cash-ledger-balance ${item.balanceAfterCents<0?'negative':''}`}>{money(item.balanceAfterCents)}</strong></td>
      <td>{item.source.createdBy||'—'}</td>
      <td>{item.source.updatedBy||'—'}</td>
     </tr>)}
    </tbody></table></div>}
   <div className="table-foot">Showing {sortedLedger.length} of {ledger.length} transactions <span>IN adds funds · OUT records expenses</span></div>
  </div>
 </div>
}

function ApplianceTimeline({entry}){
 const workflow=applianceWorkflow(entry);
 const current={dispatch:1,ongoing:2,completed:3}[workflow];
 return <div className="appliance-timeline">
  <ol className="appliance-stages" aria-label="Job progress">{['Registered','Dispatch','On going','Completed'].map((stage,index)=><li key={stage} className={index<current||workflow==='completed'?'done':index===current?'current':undefined} aria-current={index===current?'step':undefined}>{stage}</li>)}</ol>
  <ol className="appliance-updates" aria-label="Status updates, newest first">{applianceTimeline(entry).reverse().map((update,index)=><li key={index}>
   <time>{update.at?fmtTimestamp(update.at):'Time not recorded'}</time>
   <strong>{update.title}</strong>
   <span>{[update.workDate&&`Work date ${fmt(update.workDate)}`,update.by&&`By ${update.by}`].filter(Boolean).join(' · ')}</span>
  </li>)}</ol>
 </div>;
}

function AppliancesPage({entries,technicians=[],itemTypes,onCreateItemType,onDeleteItemType,loading,onSave,onAssign,onUpdateStatus,onSaveTechnician,onDeleteTechnician,onDelete,onBulkSave,readOnly=false}){
 const emptyForm=()=>({date:today(),item:'',model:'',name:'',contact:'',location:'',issue:'',status:'Pending booking',technician:'',workDate:'',purchaseDate:''});
 const [form,setForm]=useState(emptyForm);
 const [screen,setScreen]=useState('overview');
 const [technicianForm,setTechnicianForm]=useState({name:'',contact:'',specialization:''});
 const [editingTechnicianId,setEditingTechnicianId]=useState(null);
 const [deletingTechnicianId,setDeletingTechnicianId]=useState(null);
 const [technicianToDelete,setTechnicianToDelete]=useState(null);
 const [jobReassignments,setJobReassignments]=useState([]);
 const [showTechnicianForm,setShowTechnicianForm]=useState(false);
 const [selectedTechnicianId,setSelectedTechnicianId]=useState(null);
 const [technicianSummary,setTechnicianSummary]=useState(null);
 const [lastTechnicianSummary,setLastTechnicianSummary]=useState(null);
 const [workDay,setWorkDay]=useState(()=>localDateInputValue(workingWeek(new Date())[new Date().getDay()===0?0:new Date().getDay()-1]));
 const [editingId,setEditingId]=useState(null);
 const [assignmentId,setAssignmentId]=useState(null);
 const [assignmentForm,setAssignmentForm]=useState({technician:'',workDate:''});
 const [assignmentError,setAssignmentError]=useState('');
 const [statusEdit,setStatusEdit]=useState(null);
 const [statusError,setStatusError]=useState('');
 const [busy,setBusy]=useState(false);
 const [search,setSearch]=useState('');
 const [sort,setSort]=useState('newest');
 const [timelineId,setTimelineId]=useState(null);
 const [recordPeriod,setRecordPeriod]=useState('all');
 const [recordDay,setRecordDay]=useState(()=>localDateInputValue(new Date()));
 const [recordMonth,setRecordMonth]=useState(()=>localDateInputValue(new Date()).slice(0,7));
 const [recordYear,setRecordYear]=useState(()=>String(new Date().getFullYear()));
 const [technicianPeriod,setTechnicianPeriod]=useState('all');
 const [technicianDate,setTechnicianDate]=useState(()=>localDateInputValue(new Date()));
 const term=search.trim().toLowerCase();
 const showTimeline=!readOnly&&screen==='records';
 const recordDate=recordPeriod==='day'?recordDay:recordPeriod==='month'?recordMonth:recordYear;
 const selectedEntries=readOnly?entries:screen==='records'?filterApplianceRecords(entries,recordPeriod,recordDate):['dispatch','ongoing'].includes(screen)?entries.filter(entry=>applianceWorkflow(entry)===screen):entries;
 const visibleEntries=selectedEntries.filter(entry=>!term||[entry.date,entry.item,entry.model,entry.name,entry.contact,entry.location,entry.issue,applianceStatus(entry),entry.technician,entry.workDate,entry.purchaseDate].some(value=>String(value??'').toLowerCase().includes(term)));
 const sortDate=entry=>screen==='ongoing'&&!readOnly?entry.workDate||'':entry.date||'';
 const sortedEntries=[...visibleEntries].sort((a,b)=>sort==='oldest'?sortDate(a).localeCompare(sortDate(b)):sortDate(b).localeCompare(sortDate(a)));
 const assigned=entries.filter(entry=>!entry.technicianArchived&&String(entry.technician||'').trim());
 const ongoing=entries.filter(entry=>applianceWorkflow(entry)==='ongoing');
 const periodAssigned=filterJobsByWorkDate(assigned,technicianPeriod,technicianDate);
 const selectedTechnician=technicians.find(technician=>technician.id===selectedTechnicianId);
 const technicianJobs=selectedTechnician?technicianAssignedJobs(entries,selectedTechnician.name):[];
 const technicianSummaryJobs=technicianSummary==='pending'?technicianJobs.filter(entry=>applianceWorkflow(entry)==='ongoing'):technicianJobs;
 const warnings=assigned.filter(entry=>applianceAssignmentWarning(entry,technicians));
 const visibleTechnicians=technicians.filter(technician=>!term||[technician.name,technician.contact,technician.specialization].some(value=>String(value??'').toLowerCase().includes(term)));
 const week=workingWeek(new Date(`${workDay}T12:00:00`));
 const reset=()=>{setForm(emptyForm());setEditingId(null);};
 const change=(field,value)=>setForm(current=>({...current,[field]:value}));
 const changeTechnician=value=>setForm(current=>({...current,technician:value,workDate:value?current.workDate:'',status:value?(current.status==='Job completed'?'Job completed':'In progress'):'Pending booking'}));
 const closeTechnicianForm=()=>{setShowTechnicianForm(false);setEditingTechnicianId(null);setTechnicianForm({name:'',contact:'',specialization:''});};
 const editTechnician=technician=>{setTechnicianForm({name:technician.name,contact:technician.contact||'',specialization:technician.specialization||''});setEditingTechnicianId(technician.id);setShowTechnicianForm(true);};
 const openTechnicianDelete=technician=>{setTechnicianToDelete(technician);setJobReassignments(ongoing.filter(job=>technicianKey(job.technician)===technicianKey(technician.name)).map(job=>({jobId:job.id,technicianId:'',workDate:job.workDate||'',name:job.name,item:job.item,model:job.model})));};
 const deleteTechnician=async event=>{event.preventDefault();setDeletingTechnicianId(technicianToDelete.id);try{const saved=await onDeleteTechnician(technicianToDelete,jobReassignments.map(({jobId,technicianId,workDate})=>({jobId,technicianId,workDate})));if(saved)setTechnicianToDelete(null);}finally{setDeletingTechnicianId(null);}};
 const openTechnicians=()=>{setSearch('');setScreen('technicians');};
 const openTechnicianDetails=id=>{setTechnicianSummary(null);setLastTechnicianSummary(null);setSelectedTechnicianId(id);};
 const openTechnicianSummary=type=>{setLastTechnicianSummary(type);setTechnicianSummary(type);};
 const openAssignment=entry=>{setAssignmentId(entry.id);setAssignmentForm({technician:'',workDate:entry.workDate||''});setAssignmentError('');};
 const submitAssignment=async event=>{
  event.preventDefault();
  if(busy)return;
  setBusy(true);
  setAssignmentError('');
  try{await onAssign(assignmentId,assignmentForm);setAssignmentId(null);}catch(error){setAssignmentError(`Could not assign technician: ${error.message}`);}finally{setBusy(false);}
 };
 const openStatusEdit=entry=>{const status=applianceStatus(entry);setStatusEdit({id:entry.id,initialStatus:status,status});setStatusError('');};
 const submitStatus=async event=>{
  event.preventDefault();
  if(busy||statusEdit.status===statusEdit.initialStatus)return;
  setBusy(true);
  setStatusError('');
  try{await onUpdateStatus(statusEdit.id,statusEdit.status);setStatusEdit(null);}catch(error){setStatusError(`Could not update job status: ${error.message}`);}finally{setBusy(false);}
 };
 const submit=async(event)=>{
  event.preventDefault();
  setBusy(true);
  const saved=await onSave({...form,item:form.item.trim(),model:form.model.trim(),name:form.name.trim(),contact:form.contact.trim(),location:form.location.trim(),issue:form.issue.trim(),technician:form.technician.trim()},editingId);
  if(saved){reset();if(editingId===null)setScreen('overview');}
  setBusy(false);
 };
 const submitTechnician=async(event)=>{
  event.preventDefault();
  setBusy(true);
  const saved=await onSaveTechnician({name:technicianForm.name.trim(),contact:technicianForm.contact.trim(),specialization:technicianForm.specialization.trim()},editingTechnicianId);
  if(saved)closeTechnicianForm();
  setBusy(false);
 };
 const edit=entry=>{
  setEditingId(entry.id);
  const matchingTechnician=!entry.technicianArchived&&technicians.find(technician=>technicianKey(technician.name)===technicianKey(entry.technician));
  setForm({date:entry.date,item:entry.item,model:entry.model,name:entry.name,contact:entry.contact,location:entry.location,issue:entry.issue,status:applianceStatus(entry),technician:matchingTechnician?.name||entry.technician||'',workDate:entry.workDate||'',purchaseDate:entry.purchaseDate||''});
 };
 const editingEntry=editingId?entries.find(entry=>entry.id===editingId):null;
 const canChooseTechnician=editingId&&(!!form.technician||!!editingEntry?.technician);
 const archivedAssignment=editingEntry?.technicianArchived&&technicianKey(form.technician)===technicianKey(editingEntry.technician)&&form.status==='Job completed';
 const technicianExists=technicians.some(technician=>technicianKey(technician.name)===technicianKey(form.technician));
 const moveWeek=amount=>{const day=new Date(`${workDay}T12:00:00`);day.setDate(day.getDate()+amount*7);setWorkDay(localDateInputValue(day));};
 const formElement=<form className="panel data-form" onSubmit={submit}>
  <div className="data-form-grid">
   <Field label="Date *"><input type="date" required value={form.date} onChange={event=>change('date',event.target.value)}/></Field>
   <ItemTypeField itemTypes={itemTypes} value={form.item} onChange={value=>change('item',value)} onCreateItemType={onCreateItemType} onDeleteItemType={onDeleteItemType}/>
   <Field label="Model *"><input required value={form.model} onChange={event=>change('model',event.target.value)} placeholder="Model number"/></Field>
   {isTvItem(form.item)&&<LabelScanButton onResult={({model})=>{if(model)change('model',model);}}/>}
   <Field label="Name *"><input required value={form.name} onChange={event=>change('name',event.target.value)} placeholder="Customer name"/></Field>
   <Field label="Contact *"><input required value={form.contact} onChange={event=>change('contact',event.target.value)} placeholder="Phone number"/></Field>
   <Field label="Location *"><input required value={form.location} onChange={event=>change('location',event.target.value)} placeholder="Customer location"/></Field>
   <Field label="Issue *" wide><textarea required rows="3" value={form.issue} onChange={event=>change('issue',event.target.value)} placeholder="Describe the issue…"/></Field>
   {canChooseTechnician&&<Field label="Technician"><select value={form.technician} onChange={event=>changeTechnician(event.target.value)}><option value="">Not assigned</option>{form.technician&&(archivedAssignment||!technicianExists)&&<option value={form.technician}>{form.technician} ({archivedAssignment?'former technician':'not registered'})</option>}{technicians.filter(technician=>!archivedAssignment||technicianKey(technician.name)!==technicianKey(form.technician)).map(technician=><option key={technician.id} value={technician.name}>{technician.name}</option>)}</select></Field>}
   {form.technician&&<Field label={archivedAssignment?'Scheduled work date':'Scheduled work date *'}><input type="date" required={!archivedAssignment} value={form.workDate} onChange={event=>change('workDate',event.target.value)}/></Field>}
   {editingId&&<Field label="Work status *"><select required value={form.status} onChange={event=>change('status',event.target.value)}>{APPLIANCE_STATUSES.filter(status=>form.technician?status!=='Pending booking':status!=='Booked').map(status=><option key={status} value={status}>{status}</option>)}</select></Field>}
   <Field label="Date of purchase"><input type="date" value={form.purchaseDate} onChange={event=>change('purchaseDate',event.target.value)}/></Field>
  </div>
  {form.technician&&!technicianExists&&!archivedAssignment&&<p className="error" role="alert">This technician is not registered. Add the technician or choose a registered technician before saving.</p>}
  <div className="form-actions"><span className="muted tiny">{editingId?'Assigning a technician requires a work date.':'New jobs go to Dispatch for technician assignment.'}</span><div className="data-form-actions">{editingId&&<button className="secondary" type="button" onClick={reset}>Cancel</button>}<button className="primary" disabled={busy}>{busy?'Saving…':editingId?'Save changes':'Add appliance'}</button></div></div>
 </form>;
 const screenTitle={overview:'Home appliances',register:'Register a home appliance',technicians:'Technicians',dispatch:'Dispatch',ongoing:'Ongoing jobs',records:'Appliance records'}[screen];
 return <div className="data-register">
  <div className={`page-intro ${!readOnly&&screen==='overview'?'appliance-page-intro':''}`}><div><p className="eyebrow">CUSTOMER SERVICE REGISTER</p><h1>{readOnly?'Home appliances':screenTitle}</h1><p className="muted">{!readOnly&&screen==='technicians'?`${technicians.length} technicians`:`${entries.length} appliance records`}</p></div>{!readOnly&&(screen==='overview'?<button type="button" className="primary appliance-register-button" aria-label="Register a home appliance" title="Register a home appliance" onClick={()=>{setSearch('');setScreen('register');}}><span className="appliance-register-icon" aria-hidden="true"><Plus className="appliance-register-plus" size={18}/><WashingMachine className="appliance-register-appliance" size={18}/></span><span className="appliance-register-label" aria-hidden="true">Register</span></button>:<button type="button" className="secondary" onClick={()=>{reset();setSelectedTechnicianId(null);setScreen('overview');}}>Back to overview</button>)}</div>
  {!readOnly&&screen==='overview'&&<>
   <div className="appliance-actions">
    {[['dispatch','View dispatch'],['ongoing','Ongoing jobs'],['records','Records']].map(([value,label])=><button type="button" key={value} className="secondary" onClick={()=>{setSearch('');setScreen(value);}}>{label}</button>)}
   </div>
   {loading?<div className="empty">Loading appliance records…</div>:<>
    {warnings.length>0&&<div className="error appliance-warning" role="alert">{warnings.length} assignment(s) need attention. Open Ongoing jobs or Records to correct the technician and work date.</div>}
    <div className="appliance-overview-grid">
     <section className="panel appliance-overview-panel"><div className="appliance-technicians-heading"><h2>Technicians and jobs</h2><button type="button" className="secondary appliance-add-technician" disabled={busy} onClick={()=>setShowTechnicianForm(true)}><Plus size={15} aria-hidden="true"/>Add technician</button></div>{technicians.length===0?<p className="muted">No technicians registered yet.</p>:<><div className="appliance-technician-list">{technicians.slice(0,2).map(technician=>{const counts=technicianJobCounts(assigned,technician.name);return <article className="appliance-technician-card" key={technician.id} role="button" tabIndex={0} aria-label={`View all technicians: ${technician.name}`} onClick={openTechnicians} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();openTechnicians();}}}><h3>{technician.name}</h3><div className="appliance-technician-details"><p><span>Contact</span><strong>{technician.contact||'Not provided'}</strong></p>{technician.specialization&&<p><span>Specialization</span><strong>{technician.specialization}</strong></p>}<p><span>Pending jobs</span><strong>{counts.pending}</strong></p><p><span>Total assigned jobs</span><strong>{counts.total}</strong></p></div></article>;})}</div><button type="button" className="text-action appliance-view-technicians" onClick={openTechnicians}>View all technicians ({technicians.length})</button></>}</section>
     <section className="panel appliance-overview-panel"><h2>Ongoing jobs</h2>{ongoing.length===0?<p className="muted">No ongoing jobs yet.</p>:ongoing.slice(0,5).map(job=><div className="appliance-preview-row" key={job.id}><strong>{job.name}</strong> · {job.item} {job.model}<span className="muted">{job.technician} · {job.workDate?fmt(job.workDate):'Work date needed'} · {applianceStatus(job)}</span></div>)}<button type="button" className="text-action" onClick={()=>{setSearch('');setScreen('ongoing');}}>View ongoing jobs</button></section>
     <section className="panel appliance-overview-panel appliance-day-work"><div className="appliance-day-heading"><h2>Day’s work</h2><div className="appliance-day-selector"><button type="button" className="secondary" onClick={()=>moveWeek(-1)} aria-label="Previous working week">‹</button><label className="date-control">Working day<select value={workDay} onChange={event=>setWorkDay(event.target.value)}>{week.map(day=><option key={localDateInputValue(day)} value={localDateInputValue(day)}>{day.toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'short'})}</option>)}</select></label><button type="button" className="secondary" onClick={()=>moveWeek(1)} aria-label="Next working week">›</button></div></div>{assigned.filter(job=>job.workDate===workDay).length===0?<p className="muted">No jobs scheduled for this day.</p>:assigned.filter(job=>job.workDate===workDay).map(job=><div className="appliance-preview-row" key={job.id}><strong>{job.name}</strong> · {job.item} {job.model}<span className="muted">{job.technician} · {applianceStatus(job)}</span></div>)}</section>
    </div>
   </>}
  </>}
  {!readOnly&&showTechnicianForm&&<Overlay title={editingTechnicianId?'Edit technician':'Add technician'} className="appliance-technician-overlay" onClose={closeTechnicianForm}>
   <form className="panel data-form" onSubmit={submitTechnician}>
    <div className="technician-form-intro"><span><Wrench size={20} aria-hidden="true"/></span><p>{editingTechnicianId?'Update technician details. Assigned jobs follow name changes.':'Add a technician to assign and track appliance jobs.'}</p></div>
    <div className="technician-form-fields">
     <Field label="Technician name *"><input required autoFocus maxLength="120" value={technicianForm.name} onChange={event=>setTechnicianForm(current=>({...current,name:event.target.value}))} placeholder="Full name"/></Field>
     <Field label="Contact"><input type="tel" maxLength="120" value={technicianForm.contact} onChange={event=>setTechnicianForm(current=>({...current,contact:event.target.value}))} placeholder="Phone number (optional)"/></Field>
     <Field label="Specialization"><input maxLength="120" value={technicianForm.specialization} onChange={event=>setTechnicianForm(current=>({...current,specialization:event.target.value}))} placeholder="e.g. Refrigerators, washing machines"/></Field>
    </div>
    <div className="form-actions"><span className="muted tiny">Contact and specialization are optional.</span><div className="data-form-actions"><button type="button" className="secondary" onClick={closeTechnicianForm}>Cancel</button><button className="primary" disabled={busy}>{busy?'Saving…':editingTechnicianId?'Save changes':'Add technician'}</button></div></div>
   </form>
  </Overlay>}
  {!readOnly&&screen==='register'&&!editingId&&formElement}
  {!readOnly&&editingId&&<Overlay title="Edit home appliance" onClose={reset}>{formElement}</Overlay>}
  {!readOnly&&assignmentId&&<Overlay title="Assign technician" className="appliance-assignment-overlay" disableClose={busy} onClose={()=>setAssignmentId(null)}>
   <form onSubmit={submitAssignment}>
    <div className="appliance-assignment-fields">
     <Field label="Technician *"><select required autoFocus disabled={busy} value={assignmentForm.technician} onChange={event=>setAssignmentForm(current=>({...current,technician:event.target.value}))}><option value="">Choose a technician</option>{technicians.map(technician=><option key={technician.id} value={technician.name}>{technician.name}</option>)}</select></Field>
     <Field label="Scheduled work date *"><input type="date" required disabled={busy} value={assignmentForm.workDate} onChange={event=>setAssignmentForm(current=>({...current,workDate:event.target.value}))}/></Field>
    </div>
    {technicians.length===0&&<p className="error" role="alert">Add a technician from the overview before assigning this job.</p>}
    {assignmentError&&<p className="error" role="alert">{assignmentError}</p>}
    <div className="form-actions"><span/><div className="data-form-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>setAssignmentId(null)}>Cancel</button><button type="submit" className="primary" disabled={busy||technicians.length===0}>{busy?'Assigning…':'Assign technician'}</button></div></div>
   </form>
  </Overlay>}
  {!readOnly&&statusEdit&&<Overlay title="Edit job status" className="appliance-assignment-overlay" disableClose={busy} onClose={()=>setStatusEdit(null)}>
   <form onSubmit={submitStatus}>
    <Field label="Work status"><select autoFocus disabled={busy} value={statusEdit.status} onChange={event=>setStatusEdit(current=>({...current,status:event.target.value}))}>{statusEdit.initialStatus==='Pending booking'&&<option value="Pending booking">Pending booking</option>}{APPLIANCE_STATUSES.filter(status=>status!=='Pending booking').map(status=><option key={status} value={status}>{status}</option>)}</select></Field>
    {statusError&&<p className="error" role="alert">{statusError}</p>}
    <div className="form-actions"><span/><div className="data-form-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>setStatusEdit(null)}>Cancel</button><button type="submit" className="primary" disabled={busy||statusEdit.status===statusEdit.initialStatus}>{busy?'Saving…':'Save status'}</button></div></div>
   </form>
  </Overlay>}
  {!readOnly&&technicianToDelete&&<Overlay title="Delete technician" className="technician-delete-overlay" disableClose={!!deletingTechnicianId} onClose={()=>setTechnicianToDelete(null)}>
   <form onSubmit={deleteTechnician}>
    <p className="muted">Delete {technicianToDelete.name}? Completed jobs keep their technician and work date. Assign each ongoing job to another technician before deleting.</p>
    {jobReassignments.length>0&&<div className="technician-reassign-list">{jobReassignments.map((job,index)=><div className="technician-reassign-job" key={job.jobId}><strong>{job.name} · {job.item} {job.model}</strong><Field label="Replacement technician *"><select required value={job.technicianId} onChange={event=>setJobReassignments(current=>current.map((item,i)=>i===index?{...item,technicianId:event.target.value}:item))}><option value="">Choose a technician</option>{technicians.filter(technician=>technician.id!==technicianToDelete.id).map(technician=><option key={technician.id} value={technician.id}>{technician.name}</option>)}</select></Field><Field label="Scheduled work date *"><input type="date" required value={job.workDate} onChange={event=>setJobReassignments(current=>current.map((item,i)=>i===index?{...item,workDate:event.target.value}:item))}/></Field></div>)}</div>}
    {jobReassignments.length>0&&technicians.length<2&&<p className="error" role="alert">Add another technician before deleting this technician.</p>}
    <div className="delete-confirmation-actions"><button type="button" className="secondary" disabled={!!deletingTechnicianId} onClick={()=>setTechnicianToDelete(null)}>Cancel</button><button type="submit" className="secondary danger-action" disabled={!!deletingTechnicianId||(jobReassignments.length>0&&technicians.length<2)}>{deletingTechnicianId?'Deleting…':'Delete technician'}</button></div>
   </form>
  </Overlay>}
  {!readOnly&&screen==='technicians'&&<div className="panel table-panel technicians-panel">
   <div className="table-toolbar"><label className="search-box"><Search size={16}/><input type="search" aria-label="Search technicians" placeholder="Search name, contact or specialization…" value={search} onChange={event=>setSearch(event.target.value)}/></label><div className="technician-total-filter"><label>Assigned jobs <select aria-label="Filter total assigned jobs by period" value={technicianPeriod} onChange={event=>setTechnicianPeriod(event.target.value)}><option value="all">All time</option><option value="day">Day</option><option value="week">Week</option></select></label>{technicianPeriod!=='all'&&<><input type="date" aria-label={technicianPeriod==='week'?'Select a date in the week':'Select a day'} value={technicianDate} onChange={event=>setTechnicianDate(event.target.value)}/><span className="technician-filter-note">{technicianDate?(technicianPeriod==='week'?'Scheduled work date · Mon–Sun':'Scheduled work date'):'Select a date'}</span></>}</div><span className="muted">{visibleTechnicians.length} of {technicians.length} technicians</span></div>
   {visibleTechnicians.length===0?<Empty text={technicians.length?'No matching technicians.':'No technicians registered yet.'}/>:<div className="table-scroll"><table className="technicians-table"><thead><tr><th>Technician</th><th>Contact</th><th>Specialization</th><th>Pending jobs</th><th>Total assigned jobs</th><th>Actions</th></tr></thead><tbody>{visibleTechnicians.map(technician=>{const counts=technicianJobCounts(assigned,technician.name);const periodCount=technicianPeriod==='all'?counts.total:technicianJobCounts(periodAssigned,technician.name).total;return <tr key={technician.id} className="technician-table-row" role="button" tabIndex={0} aria-label={`View details for ${technician.name}`} onClick={()=>openTechnicianDetails(technician.id)} onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();openTechnicianDetails(technician.id);}}}><td><strong>{technician.name}</strong></td><td>{technician.contact||'—'}</td><td>{technician.specialization||'—'}</td><td><span className="technician-job-count pending-count">{counts.pending}</span></td><td><span className="technician-job-count">{technicianPeriod!=='all'&&!technicianDate?'—':periodCount}</span></td><td><div className="action-buttons"><button type="button" className="icon-btn" title="Edit technician" aria-label={`Edit ${technician.name}`} disabled={!!deletingTechnicianId} onClick={event=>{event.stopPropagation();editTechnician(technician);}}><Pencil size={16} aria-hidden="true"/></button><button type="button" className="icon-btn danger" title="Delete technician" aria-label={`Delete ${technician.name}`} disabled={!!deletingTechnicianId} onClick={event=>{event.stopPropagation();openTechnicianDelete(technician);}}><Trash2 size={16} aria-hidden="true"/></button></div></td></tr>;})}</tbody></table></div>}
  </div>}
  {!readOnly&&screen==='technicians'&&selectedTechnician&&!technicianSummary&&<Overlay title="Technician details" className="technician-detail-overlay" onClose={()=>setSelectedTechnicianId(null)}>
   <div className="technician-detail-hero"><span className="technician-detail-icon"><Wrench size={21} aria-hidden="true"/></span><div><h3>{selectedTechnician.name}</h3><p>Home appliance technician</p></div></div>
   <div className="technician-detail-grid"><div><span>Contact</span><strong>{selectedTechnician.contact||'Not provided'}</strong></div><div><span>Specialization</span><strong>{selectedTechnician.specialization||'Not provided'}</strong></div><button type="button" autoFocus={lastTechnicianSummary!=='assigned'} onClick={()=>openTechnicianSummary('pending')}><span>Pending jobs</span><strong>{technicianJobCounts(technicianJobs,selectedTechnician.name).pending}</strong></button><button type="button" autoFocus={lastTechnicianSummary==='assigned'} onClick={()=>openTechnicianSummary('assigned')}><span>Total assigned jobs</span><strong>{technicianJobs.length}</strong></button></div>
   <div className="technician-detail-jobs"><h3>Assigned jobs</h3>{technicianJobs.length===0?<p className="muted">No jobs assigned yet.</p>:technicianJobs.map(job=><article className="technician-detail-job" key={job.id}><div><strong>{job.name}</strong><span>{job.item} · {job.model}</span><span>{job.workDate?fmt(job.workDate):'Work date not set'}</span></div><span className={`badge ${applianceStatus(job)==='Job completed'?'ready':'pending'}`}>{applianceStatus(job)}</span></article>)}</div>
  </Overlay>}
  {!readOnly&&screen==='technicians'&&selectedTechnician&&technicianSummary&&<Overlay title={technicianSummary==='pending'?'Pending jobs':'Total assigned jobs'} className="technician-jobs-summary-overlay" autoFocusClose onClose={()=>setTechnicianSummary(null)}>
   <p className="muted">{selectedTechnician.name} · All time</p>
   {technicianSummaryJobs.length===0?<p className="muted">{technicianSummary==='pending'?'No pending jobs.':'No jobs assigned yet.'}</p>:<div className="table-scroll"><table className="technician-jobs-summary-table"><thead><tr><th>Work date</th><th>Customer</th><th>Item</th><th>Model</th><th>Issue</th><th>Status</th></tr></thead><tbody>{technicianSummaryJobs.map(job=><tr key={job.id}><td>{fmt(job.workDate)}</td><td>{job.name}</td><td>{job.item}</td><td>{job.model}</td><td>{job.issue}</td><td><span className={`badge ${applianceStatus(job)==='Job completed'?'ready':'pending'}`}>{applianceStatus(job)}</span></td></tr>)}</tbody></table></div>}
   <div className="form-actions"><span/><button type="button" className="secondary" onClick={()=>setTechnicianSummary(null)}>Back to technician</button></div>
  </Overlay>}
  {(readOnly||screen==='records')&&onBulkSave&&<BulkRecordTools config={BULK_RECORD_CONFIGS.appliance} records={entries.map(entry=>({...entry,status:applianceStatus(entry),workDate:entry.workDate||''}))} onSave={onBulkSave}/>}
  {(readOnly||['records','ongoing','dispatch'].includes(screen))&&<div className="panel table-panel data-table">
   <div className="table-toolbar appliance-register-toolbar">
    <RegisterFilters search={search} setSearch={setSearch} sort={sort} setSort={setSort} placeholder="Search appliance, customer, technician, issue…" sortOptions={[{value:'newest',label:'Newest first'},{value:'oldest',label:'Oldest first'}]}/>
    {!readOnly&&screen==='records'&&<div className="appliance-record-period">
     <label className="date-control">Registration date<select aria-label="Filter appliance records by period" value={recordPeriod} onChange={event=>setRecordPeriod(event.target.value)}><option value="all">All time</option><option value="day">Day</option><option value="month">Month</option><option value="year">Year</option></select></label>
     {recordPeriod==='day'&&<input type="date" aria-label="Select registration day" value={recordDay} onChange={event=>setRecordDay(event.target.value)}/>}
     {recordPeriod==='month'&&<input type="month" aria-label="Select registration month" value={recordMonth} onChange={event=>setRecordMonth(event.target.value)}/>}
     {recordPeriod==='year'&&<input type="text" inputMode="numeric" maxLength="4" placeholder="YYYY" aria-label="Select registration year" value={recordYear} onChange={event=>setRecordYear(event.target.value)}/>}
     {recordPeriod!=='all'&&!recordDate&&<span className="error" role="status">Select a {recordPeriod}.</span>}
     {recordPeriod==='year'&&recordYear&&!/^\d{4}$/.test(recordYear)&&<span className="error" role="status">Enter a four-digit year.</span>}
    </div>}
   </div>
   {loading?<div className="empty">Loading appliance records…</div>:sortedEntries.length===0?<Empty text={selectedEntries.length?'No matching appliance records.':screen==='dispatch'&&!readOnly?'No jobs awaiting technician assignment.':screen==='ongoing'&&!readOnly?'No ongoing jobs.':screen==='records'&&recordPeriod!=='all'?'No appliance records for this period.':'No home appliance records yet.'}/>:
    <div className="table-scroll"><table className="appliance-table"><thead><tr><th>Date</th><th>Item</th><th>Model</th><th>Name</th><th>Contact</th><th>Location</th><th>Issue</th><th>Work status</th><th>Technician</th><th>Work date</th><th>Date of purchase</th>{showTimeline?<th>Status updates</th>:<><th>Registered by</th><th>Updated by</th></>}{!readOnly&&<th>Actions</th>}</tr></thead><tbody>
     {sortedEntries.map(entry=>{const warning=readOnly?'':applianceAssignmentWarning(entry,technicians);const canAssign=!readOnly&&screen==='dispatch';const canEditStatus=!readOnly&&screen==='ongoing';const expanded=showTimeline&&timelineId===entry.id;return <React.Fragment key={entry.id}><tr className={canAssign?'appliance-pending-row':undefined} role={canAssign?'button':undefined} tabIndex={canAssign?0:undefined} aria-label={canAssign?`Assign technician to ${entry.name}'s ${entry.item} ${entry.model}`:undefined} onClick={canAssign?()=>openAssignment(entry):undefined} onKeyDown={canAssign?event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();openAssignment(entry);}}:undefined}><td>{fmt(entry.date)}</td><td>{entry.item}</td><td><strong>{entry.model}</strong></td><td>{entry.name}</td><td>{entry.contact}</td><td>{entry.location}</td><td className="issue-cell" title={entry.issue}>{entry.issue}</td><td>{canEditStatus?<button type="button" className="badge pending appliance-status-button" title="Edit job status" aria-label={`Edit work status for ${entry.name}: ${applianceStatus(entry)}`} onClick={()=>openStatusEdit(entry)}>{applianceStatus(entry)}</button>:<span className={`badge ${applianceStatus(entry)==='Job completed'?'ready':'pending'}`}>{applianceWorkflow(entry)==='dispatch'?'Awaiting assignment':applianceStatus(entry)}</span>}</td><td>{entry.technician||'Unassigned'}{warning&&<span className="appliance-row-warning" role="alert">{warning}</span>}</td><td>{fmt(entry.workDate)}</td><td>{fmt(entry.purchaseDate)}</td>{showTimeline?<td><button type="button" className="secondary appliance-timeline-button" aria-expanded={expanded} aria-label={`Status updates for ${entry.name}'s ${entry.item}`} onClick={()=>setTimelineId(expanded?null:entry.id)}>Track<ChevronDown size={13} aria-hidden="true"/></button></td>:<><td>{entry.createdBy||'—'}</td><td>{entry.updatedBy||'—'}</td></>}{!readOnly&&<td><div className="action-buttons">{canAssign?<button type="button" className="secondary appliance-assign-button" onClick={event=>{event.stopPropagation();openAssignment(entry);}}>Assign technician</button>:<button type="button" className="icon-btn" title="Edit appliance record" aria-label={`Edit ${entry.name}'s appliance`} onClick={event=>{event.stopPropagation();edit(entry);}}><Settings size={16}/></button>}<button type="button" className="icon-btn danger" title="Delete appliance record" aria-label={`Delete ${entry.name}'s appliance`} onClick={event=>{event.stopPropagation();onDelete(entry.id);}}><Trash2 size={16}/></button></div></td>}</tr>{expanded&&<tr className="appliance-timeline-row"><td colSpan="13"><ApplianceTimeline entry={entry}/></td></tr>}</React.Fragment>;})}
    </tbody></table></div>}
   <div className="table-foot">Showing {sortedEntries.length} of {selectedEntries.length} appliance records</div>
  </div>}
 </div>
}

function StoreRepairsPage({entries,categories=[],onCreateCategory,onDeleteCategory,loading,onExit,onSave,onDelete,onBulkSave}){
 const emptyForm=()=>({jobCardOrCustomer:'',contact:'',category:'',model:'',serial:'',status:'',issue:'',packaging:'',boxType:''});
 const [store,setStore]=useState('');
 const [choosingStore,setChoosingStore]=useState(true);
 const [showForm,setShowForm]=useState(false);
 const [form,setForm]=useState(emptyForm);
 const [editingId,setEditingId]=useState(null);
 const [busy,setBusy]=useState(false);
 const [search,setSearch]=useState('');
 const [keepAdding,setKeepAdding]=useState(false);
 const [formKey,setFormKey]=useState(0);
 const change=(field,value)=>setForm(current=>({...current,[field]:value}));
 const closeForm=()=>{setShowForm(false);setEditingId(null);setForm(emptyForm());};
 const chooseStore=value=>{setStore(value);setSearch('');setChoosingStore(false);};
 const edit=entry=>{
  setForm({jobCardOrCustomer:entry.jobCardOrCustomer,contact:entry.contact,category:entry.category||'Other',model:entry.model,serial:entry.serial,status:entry.status,issue:entry.issue,packaging:entry.packaging,boxType:entry.boxType||''});
  setEditingId(entry.id);
  setShowForm(true);
 };
 const submit=async event=>{
  event.preventDefault();
  setBusy(true);
  try{
   const saved=await onSave({...form,category:form.category.trim(),store,boxType:form.packaging==='Different box'?form.boxType:''},editingId);
   if(saved&&keepAdding&&!editingId){
    setForm({...emptyForm(),category:form.category.trim(),packaging:form.packaging});
    setFormKey(current=>current+1);
   }else if(saved)closeForm();
  }finally{setBusy(false);}
 };
 const storeEntries=entries.filter(entry=>entry.store===store);
 const term=search.trim().toLowerCase();
 const visible=storeEntries.filter(entry=>!term||[entry.jobCardOrCustomer,entry.contact,entry.category,entry.model,entry.serial,entry.status,entry.issue,entry.packaging,entry.boxType].some(value=>String(value||'').toLowerCase().includes(term)));
 const saveStoreBulk=(data,id)=>onBulkSave({...data,store,boxType:data.packaging==='Different box'?data.boxType:''},id);
 return <div className="data-register">
  {store&&<>
   <div className="page-intro"><div><p className="eyebrow">ITEMS WAITING REPAIR</p><h1>{store}</h1><p className="muted">{storeEntries.length} store repair items</p></div><div className="store-repair-actions"><button type="button" className="secondary" onClick={()=>setChoosingStore(true)}>Change store</button><button type="button" className="primary" onClick={()=>{setForm(emptyForm());setEditingId(null);setShowForm(true);}}><Plus size={16}/> Add item</button></div></div>
   {onBulkSave&&<BulkRecordTools config={BULK_RECORD_CONFIGS.storeRepair} records={storeEntries} onSave={saveStoreBulk}/>}
   <div className="panel table-panel data-table">
    <div className="table-toolbar"><label className="search-box"><Search size={16}/><input aria-label="Search store repair items" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search job card, category, customer, model…"/></label></div>
    {loading?<div className="empty">Loading store repair items…</div>:visible.length===0?<Empty text={storeEntries.length?'No matching store repair items.':'No items in this store yet.'}/>:
     <div className="table-scroll"><table><thead><tr><th>Job card / customer</th><th>Contact</th><th>Category</th><th>Model</th><th>Serial</th><th>Status</th><th>Issue</th><th>Packaging</th><th>Registered by</th><th>Updated by</th><th>Actions</th></tr></thead><tbody>
      {visible.map(entry=><tr key={entry.id}><td><strong>{entry.jobCardOrCustomer}</strong></td><td>{entry.contact}</td><td>{entry.category||'Other'}</td><td>{entry.model}</td><td>{entry.serial}</td><td>{entry.status}</td><td className="issue-cell" title={entry.issue}>{entry.issue}</td><td>{entry.packaging}{entry.packaging==='Different box'?` - ${entry.boxType}`:''}</td><td>{entry.createdBy||'—'}</td><td>{entry.updatedBy||'—'}</td><td><div className="action-buttons"><button type="button" className="icon-btn" title="Edit store repair item" aria-label={`Edit ${entry.jobCardOrCustomer}`} onClick={()=>edit(entry)}><Settings size={16}/></button><button type="button" className="icon-btn danger" title="Delete store repair item" aria-label={`Delete ${entry.jobCardOrCustomer}`} onClick={()=>onDelete(entry.id)}><Trash2 size={16}/></button></div></td></tr>)}
     </tbody></table></div>}
    <div className="table-foot">Showing {visible.length} of {storeEntries.length} items</div>
   </div>
  </>}
  {choosingStore&&<Overlay title="Choose a store" onClose={()=>store?setChoosingStore(false):onExit()}>
   <p className="muted">Select the store containing the items waiting for repair.</p>
   <div className="store-choice-actions"><button type="button" className="secondary" onClick={()=>chooseStore('MainStore')}>MainStore</button><button type="button" className="secondary" onClick={()=>chooseStore('Spare store')}>Spare store</button></div>
  </Overlay>}
  {showForm&&<Overlay title={editingId?'Edit store repair item':`Add item to ${store}`} onClose={closeForm}>
   <form key={formKey} className="panel data-form" onSubmit={submit}><div className="data-form-grid">
    <Field label="Job card or customer name *"><input required maxLength="120" value={form.jobCardOrCustomer} onChange={event=>change('jobCardOrCustomer',event.target.value)} placeholder="Job card number or customer name"/></Field>
    <Field label="Contact *"><input required maxLength="120" value={form.contact} onChange={event=>change('contact',event.target.value)} placeholder="Phone number"/></Field>
    <ItemTypeField itemTypes={categories} value={form.category} onChange={value=>change('category',value)} onCreateItemType={onCreateCategory} onDeleteItemType={onDeleteCategory} fieldLabel="Item category *" noun="category"/>
    <Field label="Model *"><input required maxLength="120" value={form.model} onChange={event=>change('model',event.target.value)} placeholder="Model number"/></Field>
    <Field label="Serial *"><input required maxLength="120" value={form.serial} onChange={event=>change('serial',event.target.value)} placeholder="Serial number"/></Field>
    {isTvItem(form.category)&&<LabelScanButton onResult={({model,serial})=>setForm(current=>({...current,...(model&&{model}),...(serial&&{serial})}))}/>}
    <Field label="Status *"><input required maxLength="120" value={form.status} onChange={event=>change('status',event.target.value)} placeholder="Repair status"/></Field>
    <Field label="Packaging *"><select required value={form.packaging} onChange={event=>change('packaging',event.target.value)}><option value="">Select packaging</option><option value="Original box">Original box</option><option value="Different box">Different box</option></select></Field>
    {form.packaging==='Different box'&&<Field label="Box type name *"><input required maxLength="120" value={form.boxType} onChange={event=>change('boxType',event.target.value)} placeholder="Box type name"/></Field>}
    <Field label="Issue *" wide><textarea required maxLength="2000" rows="3" value={form.issue} onChange={event=>change('issue',event.target.value)} placeholder="Describe the issue…"/></Field>
   </div><div className="form-actions"><div className="record-form-options">{!editingId&&<div className="record-continue-option"><button type="button" role="switch" aria-checked={keepAdding} aria-label="Add multiple items" className={`record-continue-toggle ${keepAdding?'enabled':''}`} onClick={()=>setKeepAdding(value=>!value)}><span/></button><span>Add multiple items</span></div>}<span className="muted tiny">All fields are required.</span></div><div className="data-form-actions"><button type="button" className="secondary" onClick={closeForm} disabled={busy}>{keepAdding&&!editingId?'Done':'Cancel'}</button><button className="primary" disabled={busy}>{busy?'Saving…':editingId?'Save changes':'Add item'}</button></div></div></form>
  </Overlay>}
 </div>;
}

function DeliveryNotesPage({entries,itemTypes=[],deliveryLocations=[],onCreateItemType,onDeleteItemType,onCreateDeliveryLocation,onDeleteDeliveryLocation,loading,onSave,onDelete,onBulkSave,readOnly=false}){
 const emptyForm=()=>({fromWhere:'',toWhere:'',deliveryDate:today(),items:[{type:'',model:'',serial:''}]});
 const [form,setForm]=useState(emptyForm);
 const [editingId,setEditingId]=useState(null);
 const [busy,setBusy]=useState(false);
 const [search,setSearch]=useState('');
 const [sort,setSort]=useState('newest');
 const [selectedDeliveryDate,setSelectedDeliveryDate]=useState(today());
 const [deliveryPdfBusy,setDeliveryPdfBusy]=useState(false);
 const [deliveryPdfError,setDeliveryPdfError]=useState('');
 const term=search.trim().toLowerCase();
 const getDeliveryItems=entry=>Array.isArray(entry.items)&&entry.items.length?entry.items:(entry.item||entry.model||entry.serial?[{type:entry.item||'',model:entry.model||'',serial:entry.serial||''}]:[]);
 const deliveryTypes=Array.from(new Map([...itemTypes,...entries.flatMap(entry=>getDeliveryItems(entry).map(item=>item.type)),...entries.map(entry=>entry.item||'')].map(type=>String(type||'').trim()).filter(Boolean).map(type=>[type.toLowerCase(),type])).values()).sort((a,b)=>a.localeCompare(b));
 const filteredEntries=entries.filter(entry=>{
  if(!readOnly&&selectedDeliveryDate&&entry.deliveryDate!==selectedDeliveryDate)return false;
  return !term||[entry.fromWhere,entry.toWhere,entry.location,entry.deliveryDate,...getDeliveryItems(entry).flatMap(item=>[item.type,item.model,item.serial])].some(value=>String(value??'').toLowerCase().includes(term));
 });
 const sortedEntries=[...filteredEntries].sort((a,b)=>sort==='oldest'?String(a.deliveryDate).localeCompare(String(b.deliveryDate)):String(b.deliveryDate).localeCompare(String(a.deliveryDate)));
 const reset=()=>{setForm(emptyForm());setEditingId(null);};
 const change=(field,value)=>setForm(current=>({...current,[field]:value}));
 const updateItem=(index,field,value)=>setForm(current=>({...current,items:current.items.map((item,itemIndex)=>itemIndex===index?{...item,[field]:value}:item)}));
 const addItem=()=>setForm(current=>({...current,items:[...current.items,{type:'',model:'',serial:''}]}));
 const removeItem=index=>setForm(current=>({...current,items:current.items.filter((_,itemIndex)=>itemIndex!==index)}));
 const submit=async(event)=>{
  event.preventDefault();
  setBusy(true);
  const items=form.items.map(item=>({type:item.type.trim(),model:item.model.trim(),serial:item.serial.trim()}));
  const saved=await onSave({
   fromWhere:form.fromWhere.trim(),
   toWhere:form.toWhere.trim(),
   deliveryDate:form.deliveryDate,
   items,
   item:items[0]?.type||'',
   model:items[0]?.model||'',
   serial:items[0]?.serial||'',
  },editingId);
  if(saved)reset();
  setBusy(false);
 };
 const edit=entry=>{
  setEditingId(entry.id);
  const items=getDeliveryItems(entry);
  setForm({
   fromWhere:entry.fromWhere||entry.location||'',
   toWhere:entry.toWhere||entry.location||'',
   deliveryDate:entry.deliveryDate,
   items:items.length?items.map(item=>({...item})):[{type:'',model:'',serial:''}],
  });
 };
 const downloadPdf=async()=>{
  if(!selectedDeliveryDate)return;
  setDeliveryPdfError('');
  setDeliveryPdfBusy(true);
  try{
   const dateEntries=entries.filter(entry=>entry.deliveryDate===selectedDeliveryDate);
   const {downloadDeliveryNotePdf}=await import('./deliveryNotePdf');
   await downloadDeliveryNotePdf(dateEntries,selectedDeliveryDate);
  }catch(error){
   console.error(error);
   setDeliveryPdfError(`Could not download delivery note PDF: ${error instanceof Error?error.message:String(error)}`);
  }finally{
   setDeliveryPdfBusy(false);
  }
 };
 const formElement=<form className="panel data-form" onSubmit={submit}>
  <div className="data-form-grid">
   <ItemTypeField itemTypes={deliveryLocations} value={form.fromWhere} onChange={value=>change('fromWhere',value)} onCreateItemType={onCreateDeliveryLocation} onDeleteItemType={onDeleteDeliveryLocation} fieldLabel="From where *" noun="location"/>
   <ItemTypeField itemTypes={deliveryLocations} value={form.toWhere} onChange={value=>change('toWhere',value)} onCreateItemType={onCreateDeliveryLocation} onDeleteItemType={onDeleteDeliveryLocation} fieldLabel="To where *" noun="location"/>
   <Field label="Date delivered *" wide><input className="delivery-date-input" type="date" required value={form.deliveryDate} onChange={event=>change('deliveryDate',event.target.value)}/></Field>
  </div>
  <div className="delivery-items-section">
   <div className="delivery-items-heading"><div><strong>Delivered items</strong><span>Type, model, and serial number</span></div><button type="button" className="secondary" onClick={addItem}><Plus size={15}/> Add item</button></div>
   <div className="delivery-item-list">{form.items.map((item,index)=><div className="delivery-item-row" key={index}>
    <ItemTypeField itemTypes={deliveryTypes} value={item.type} onChange={value=>updateItem(index,'type',value)} onCreateItemType={onCreateItemType} onDeleteItemType={onDeleteItemType} fieldLabel={`Type ${index+1} *`} noun="item type"/>
    <Field label={`Model ${index+1} *`}><input required maxLength="120" value={item.model} onChange={event=>updateItem(index,'model',event.target.value)} placeholder="Model number"/></Field>
    <Field label={`Serial ${index+1} *`}><input required maxLength="120" value={item.serial} onChange={event=>updateItem(index,'serial',event.target.value)} placeholder="Serial number"/></Field>
    {isTvItem(item.type)&&<LabelScanButton onResult={({model,serial})=>setForm(current=>({...current,items:current.items.map((row,rowIndex)=>rowIndex===index?{...row,...(model&&{model}),...(serial&&{serial})}:row)}))}/>}
    <button type="button" className="icon-btn danger delivery-item-remove" title="Remove delivered item" aria-label="Remove delivered item" disabled={form.items.length===1} onClick={()=>removeItem(index)}><Trash2 size={16}/></button>
   </div>)}</div>
  </div>
  <div className="form-actions"><span className="muted tiny">All delivery note details are required.</span><div className="data-form-actions">{editingId&&<button className="secondary" type="button" onClick={reset}>Cancel</button>}<button className="primary" disabled={busy}>{busy?'Saving…':editingId?'Save changes':'Add delivery note'}</button></div></div>
 </form>;
 return <div className="data-register">
  <div className="page-intro"><div><p className="eyebrow">DELIVERY REGISTER</p><h1>Delivery notes</h1><p className="muted">{entries.length} delivery notes</p></div></div>
  {onBulkSave&&<BulkRecordTools config={BULK_RECORD_CONFIGS.deliveryNote} records={entries} onSave={onBulkSave}/>}
  {!readOnly&&(editingId?<Overlay title="Edit delivery note" onClose={reset}>{formElement}</Overlay>:formElement)}
  <div className="panel table-panel data-table">
    <div className="table-toolbar">{readOnly?<RegisterFilters search={search} setSearch={setSearch} sort={sort} setSort={setSort} placeholder="Search location, type, model, serial…" sortOptions={[{value:'newest',label:'Newest delivery first'},{value:'oldest',label:'Oldest delivery first'}]}/>:<>
     <div className="delivery-date-filter"><label htmlFor="delivery-note-date">Date delivered</label><input id="delivery-note-date" type="date" value={selectedDeliveryDate} onChange={event=>{setSelectedDeliveryDate(event.target.value);setDeliveryPdfError('');}}/></div>
     <span className="muted">{sortedEntries.length} of {entries.length} records</span>
     <button type="button" className="secondary" disabled={!selectedDeliveryDate||deliveryPdfBusy} onClick={downloadPdf}><Download size={16}/>{deliveryPdfBusy?'Preparing PDF…':'Download PDF'}</button>
    </>}</div>
    {deliveryPdfError&&<div className="error delivery-pdf-error" role="alert">{deliveryPdfError}</div>}
   {loading?<div className="empty">Loading delivery notes…</div>:sortedEntries.length===0?<Empty text={entries.length?'No matching delivery notes.':'No delivery notes yet.'}/>:
    <div className="table-scroll"><table className="receive-note-table"><thead><tr><th>Date delivered</th><th>From</th><th>To</th><th>Delivered items</th><th>Registered by</th><th>Updated by</th>{!readOnly&&<th>Actions</th>}</tr></thead><tbody>
    {sortedEntries.map(entry=>{
     const items=getDeliveryItems(entry);
     return <tr key={entry.id}><td><strong className="delivery-date-cell">{fmt(entry.deliveryDate)}</strong></td><td>{entry.fromWhere||entry.location||'—'}</td><td>{entry.toWhere||entry.location||'—'}</td><td><div className="delivery-item-summary">{items.map((item,index)=><div key={index}><strong>{item.type||'—'}</strong><span>{item.model||'—'} · {item.serial||'—'}</span></div>)}</div></td><td>{entry.createdBy||'—'}</td><td>{entry.updatedBy||'—'}</td>{!readOnly&&<td><div className="action-buttons"><button className="icon-btn" title="Edit delivery note" onClick={()=>edit(entry)}><Settings size={16}/></button><button className="icon-btn danger" title="Delete delivery note" onClick={()=>onDelete(entry.id)}><Trash2 size={16}/></button></div></td>}</tr>;
    })}
    </tbody></table></div>}
   <div className="table-foot">Showing {sortedEntries.length} of {entries.length} delivery notes</div>
  </div>
 </div>
}

function LocationField({locations,value,onChange}){
 const [open,setOpen]=useState(false);
 const [activeIndex,setActiveIndex]=useState(-1);
 const controlRef=useRef(null);
 const name=value.trim();
 const exactMatch=locations.find(location=>location.toLowerCase()===name.toLowerCase());
 const filteredLocations=locations.filter(location=>location.toLowerCase().includes(name.toLowerCase()));
 const canCreate=Boolean(name)&&!exactMatch;
 useEffect(()=>{
  const closeOnOutsideClick=event=>{
   if(!controlRef.current?.contains(event.target))setOpen(false);
  };
  document.addEventListener('pointerdown',closeOnOutsideClick);
  return()=>document.removeEventListener('pointerdown',closeOnOutsideClick);
 },[]);
 const selectLocation=location=>{
  onChange(location);
  setOpen(false);
  setActiveIndex(-1);
 };
 const handleKeyDown=event=>{
  if(event.key==='Escape'){setOpen(false);return;}
  if(event.key==='ArrowDown'){
   event.preventDefault();
   setOpen(true);
   setActiveIndex(index=>Math.min(index+1,filteredLocations.length-1));
  }else if(event.key==='ArrowUp'){
   event.preventDefault();
   setOpen(true);
   setActiveIndex(index=>Math.max(index-1,-1));
  }else if(event.key==='Enter'&&open){
   if(activeIndex>=0&&filteredLocations[activeIndex]){
    event.preventDefault();
    selectLocation(filteredLocations[activeIndex]);
   }else if(canCreate){
    event.preventDefault();
    selectLocation(name);
   }else if(exactMatch){
    event.preventDefault();
    selectLocation(exactMatch);
   }
  }
 };
 return <div className="field">
  <span>Location *</span>
  <div className="item-type-autocomplete" ref={controlRef}>
   <input required maxLength="160" role="combobox" aria-label="Location" aria-autocomplete="list" aria-expanded={open} aria-controls="delivery-location-options" aria-activedescendant={open&&activeIndex>=0?`delivery-location-option-${activeIndex}`:undefined} value={value} placeholder="Type or select a location" onFocus={()=>setOpen(true)} onChange={event=>{onChange(event.target.value);setOpen(true);setActiveIndex(-1);}} onKeyDown={handleKeyDown}/>
   {open&&<div className="item-type-dropdown">
    {canCreate&&<button type="button" className="item-type-create-option" onMouseDown={event=>event.preventDefault()} onClick={()=>selectLocation(name)}><Plus size={15}/><span>Create <strong>“{name}”</strong></span></button>}
    <div id="delivery-location-options" role="listbox" aria-label="Available locations">
     {filteredLocations.map((location,index)=><button type="button" role="option" id={`delivery-location-option-${index}`} aria-selected={location.toLowerCase()===value.toLowerCase()} className={`item-type-option ${index===activeIndex?'active':''}`} key={location} onMouseDown={event=>event.preventDefault()} onClick={()=>selectLocation(location)}>{location}</button>)}
     {!filteredLocations.length&&!canCreate&&<div className="item-type-no-results">No matching locations.</div>}
    </div>
   </div>}
  </div>
 </div>;
}

function ACTeamPage({surveys,loading,invoices,invoicesLoading,onSaveSurvey,onDeleteSurvey,onSaveInvoice,onUpdateInvoicePayment}){
 const emptyForm=()=>({clientName:'',clientContact:'',clientEmail:'',siteLocation:'',surveyDate:today(),surveyTime:new Date().toTimeString().slice(0,5),visitDate:'',visitTime:'',acType:'Split',capacity:'',units:'1',surveyNotes:'',requirements:'',status:'Pending Survey'});
 const [section,setSection]=useState('overview');
 const [form,setForm]=useState(emptyForm);
 const [editingId,setEditingId]=useState(null);
 const [showForm,setShowForm]=useState(false);
 const [search,setSearch]=useState('');
 const [busy,setBusy]=useState(false);
 const change=(field,value)=>setForm(current=>({...current,[field]:value}));
 const closeForm=()=>{setShowForm(false);setEditingId(null);setForm(emptyForm());};
 const edit=survey=>{
  setEditingId(survey.id);
  setForm({clientName:survey.clientName||'',clientContact:survey.clientContact||'',clientEmail:survey.clientEmail||'',siteLocation:survey.siteLocation||'',surveyDate:survey.surveyDate||today(),surveyTime:survey.surveyTime||currentTime(),visitDate:survey.visitDate||'',visitTime:survey.visitTime||'',acType:survey.acType||'Split',capacity:survey.capacity||'',units:String(survey.units||1),surveyNotes:survey.surveyNotes||'',requirements:survey.requirements||'',status:survey.status||'Pending Survey'});
  setShowForm(true);
 };
 const submit=async(event)=>{
  event.preventDefault();
  setBusy(true);
  const saved=await onSaveSurvey({...form,clientName:form.clientName.trim(),clientContact:form.clientContact.trim(),clientEmail:form.clientEmail.trim(),siteLocation:form.siteLocation.trim(),capacity:form.capacity.trim(),units:Number(form.units),surveyNotes:form.surveyNotes.trim(),requirements:form.requirements.trim()},editingId);
  if(saved)closeForm();
  setBusy(false);
 };
 const term=search.trim().toLowerCase();
 const filtered=[...surveys].filter(survey=>!term||[survey.clientName,survey.clientContact,survey.siteLocation,survey.surveyDate,survey.visitDate,survey.acType,survey.capacity,survey.status].some(value=>String(value??'').toLowerCase().includes(term))).sort((a,b)=>`${b.surveyDate}T${b.surveyTime}`.localeCompare(`${a.surveyDate}T${a.surveyTime}`));
 const scheduled=surveys.filter(survey=>survey.visitDate);
 const acInvoices=invoices.filter(invoice=>invoice.department==='AC');
 const paidInvoices=acInvoices.filter(invoice=>invoice.paymentStatus==='Already Paid');
 const pendingInvoices=acInvoices.filter(invoice=>invoice.paymentStatus!=='Already Paid');
 const statusBadge=status=>{
  const className=status==='Completed'?'ready':status==='Cancelled'?'pending':'pending';
  return <span className={`badge ${className}`}>{status}</span>;
 };
 return <div className="ac-team-page data-register">
  <div className="page-intro">
   <div><p className="eyebrow">SPECIALIST WORKSPACE</p><h1>AC Team</h1><p className="muted">Site surveys, visit dates, and AC client invoices.</p></div>
   {section==='surveys'&&<button type="button" className="primary" onClick={()=>setShowForm(true)}><Plus size={17}/> Add survey record</button>}
  </div>
  <div className="segmented ac-team-tabs" role="group" aria-label="AC team sections">
   <button type="button" className={section==='overview'?'selected':''} aria-pressed={section==='overview'} onClick={()=>setSection('overview')}>Overview</button>
   <button type="button" className={section==='surveys'?'selected':''} aria-pressed={section==='surveys'} onClick={()=>setSection('surveys')}>Survey records</button>
   <button type="button" className={section==='schedule'?'selected':''} aria-pressed={section==='schedule'} onClick={()=>setSection('schedule')}>Program dates</button>
   <button type="button" className={section==='invoices'?'selected':''} aria-pressed={section==='invoices'} onClick={()=>setSection('invoices')}>Invoices</button>
  </div>
  {section==='overview'&&<>
   <div className="stats-grid ac-team-summary">
    <Stat title="Survey records" value={loading?'…':surveys.length} note={`${surveys.filter(survey=>survey.status==='Pending Survey').length} pending surveys`} icon={ClipboardList} tone="navy"/>
    <Stat title="Site visits programmed" value={loading?'…':scheduled.length} note={`${surveys.filter(survey=>survey.status==='Visit Scheduled').length} marked visit scheduled`} icon={CalendarDays} tone="green"/>
    <Stat title="AC invoices" value={invoicesLoading?'…':acInvoices.length} note={`${pendingInvoices.length} pending · ${paidInvoices.length} paid`} icon={FileText} tone="amber"/>
   </div>
   <div className="ac-team-links">
    <section className="panel ac-team-link-card"><div><h2>Survey data records</h2><p>Record client details, site information, AC requirements, and survey findings.</p></div><button type="button" className="secondary" onClick={()=>setSection('surveys')}>Open records</button></section>
    <section className="panel ac-team-link-card"><div><h2>Program dates</h2><p>Review survey and site-visit dates for every AC project.</p></div><button type="button" className="secondary" onClick={()=>setSection('schedule')}>View schedule</button></section>
    <section className="panel ac-team-link-card"><div><h2>Client invoices</h2><p>Create and print invoices specifically for AC work.</p></div><button type="button" className="secondary" onClick={()=>setSection('invoices')}>Open invoices</button></section>
   </div>
  </>}
  {(section==='surveys'||section==='schedule')&&<>
   <div className="panel table-panel data-table">
    <div className="table-toolbar"><label className="search-box"><Search size={16}/><input type="search" aria-label="Search AC surveys" placeholder="Search client, location, AC type, status…" value={search} onChange={event=>setSearch(event.target.value)}/></label><span className="muted">{section==='schedule'?`${scheduled.length} programmed visits`:`${filtered.length} survey records`}</span></div>
    {loading?<div className="empty">Loading AC surveys…</div>:(section==='schedule'?scheduled:filtered).length===0?<Empty text={section==='schedule'?'No site visits have been programmed yet.':'No AC survey records yet.'}/>:
     <div className="table-scroll"><table className="ac-survey-table"><thead><tr><th>Client / contact</th><th>Site location</th><th>AC details</th><th>Survey date</th><th>Site visit</th><th>Status</th><th>Actions</th></tr></thead><tbody>
      {[...(section==='schedule'?scheduled:filtered)].sort((a,b)=>`${a.visitDate||a.surveyDate}T${a.visitTime||a.surveyTime}`.localeCompare(`${b.visitDate||b.surveyDate}T${b.visitTime||b.surveyTime}`)).map(survey=><tr key={survey.id}><td><strong>{survey.clientName}</strong><span className="table-subtext">{survey.clientContact}</span></td><td>{survey.siteLocation}</td><td><strong>{survey.acType}</strong>{survey.capacity&&<span className="table-subtext">{survey.capacity}</span>}<span className="table-subtext">{survey.units||1} unit(s)</span></td><td>{fmt(survey.surveyDate)}<span className="table-subtext">{survey.surveyTime}</span></td><td>{survey.visitDate?fmt(survey.visitDate):'Not set'}<span className="table-subtext">{survey.visitTime||'Time not set'}</span></td><td>{statusBadge(survey.status)}</td><td><div className="action-buttons"><button className="icon-btn" title="Edit survey" onClick={()=>edit(survey)}><Settings size={16}/></button><button className="icon-btn danger" title="Delete survey" onClick={()=>onDeleteSurvey(survey.id)}><Trash2 size={16}/></button></div></td></tr>)}
     </tbody></table></div>}
   </div>
  </>}
  {section==='invoices'&&<InvoicePage invoices={invoices} loading={invoicesLoading} onSave={onSaveInvoice} onUpdatePayment={onUpdateInvoicePayment} department="AC"/>}
  {showForm&&<Overlay title={editingId?'Edit AC survey record':'Add AC survey record'} className="ac-survey-form-overlay" onClose={closeForm}>
   <form className="panel data-form" onSubmit={submit}>
    <div className="data-form-grid">
     <Field label="Client name *"><input required maxLength="120" value={form.clientName} onChange={event=>change('clientName',event.target.value)} placeholder="Client or company name"/></Field>
     <Field label="Client contact *"><input required maxLength="40" value={form.clientContact} onChange={event=>change('clientContact',event.target.value)} placeholder="+254…"/></Field>
     <Field label="Client email"><input type="email" maxLength="160" value={form.clientEmail} onChange={event=>change('clientEmail',event.target.value)}/></Field>
     <Field label="AC type *"><select required value={form.acType} onChange={event=>change('acType',event.target.value)}>{['Split','Cassette','Ducted','VRF','Window','Portable','Other'].map(type=><option key={type}>{type}</option>)}</select></Field>
     <Field label="Site location *" wide><textarea required maxLength="300" rows="2" value={form.siteLocation} onChange={event=>change('siteLocation',event.target.value)} placeholder="Building, room, address or landmark"/></Field>
     <Field label="Survey date *"><input type="date" required value={form.surveyDate} onChange={event=>change('surveyDate',event.target.value)}/></Field>
     <Field label="Survey time *"><input type="time" required value={form.surveyTime} onChange={event=>change('surveyTime',event.target.value)}/></Field>
     <Field label="Programmed visit date"><input type="date" value={form.visitDate} onChange={event=>change('visitDate',event.target.value)}/></Field>
     <Field label="Programmed visit time"><input type="time" value={form.visitTime} onChange={event=>change('visitTime',event.target.value)}/></Field>
     <Field label="Capacity"><input maxLength="80" value={form.capacity} onChange={event=>change('capacity',event.target.value)} placeholder="e.g. 1.5 HP / 12,000 BTU"/></Field>
     <Field label="Number of units *"><input type="number" required min="1" step="1" value={form.units} onChange={event=>change('units',event.target.value)}/></Field>
     <Field label="Status *"><select required value={form.status} onChange={event=>change('status',event.target.value)}>{['Pending Survey','Survey Done','Visit Scheduled','Completed','Cancelled'].map(status=><option key={status}>{status}</option>)}</select></Field>
     <Field label="Survey notes" wide><textarea maxLength="1000" rows="3" value={form.surveyNotes} onChange={event=>change('surveyNotes',event.target.value)} placeholder="Measurements, conditions, findings…"/></Field>
     <Field label="Client requirements" wide><textarea maxLength="1000" rows="3" value={form.requirements} onChange={event=>change('requirements',event.target.value)} placeholder="Units, cooling area, accessories, or special requirements…"/></Field>
    </div>
    <div className="form-actions"><button type="button" className="secondary" onClick={closeForm}>Cancel</button><button type="submit" className="primary" disabled={busy}>{busy?'Saving…':editingId?'Save changes':'Save survey record'}</button></div>
   </form>
  </Overlay>}
 </div>;
}

function CallsPage({calls,loading,view,onSave,onDelete,readOnly=false}){
 const emptyForm=()=>({callerName:'',contact:'',recordedDate:'',recordedTime:'',hasItem:false,itemType:'',model:'',issue:'',status:'Pending'});
 const [form,setForm]=useState(emptyForm);
 const [editingId,setEditingId]=useState(null);
 const [clock,setClock]=useState(()=>new Date());
 const [manualDate,setManualDate]=useState(false);
 const [manualTime,setManualTime]=useState(false);
 const [busy,setBusy]=useState(false);
 const [search,setSearch]=useState('');
 const [sort,setSort]=useState('newest');
 const [section,setSection]=useState('register');
 const [activeView,setActiveView]=useState(view);
 const isArchive=activeView==='archive';
 useEffect(()=>{
  if(readOnly)return;
  const unsubscribe=subscribeToMinuteClock(setClock);
  const refresh=()=>setClock(new Date());
  window.addEventListener('focus',refresh);
  document.addEventListener('visibilitychange',refresh);
  return ()=>{unsubscribe();window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};
 },[readOnly]);
 const recordedDate=editingId!==null||manualDate?form.recordedDate:localDateInputValue(clock);
 const recordedTime=editingId!==null||manualTime?form.recordedTime:clock.toTimeString().slice(0,5);
 const viewCalls=calls.filter(call=>isArchive?call.status==='Sorted':call.status!=='Sorted');
 const term=search.trim().toLowerCase();
 const filteredCalls=viewCalls.filter(call=>!term||[call.callerName,call.contact,call.recordedDate,call.recordedTime,call.itemType,call.model,call.issue,call.status].some(value=>String(value??'').toLowerCase().includes(term)));
 const sortedCalls=[...filteredCalls].sort((a,b)=>{
  const dateA=`${a.recordedDate}T${a.recordedTime}`;
  const dateB=`${b.recordedDate}T${b.recordedTime}`;
  return sort==='oldest'?dateA.localeCompare(dateB):dateB.localeCompare(dateA);
 });
 const reset=()=>{setForm(emptyForm());setEditingId(null);setManualDate(false);setManualTime(false);setClock(new Date());};
 const change=(field,value)=>setForm(current=>({...current,[field]:value}));
 const submit=async(event)=>{
  event.preventDefault();
  setBusy(true);
  const now=new Date();
  const saved=await onSave({...form,recordedDate:editingId!==null||manualDate?form.recordedDate:localDateInputValue(now),recordedTime:editingId!==null||manualTime?form.recordedTime:now.toTimeString().slice(0,5),callerName:form.callerName.trim(),contact:form.contact.trim(),itemType:form.hasItem?form.itemType.trim():'',model:form.hasItem?form.model.trim():'',issue:form.issue.trim()},editingId);
  if(saved)reset();
  setBusy(false);
 };
 const edit=call=>{
  setEditingId(call.id);
  setForm({callerName:call.callerName,contact:call.contact||'',recordedDate:call.recordedDate,recordedTime:call.recordedTime,hasItem:!!call.hasItem,itemType:call.itemType||'',model:call.model||'',issue:call.issue,status:call.status||'Pending'});
 };
 const formElement=<form className="panel data-form" onSubmit={submit}>
  <div className="data-form-grid">
   <Field label="Caller name *"><input required value={form.callerName} onChange={event=>change('callerName',event.target.value)} placeholder="Caller name"/></Field>
   <Field label="Contact *"><input type="tel" required maxLength="120" value={form.contact} onChange={event=>change('contact',event.target.value)} placeholder="Phone number"/></Field>
   <Field label="Date recorded *"><input type="date" required value={recordedDate} onChange={event=>{setManualDate(true);change('recordedDate',event.target.value);}}/></Field>
   <Field label="Time recorded *"><input type="time" required value={recordedTime} onChange={event=>{setManualTime(true);change('recordedTime',event.target.value);}}/></Field>
   <Field label="Call status *"><select required value={form.status} onChange={event=>change('status',event.target.value)}><option value="Pending">Pending</option><option value="Sorted">Sorted</option></select></Field>
   <div className="record-continue-option call-item-toggle"><button type="button" role="switch" aria-checked={form.hasItem} aria-label="Record an item" className={`record-continue-toggle ${form.hasItem?'enabled':''}`} onClick={()=>change('hasItem',!form.hasItem)}><span/></button><span>Record an item</span></div>
   {form.hasItem&&<><Field label="Item name / type *"><input required maxLength="120" value={form.itemType} onChange={event=>change('itemType',event.target.value)} placeholder="e.g. Television"/></Field><Field label="Model number"><input maxLength="120" value={form.model} onChange={event=>change('model',event.target.value)} placeholder="Model number, if known"/></Field></>}
   <Field label="Issue to be sorted *" wide><textarea required rows="3" value={form.issue} onChange={event=>change('issue',event.target.value)} placeholder="Describe the issue…"/></Field>
  </div>
  <div className="form-actions"><span className="muted tiny">Sorted calls move to the archive automatically.</span><div className="data-form-actions">{editingId&&<button className="secondary" type="button" onClick={reset}>Cancel</button>}<button className="primary" disabled={busy}>{busy?'Saving…':editingId?'Save changes':'Add call'}</button></div></div>
 </form>;
 const statusBadge=call=><span className={`badge ${call.status==='Sorted'?'ready':'pending'}`}>{call.status==='Sorted'?'Sorted':'Pending'}</span>;
 return <div className="data-register">
  <div className="page-intro"><div><p className="eyebrow">CALL REGISTER</p><h1>{readOnly?(isArchive?'Archive calls':'Pending calls'):'Pending calls'}</h1><p className="muted">{readOnly?`${viewCalls.length} ${isArchive?'archived':'pending'} calls`:'Register calls or review pending and archived calls.'}</p></div></div>
  {!readOnly&&<div className="segmented call-view-tabs" role="group" aria-label="Call register sections">
   <button type="button" className={section==='register'?'selected':''} aria-pressed={section==='register'} onClick={()=>setSection('register')}>Register call</button>
   <button type="button" className={section==='records'?'selected':''} aria-pressed={section==='records'} onClick={()=>setSection('records')}>Call records</button>
  </div>}
  {!readOnly&&(editingId?<Overlay title="Edit call" onClose={reset}>{formElement}</Overlay>:section==='register'&&formElement)}
  {!readOnly&&section==='records'&&<div className="segmented call-view-tabs call-status-tabs" role="group" aria-label="Filter calls by status">
   <button type="button" className={!isArchive?'selected':''} aria-pressed={!isArchive} onClick={()=>setActiveView('pending')}>Pending<span className="status-filter-count">{calls.filter(call=>call.status!=='Sorted').length}</span></button>
   <button type="button" className={isArchive?'selected':''} aria-pressed={isArchive} onClick={()=>setActiveView('archive')}>Archive<span className="status-filter-count">{calls.filter(call=>call.status==='Sorted').length}</span></button>
  </div>}
  {(readOnly||section==='records')&&<div className="panel table-panel data-table">
   <div className="table-toolbar"><RegisterFilters search={search} setSearch={setSearch} sort={sort} setSort={setSort} placeholder="Search caller, contact, item, model, issue…" sortOptions={[{value:'newest',label:'Newest first'},{value:'oldest',label:'Oldest first'}]}/></div>
   {loading?<div className="empty">Loading calls…</div>:sortedCalls.length===0?<Empty text={viewCalls.length?'No matching calls.':`No ${isArchive?'archived':'pending'} calls yet.`}/>:
    <div className="table-scroll"><table className="calls-table"><thead><tr><th>Caller name</th><th>Contact</th><th>Date recorded</th><th>Time</th><th>Item</th><th>Model</th><th>Issue to be sorted</th><th>Status</th><th>Registered by</th><th>Updated by</th>{!readOnly&&<th>Actions</th>}</tr></thead><tbody>
     {sortedCalls.map(call=><tr key={call.id}><td><strong>{call.callerName}</strong></td><td>{call.contact||'—'}</td><td>{fmt(call.recordedDate)}</td><td>{call.recordedTime}</td><td>{call.hasItem?call.itemType||'—':'—'}</td><td>{call.hasItem?call.model||'—':'—'}</td><td>{call.issue}</td><td>{statusBadge(call)}</td><td>{call.createdBy||'—'}</td><td>{call.updatedBy||'—'}</td>{!readOnly&&<td><div className="action-buttons">{call.status!=='Sorted'&&<button className="icon-btn" title="Mark call as sorted" onClick={()=>onSave({...call,status:'Sorted'},call.id)}><Check size={16}/></button>}<button className="icon-btn" title="Edit call" onClick={()=>edit(call)}><Settings size={16}/></button><button className="icon-btn danger" title="Delete call" onClick={()=>onDelete(call.id)}><Trash2 size={16}/></button></div></td>}</tr>)}
    </tbody></table></div>}
   <div className="table-foot">Showing {sortedCalls.length} of {viewCalls.length} calls</div>
  </div>}
 </div>
}

function RecordsPage({page,records,allCount,search,setSearch,recordType,setRecordType,loading,onEdit,onDelete,onNew,onBulkSave,readOnly=false,rowActionOverlay=false,deletingRecordIds=new Set(),tableScrollClass=''}){
 const title='All service records';
 const [sort,setSort]=useState('number');
 const [selectedRecord,setSelectedRecord]=useState(null);
 const [viewingRecord,setViewingRecord]=useState(null);
 const jobCards=records.filter(record=>record.recordType!=='gatePass');
 const gatePasses=records.filter(record=>record.recordType==='gatePass');
 const isGatePass=page==='records'&&recordType==='gatePass';
 const categoryRecords=isGatePass?gatePasses:jobCards;
 const term=search.trim().toLowerCase();
 const matchingRecords=categoryRecords.filter(record=>{
   const fields=isGatePass
    ?[record.gatePassNumber,record.itemType,record.model,record.serial,record.collectionDate,record.destination,record.clientName]
    :[record.jobCard,record.date,hasNoReceivedDate(record)?'N/A':'',record.itemType,record.model,record.customerName,record.replacementModel,record.serial,record.issue,record.contact,record.status];
   return !term||fields.some(value=>String(value??'').toLowerCase().includes(term));
 });
 const visibleRecords=matchingRecords;
 const sortDate=record=>isGatePass?record.collectionDate:(hasNoReceivedDate(record)?record.createdAt:record.date);
 const sorted=[...visibleRecords].sort((a,b)=>sort==='number'?compareRecordNumbers(a,b,isGatePass):sort==='oldest'?String(sortDate(a)).localeCompare(String(sortDate(b))):String(sortDate(b)).localeCompare(String(sortDate(a))));
 const recordCount=isGatePass?gatePasses.length:jobCards.length;
 const openRecordActions=(event,record)=>{
  if(!rowActionOverlay||event.target.closest('button'))return;
  setSelectedRecord(record);
 };
 const recordDetails=record=>record.recordType==='gatePass'
 ?[['Gate pass number',record.gatePassNumber],['Item type',record.itemType||'Uncategorized'],['Model',record.model],['Serial number',record.serial],['Date of collection',record.collectionDate?fmt(record.collectionDate):''],['Destination',record.destination],['Client name',record.clientName],['Registered by',record.createdBy],['Updated by',record.updatedBy]]
 :[['Job card',record.jobCard],['Date received',receivedDateDisplay(record)],['Item type',record.itemType||'Uncategorized'],['Product',record.model],['Customer name',record.customerName],['Replacement model',record.replacementModel],['Serial number',record.serial],['Issue',record.issue],['Contact',record.contact],['Status',record.status],['Ready category',record.readyCategory],['Technician',record.technician],['Previous remarks',record.remarks],['Registered by',record.createdBy],['Updated by',record.updatedBy]].filter(([,value])=>value!==''&&value!=null);
 return <>
  <div className="page-intro">
    <div><p className="eyebrow">SERVICE REGISTER</p><h1>{title}</h1><p className="muted">{page==='records'?`${allCount} records in the register`:`${jobCards.length} job cards across all statuses`}</p></div>
   {!readOnly&&onNew&&<button className="primary" onClick={onNew}><Plus size={17}/> New record</button>}
  </div>
   {page==='records'&&<div className="segmented record-type-tabs" role="group" aria-label="Filter records by category">
    <button type="button" className={!isGatePass?'selected':''} aria-pressed={!isGatePass} onClick={()=>setRecordType('jobCard')}>Job cards<span className="status-filter-count">{jobCards.length}</span></button>
    <button type="button" className={isGatePass?'selected':''} aria-pressed={isGatePass} onClick={()=>setRecordType('gatePass')}>Gate passes<span className="status-filter-count">{gatePasses.length}</span></button>
   </div>}
  {page==='records'&&onBulkSave&&<BulkRecordTools key={isGatePass?'gatePass':'jobCard'} config={isGatePass?BULK_RECORD_CONFIGS.gatePass:BULK_RECORD_CONFIGS.jobCard} records={categoryRecords} onSave={onBulkSave}/>}
  <div className="panel table-panel records-table-panel">
    <div className="records-table-heading">
     <div><span className="records-table-heading-icon"><ClipboardList size={17}/></span><div><strong>{isGatePass?'Gate pass register':'Job card register'}</strong><small>{recordCount} total {isGatePass?'gate passes':'job cards'}</small></div></div>
     <span className="records-live-status"><span/> Live updates</span>
    </div>
    <div className="table-toolbar"><RegisterFilters search={search} setSearch={setSearch} sort={sort} setSort={setSort} placeholder={isGatePass?'Search gate pass, model, serial, date, destination, client…':'Search job card, model, serial, contact…'} sortOptions={[{value:'number',label:isGatePass?'Gate pass number':'Job card number'},{value:'newest',label:'Newest first'},{value:'oldest',label:'Oldest first'}]}/></div>
    {loading?<div className="empty">Loading records…</div>:sorted.length===0?<Empty text={`No matching ${isGatePass?'gate pass':'job card'} records found.`}/>:
     <div className={`table-scroll ${tableScrollClass}`}>{isGatePass?<table className="gate-pass-table">
      <thead><tr><th>Gate pass number</th><th>Item type</th><th>Model number</th><th>Serial number</th><th>Date of collection</th><th>Destination</th><th>Client name</th><th>Registered by</th><th>Updated by</th>{!readOnly&&!rowActionOverlay&&<th>Actions</th>}</tr></thead>
      <tbody>{sorted.map(r=><tr key={r.id} className={`${rowActionOverlay?'record-action-row':''} ${deletingRecordIds.has(r.id)?'is-deleting':''}`} tabIndex={rowActionOverlay?0:undefined} aria-label={rowActionOverlay?`Actions for gate pass ${r.model}`:undefined} onClick={event=>openRecordActions(event,r)} onKeyDown={event=>{if(rowActionOverlay&&event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();setSelectedRecord(r);}}}>
       <td><strong className="job-number">{r.gatePassNumber||'—'}</strong></td><td>{r.itemType||'Uncategorized'}</td><td><strong>{r.model}</strong></td><td>{r.serial}</td><td>{fmt(r.collectionDate)}</td><td>{r.destination}</td><td>{r.clientName}</td>
       <td>{r.createdBy||'—'}</td><td>{r.updatedBy||'—'}</td>
       {!readOnly&&!rowActionOverlay&&<td><div className="action-buttons"><button className="icon-btn" title="Edit gate pass" onClick={()=>onEdit(r)}><Settings size={16}/></button><button className="icon-btn danger" title="Delete gate pass" onClick={()=>onDelete(r.id)}><Trash2 size={16}/></button></div></td>}
      </tr>)}</tbody>
     </table>:<table className="job-card-table">
      <thead><tr><th>Job card</th><th>Date received</th><th>Item type</th><th>Product</th><th>Customer</th><th>Issue</th><th>Contact</th><th>Status</th><th>Registered by</th><th>Updated by</th>{!readOnly&&!rowActionOverlay&&<th>Actions</th>}</tr></thead>
      <tbody>{sorted.map(r=><tr key={r.id} className={`${rowActionOverlay?'record-action-row':''} ${deletingRecordIds.has(r.id)?'is-deleting':''}`} tabIndex={rowActionOverlay?0:undefined} aria-label={rowActionOverlay?`Actions for job card ${r.jobCard}`:undefined} onClick={event=>openRecordActions(event,r)} onKeyDown={event=>{if(rowActionOverlay&&event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();setSelectedRecord(r);}}}>
       <td><strong className="job-number">{r.jobCard}</strong></td>
       <td>{receivedDateDisplay(r)}</td>
       <td>{r.itemType||'Uncategorized'}</td>
       <td><strong>{r.model}</strong><small>{r.serial||'No serial'}</small><small>{r.technician||'Unassigned'}</small>{r.status==='Replaced with new'&&r.replacementModel&&<small>New item: {r.replacementModel}</small>}</td>
       <td><strong>{r.customerName||'—'}</strong></td>
       <td className="issue-cell" title={r.issue}>{r.issue}</td>
       <td>{r.contact}</td>
       <td><StatusBadge status={r.status} category={r.readyCategory}/></td>
       <td>{r.createdBy||'—'}</td>
       <td>{r.updatedBy||'—'}</td>
       {!readOnly&&!rowActionOverlay&&<td><div className="action-buttons"><button className="icon-btn" title="Edit job card" onClick={()=>onEdit(r)}><Settings size={16}/></button><button className="icon-btn danger" title="Delete job card" onClick={()=>onDelete(r.id)}><Trash2 size={16}/></button></div></td>}
      </tr>)}</tbody>
     </table>}</div>}
    <div className="table-foot">Showing {sorted.length} of {recordCount} {isGatePass?'gate passes':'job cards'} <span>Live updates enabled</span></div>
  </div>
  {selectedRecord&&<Overlay title={`${selectedRecord.recordType==='gatePass'?'Gate pass':'Job card'} actions`} className="service-record-actions" onClose={()=>setSelectedRecord(null)}>
   <p className="muted">{selectedRecord.recordType==='gatePass'?`${selectedRecord.gatePassNumber||'No gate pass number'} · ${selectedRecord.model} · ${selectedRecord.serial}`:`${selectedRecord.jobCard} · ${selectedRecord.model}`}</p>
   <div className="service-record-action-buttons">
    <button type="button" className="secondary" onClick={()=>{setViewingRecord(selectedRecord);setSelectedRecord(null);}}><Eye size={16}/> View</button>
    <button type="button" className="secondary" onClick={()=>{setSelectedRecord(null);onEdit(selectedRecord);}}><Settings size={16}/> Edit</button>
    <button type="button" className="secondary danger-action" onClick={()=>{setSelectedRecord(null);onDelete(selectedRecord.id);}}><Trash2 size={16}/> Delete</button>
   </div>
  </Overlay>}
  {viewingRecord&&<Overlay title={`${viewingRecord.recordType==='gatePass'?'Gate pass':'Job card'} details`} className="service-record-view" onClose={()=>setViewingRecord(null)}>
   <dl className="service-record-details">{recordDetails(viewingRecord).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{label==='Status'?<StatusBadge status={value} category={viewingRecord.readyCategory}/>:value||'—'}</dd></div>)}</dl>
   <div className="service-record-action-buttons"><button type="button" className="secondary" onClick={()=>setViewingRecord(null)}>Close</button></div>
  </Overlay>}
 </>
}

function Reports({user,records,appliances,invoices,pettyCashEntries,pettyCashFundLoads,receiveNotes,calls,loading,appliancesLoading,invoicesLoading,pettyCashLoading,fundLoadsLoading,receiveNotesLoading,callsLoading}){
 const [category,setCategory]=useState('ward');
 const [period,setPeriod]=useState('weekly');
 const [anchor,setAnchor]=useState(today());
 const [fromDate,setFromDate]=useState('');
 const [toDate,setToDate]=useState('');
 const [selectedType,setSelectedType]=useState('All');
 const [exportType,setExportType]=useState('csv');
 const [sheetsExporting,setSheetsExporting]=useState(false);
 const [sheetsResult,setSheetsResult]=useState(null);
 const [sheetsError,setSheetsError]=useState('');
 const categoryTypes=useMemo(()=>{
  const values=category==='homeAppliances'?appliances.map(entry=>entry.item?.trim()||'Uncategorized'):category==='deliveryNotes'?receiveNotes.map(entry=>entry.item?.trim()||'Uncategorized'):records.map(record=>record.itemType?.trim()||'Uncategorized');
  return Array.from(new Set(values)).sort((a,b)=>a.localeCompare(b));
 },[category,records,appliances,receiveNotes]);
 const activeType=categoryTypes.includes(selectedType)?selectedType:'All';
 const range=useMemo(()=>{
  if(period==='alltime'){
   const label=fromDate&&toDate?`${fmt(fromDate)} – ${fmt(toDate)}`:fromDate?`From ${fmt(fromDate)}`:toDate?`Through ${fmt(toDate)}`:'All time';
   return {start:fromDate,end:toDate,endInclusive:true,label:`All time${label==='All time'?'':` · ${label}`}`};
  }
  const anchorDate=new Date(`${anchor}T00:00:00`);
  let start,end,label;
  if(period==='weekly'){
   start=new Date(anchorDate);
   start.setDate(anchorDate.getDate()-((anchorDate.getDay()+6)%7));
   end=new Date(start);
   end.setDate(start.getDate()+7);
   const lastDay=new Date(end);
   lastDay.setDate(end.getDate()-1);
   label=`${fmt(start.toISOString().slice(0,10))} – ${fmt(lastDay.toISOString().slice(0,10))}`;
  }else{
   start=new Date(anchorDate.getFullYear(),anchorDate.getMonth(),1);
   end=new Date(anchorDate.getFullYear(),anchorDate.getMonth()+1,1);
   label=fmt(start);
  }
  const dateKey=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  return {start:dateKey(start),end:dateKey(end),label};
 },[period,anchor,fromDate,toDate]);
 const invalidRange=period==='alltime'&&fromDate&&toDate&&fromDate>toDate;
 const inPeriod=date=>!invalidRange&&reportDateInRange(date,range);
 const exportDate=value=>formatDate(value,'');
 const sortByDate=(dateField)=>(a,b)=>String(a[dateField]||'').localeCompare(String(b[dateField]||''))||String(a.model||'').localeCompare(String(b.model||''))||String(a.id||'').localeCompare(String(b.id||''));
 const serviceSubset=records.filter(record=>{
  const date=record.recordType==='gatePass'?record.collectionDate:record.date;
  return inPeriod(date)&&(activeType==='All'||(record.itemType?.trim()||'Uncategorized')===activeType);
 });
 const inWard=serviceSubset.filter(record=>record.recordType!=='gatePass').sort(sortByDate('date'));
 const outWard=serviceSubset.filter(record=>record.recordType==='gatePass').sort(sortByDate('collectionDate'));
 const {inShare,outShare}=wardMovementShares(inWard.length,outWard.length);
 const applianceRows=appliances.filter(entry=>inPeriod(entry.date)&&(activeType==='All'||(entry.item?.trim()||'Uncategorized')===activeType)).sort(sortByDate('date'));
 const deliveryRows=receiveNotes.filter(entry=>inPeriod(entry.deliveryDate)&&(activeType==='All'||(entry.item?.trim()||'Uncategorized')===activeType)).sort(sortByDate('deliveryDate'));
 const callRows=calls.filter(call=>inPeriod(call.recordedDate)).sort(sortByDate('recordedDate'));
 const periodInvoices=invoices.filter(invoice=>inPeriod(invoice.invoiceDate));
 const periodFundLoads=pettyCashFundLoads.filter(load=>inPeriod(load.date));
 const periodExpenses=pettyCashEntries.filter(entry=>inPeriod(entry.date));
 const invoiceTotalCents=periodInvoices.reduce((sum,invoice)=>sum+Math.round(Number(invoice.total||0)*100),0);
 const fundsTotalCents=periodFundLoads.reduce((sum,load)=>sum+Math.round(Number(load.amount||0)*100),0);
 const expensesTotalCents=periodExpenses.reduce((sum,entry)=>sum+Math.round(Number(entry.amount||0)*100),0);
 const throughPeriodEnd=date=>!range.end||(range.endInclusive?date<=range.end:date<range.end);
 const cashBalanceCents=pettyCashFundLoads.reduce((sum,load)=>throughPeriodEnd(load.date)?sum+Math.round(Number(load.amount||0)*100):sum,0)-pettyCashEntries.reduce((sum,entry)=>throughPeriodEnd(entry.date)?sum+Math.round(Number(entry.amount||0)*100):sum,0);
 const financeRows=[
  ...periodInvoices.map(invoice=>({id:`invoice-${invoice.id}`,date:invoice.invoiceDate,category:'Invoice (not a payment)',details:`${invoice.invoiceNumber} · ${invoice.clientName} · ${invoice.paymentStatus||'Pending Payment'}`,amountCents:Math.round(Number(invoice.total||0)*100)})),
  ...periodFundLoads.map(load=>({id:`fund-${load.id}`,date:load.date,category:'Funds loaded',details:'Petty-cash funds set aside',amountCents:Math.round(Number(load.amount||0)*100)})),
  ...periodExpenses.map(entry=>({id:`expense-${entry.id}`,date:entry.date,category:'Expense',details:entry.whereUsed,amountCents:-Math.round(Number(entry.amount||0)*100)})),
 ].sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||a.category.localeCompare(b.category)||a.id.localeCompare(b.id));
 const breakdown=category==='ward'?[]:reportBreakdown(category,category==='homeAppliances'?applianceRows:category==='finance'?periodInvoices:category==='deliveryNotes'?deliveryRows:callRows,APPLIANCE_STATUSES);
 const breakdownTitle=category==='finance'?'Invoice payment status':category==='deliveryNotes'?'Delivery item type':category==='calls'?'Call status':'Appliance status';
 const breakdownUnit=category==='finance'?'invoices':category==='calls'?'calls':category==='deliveryNotes'?'delivery notes':'appliances';
 const reportCount=category==='ward'?inWard.length+outWard.length:category==='homeAppliances'?applianceRows.length:category==='deliveryNotes'?deliveryRows.length:category==='calls'?callRows.length:financeRows.length;
 const reportTitle=category==='ward'?'Ward report':category==='homeAppliances'?'Home appliances':category==='deliveryNotes'?'Delivery notes':category==='calls'?'Calls':'Finance';
 const reportNote=category==='ward'?'IN WARD uses job-card registration dates; OUT WARD uses gate-pass collection dates. Each percentage is a share of IN plus OUT movements, not a completion rate. Undated records appear only in unfiltered all-time reports.':category==='homeAppliances'?'Appliance percentages are shares of the filtered records by current status.':category==='deliveryNotes'?'Delivery percentages are shares of the filtered records by item type, using the delivery date.':category==='calls'?'Call percentages are shares of the filtered records by current status, using the recorded date.':'Invoice percentages are shares of invoice counts, not invoiced values or petty-cash transactions. Petty-cash balance is cumulative through the selected period end.';
 const exportData=()=>{
  if(category==='ward'){
   return {headers:['Ward','Date','Items','Model','Serial','Qty','Share of movements (%)'],data:[
    ...inWard.map(record=>['IN WARD',exportDate(record.date),record.itemType||'Uncategorized',record.model,record.serial||'',1,'']),
    ...outWard.map(record=>['OUT WARD',exportDate(record.collectionDate),record.itemType||'Uncategorized',record.model,record.serial||'',1,'']),
    ['IN WARD TOTAL','','','','',inWard.length,inShare],
    ['OUT WARD TOTAL','','','','',outWard.length,outShare],
   ]};
  }
  if(category==='homeAppliances')return {headers:['Date','Item','Model','Name','Contact','Location','Issue','Status'],data:applianceRows.map(entry=>[exportDate(entry.date),entry.item||'Uncategorized',entry.model,entry.name,entry.contact,entry.location,entry.issue,applianceStatus(entry)])};
  if(category==='deliveryNotes')return {headers:['Date','Item','Model','Serial','Location'],data:deliveryRows.map(entry=>[exportDate(entry.deliveryDate),entry.item||'Uncategorized',entry.model,entry.serial,entry.location])};
  if(category==='calls')return {headers:['Date','Time','Caller','Issue','Status'],data:callRows.map(call=>[exportDate(call.recordedDate),call.recordedTime,call.callerName,call.issue,call.status==='Sorted'?'Sorted':'Pending'])};
  return {headers:['Date','Category','Details','Amount (KES)'],data:financeRows.map(row=>[exportDate(row.date),row.category,row.details,row.amountCents/100])};
 };
 const download=(content,mime,extension)=>{
  const blob=new Blob([content],{type:mime});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;
  link.download=`${category}-report-${period}${period==='alltime'?'':`-${anchor}`}.${extension}`;
  link.click();
  URL.revokeObjectURL(url);
 };
 const exportReport=async()=>{
  if(exportType==='googleSheets'){
   setSheetsExporting(true);setSheetsResult(null);setSheetsError('');
   try{
    const {headers,data}=exportData();
    const totals=category==='finance'?[
     ['Total invoiced (KES)',invoiceTotalCents/100],['Funds loaded (KES)',fundsTotalCents/100],
     ['Petty-cash expenses (KES)',expensesTotalCents/100],['Petty-cash balance (KES)',cashBalanceCents/100],
    ]:[];
    const rows=reportSheetRows({title:reportTitle,period:range.label,itemType:category!=='finance'&&category!=='calls'?activeType:'',headers,data,groups:breakdown,breakdownTitle,breakdownUnit,totals,note:reportNote});
    setSheetsResult(await apiRequest(user,'/api/reports/google-sheets',{method:'POST',body:{category,rows}}));
   }
   catch(error){setSheetsError(error.message);}
   finally{setSheetsExporting(false);}
   return;
  }
  if(exportType==='pdf'){window.print();return;}
  const {headers,data}=exportData();
  if(exportType==='csv'){
   const rows=category==='ward'?[headers,...data]:reportCsvRows(headers,data,breakdown,breakdownTitle,breakdownUnit);
   download(rows.map(row=>row.map(value=>`"${String(value??'').replaceAll('"','""')}"`).join(',')).join('\n'),'text/csv;charset=utf-8','csv');
   return;
  }
  const escapeXml=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
  const excelCell=value=>`<Cell><Data ss:Type="${typeof value==='number'?'Number':'String'}">${escapeXml(value)}</Data></Cell>`;
  const excelRow=values=>`<Row>${values.map(excelCell).join('')}</Row>`;
  const excelSection=(title,sectionHeaders,sectionRows)=>[
   `<Row><Cell ss:MergeAcross="${sectionHeaders.length-1}" ss:StyleID="WardTitle"><Data ss:Type="String">${title}</Data></Cell></Row>`,
   excelRow(sectionHeaders),
   ...(sectionRows.length?sectionRows.map(excelRow):[`<Row><Cell ss:MergeAcross="${sectionHeaders.length-1}"><Data ss:Type="String">No records in this period.</Data></Cell></Row>`]),
  ];
  const sheetRows=category==='ward'
   ?[...excelSection('MOVEMENT SUMMARY',['WARD','QTY','SHARE OF MOVEMENTS (%)'],[['IN WARD',inWard.length,inShare],['OUT WARD',outWard.length,outShare]]),'<Row/>',...excelSection('IN WARD',['DATE','ITEMS','MODEL','SERIAL','QTY'],inWard.map((record,index)=>[exportDate(index&&inWard[index-1].date===record.date?'':record.date),record.itemType||'Uncategorized',record.model,record.serial||'',1])), '<Row/>', ...excelSection('OUT WARD',['DATE','ITEMS','MODEL','SERIAL','QTY'],outWard.map((record,index)=>[exportDate(index&&outWard[index-1].collectionDate===record.collectionDate?'':record.collectionDate),record.itemType||'Uncategorized',record.model,record.serial||'',1]))]
   :[...excelSection(breakdownTitle.toUpperCase(),['GROUP',`COUNT (${breakdownUnit.toUpperCase()})`,'SHARE (%)'],breakdown.map(group=>[group.label,group.count,group.share])),'<Row/>',...excelSection(reportTitle.toUpperCase(),headers,data)];
  const content=`<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="WardTitle"><Alignment ss:Horizontal="Center"/><Font ss:Bold="1" ss:Size="14"/></Style></Styles><Worksheet ss:Name="Report"><Table>${sheetRows.join('')}</Table><WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><PageSetup><Layout x:Orientation="Landscape"/></PageSetup><FitToPage/><Print><FitWidth>1</FitWidth><FitHeight>0</FitHeight></Print></WorksheetOptions></Worksheet></Workbook>`;
  download(content,'application/vnd.ms-excel','xls');
 };
 const categoryLoading=category==='ward'?loading:category==='homeAppliances'?appliancesLoading:category==='deliveryNotes'?receiveNotesLoading:category==='calls'?callsLoading:invoicesLoading||pettyCashLoading||fundLoadsLoading;
 const reportHeading=category==='ward'?'Inventory movement':reportTitle;
 return <>
  <div className="page-intro"><div><p className="eyebrow">REPORTS</p><h1>Reports & summaries</h1><p className="muted">View ward, appliance, finance, delivery note, and call reports.</p></div><div className="report-export-controls"><label className="date-control">Export type<select value={exportType} onChange={event=>setExportType(event.target.value)}><option value="csv">CSV</option><option value="pdf">PDF</option><option value="excel">EXCEL</option><option value="googleSheets">Google Sheets</option></select></label><button className="secondary" onClick={exportReport} disabled={Boolean(invalidRange)||categoryLoading||sheetsExporting}><Download size={16}/> {sheetsExporting?'Exporting…':'Export'}</button></div></div>
  {exportType==='googleSheets'&&<p className="muted">Export replaces the previous {reportTitle} report in Google Sheets.</p>}
  {sheetsError&&<p className="error" role="alert">Google Sheets export failed: {sheetsError}</p>}
  {sheetsResult&&<p className="success" role="status">Exported to {sheetsResult.title}. <a href={sheetsResult.url} target="_blank" rel="noopener noreferrer">Open in Google Sheets</a></p>}
  <div className="segmented report-category-tabs" role="group" aria-label="Report category">
   <button type="button" className={category==='ward'?'selected':''} aria-pressed={category==='ward'} onClick={()=>setCategory('ward')}>IN / OUT WARD</button>
   <button type="button" className={category==='homeAppliances'?'selected':''} aria-pressed={category==='homeAppliances'} onClick={()=>setCategory('homeAppliances')}>Home appliances</button>
   <button type="button" className={category==='finance'?'selected':''} aria-pressed={category==='finance'} onClick={()=>setCategory('finance')}>Finance</button>
   <button type="button" className={category==='deliveryNotes'?'selected':''} aria-pressed={category==='deliveryNotes'} onClick={()=>setCategory('deliveryNotes')}>Delivery notes</button>
   <button type="button" className={category==='calls'?'selected':''} aria-pressed={category==='calls'} onClick={()=>setCategory('calls')}>Calls</button>
  </div>
  <div className="panel report-controls">
   <div className="segmented"><button type="button" className={period==='weekly'?'selected':''} aria-pressed={period==='weekly'} onClick={()=>setPeriod('weekly')}>Weekly report</button><button type="button" className={period==='monthly'?'selected':''} aria-pressed={period==='monthly'} onClick={()=>setPeriod('monthly')}>Monthly report</button><button type="button" className={period==='alltime'?'selected':''} aria-pressed={period==='alltime'} onClick={()=>setPeriod('alltime')}>All-time report</button></div>
   {period==='alltime'?<><label className="date-control">From (optional)<input type="date" value={fromDate} onChange={event=>setFromDate(event.target.value)}/></label><label className="date-control">To (optional)<input type="date" value={toDate} onChange={event=>setToDate(event.target.value)}/></label></>:<label className="date-control">{period==='weekly'?'Choose a date in the week':'Choose a month'}<input type={period==='weekly'?'date':'month'} value={period==='weekly'?anchor:anchor.slice(0,7)} onChange={event=>setAnchor(period==='weekly'?event.target.value:`${event.target.value}-01`)}/></label>}
   {category!=='finance'&&category!=='calls'&&<label className="date-control">Item type<select value={activeType} onChange={event=>setSelectedType(event.target.value)}><option value="All">All item types</option>{categoryTypes.map(type=><option key={type} value={type}>{type}</option>)}</select></label>}
  </div>
  {invalidRange?<p className="error" role="alert">The start date must be on or before the end date.</p>:<div className="report-print-area">
   <div className="report-heading"><div><p className="eyebrow">{reportHeading.toUpperCase()}</p><h2>{range.label}</h2></div><span className="report-total">{reportCount} {category==='finance'?'transactions':category==='homeAppliances'?'appliances':category==='deliveryNotes'?'delivery notes':category==='calls'?'calls':'items'}{category!=='finance'&&category!=='calls'&&activeType!=='All'?` · ${activeType}`:''}</span></div>
   {category==='ward'&&<><div className="ward-movement-summary"><div><strong>IN WARD: {loading?'…':inWard.length}</strong><span>{loading?'…':`${inShare}%`} of movements</span></div><div><strong>OUT WARD: {loading?'…':outWard.length}</strong><span>{loading?'…':`${outShare}%`} of movements</span></div></div><WardReportTable title="IN WARD" records={inWard} dateField="date" loading={loading}/><WardReportTable title="OUT WARD" records={outWard} dateField="collectionDate" loading={loading}/></>}
   {category!=='ward'&&<ReportBreakdown title={breakdownTitle} unit={breakdownUnit} groups={breakdown} loading={categoryLoading}/>}
   {category==='homeAppliances'&&<HomeApplianceReportTable records={applianceRows} loading={appliancesLoading}/>}
   {category==='deliveryNotes'&&<DeliveryReportTable records={deliveryRows} loading={receiveNotesLoading}/>}
   {category==='calls'&&<CallReportTable records={callRows} loading={callsLoading}/>}
   {category==='finance'&&<>
    <div className="stats-grid report-stats">
     <Stat title="Total invoiced" value={invoicesLoading?'…':fmtKes(invoiceTotalCents/100)} note={`${periodInvoices.length} invoices · paid and pending statuses tracked`} icon={FileText} tone="navy"/>
     <Stat title="Funds loaded" value={fundLoadsLoading?'…':fmtKes(fundsTotalCents/100)} note={`${periodFundLoads.length} fund loads`} icon={Wallet} tone="green"/>
     <Stat title="Petty-cash expenses" value={pettyCashLoading?'…':fmtKes(expensesTotalCents/100)} note={`${periodExpenses.length} expenses`} icon={Activity} tone="amber"/>
     <Stat title="Petty-cash balance" value={pettyCashLoading||fundLoadsLoading?'…':fmtKes(cashBalanceCents/100)} note="Cumulative through period end" icon={Wallet} tone={cashBalanceCents<0?'purple':'green'}/>
    </div>
    <div className="panel report-table finance-report-table-panel"><div className="panel-head"><div><h3>Finance activity</h3><p className="muted">Invoice totals are not confirmed payments.</p></div></div>
     {categoryLoading?<div className="empty">Loading finance records…</div>:financeRows.length===0?<Empty text="No finance activity in this period."/>:<div className="table-scroll"><table className="finance-report-table"><thead><tr><th>Date</th><th>Category</th><th>Details</th><th>Amount (KES)</th></tr></thead><tbody>{financeRows.map(row=><tr key={row.id}><td>{fmt(row.date)}</td><td>{row.category}</td><td>{row.details}</td><td><strong className={row.amountCents<0?'cash-ledger-amount out':'cash-ledger-amount in'}>{fmtKes(row.amountCents/100)}</strong></td></tr>)}</tbody></table></div>}
    </div>
   </>}
  </div>}
  <p className="report-note"><Activity size={15}/>{categoryLoading?'Loading report data…':reportNote}</p>
 </>;
}

function WardReportTable({title,records,dateField,loading=false}){
 return <div className="panel report-table ward-report-panel">
  <div className="table-scroll"><table className="ward-report-table">
   <thead><tr className="ward-report-title"><th colSpan="5">{title}</th></tr><tr><th>DATE</th><th>ITEMS</th><th>MODEL</th><th>SERIAL</th><th>QTY</th></tr></thead>
   <tbody>{loading?<tr><td className="ward-report-empty" colSpan="5">Loading report data…</td></tr>:records.length===0?<tr><td className="ward-report-empty" colSpan="5">No items recorded in this period.</td></tr>:records.map((record,index)=>{
    const date=record[dateField];
    const previousDate=index?records[index-1][dateField]:null;
    return <tr key={record.id}><td>{!date?'N/A':date!==previousDate?fmt(date):''}</td><td>{record.itemType||'Uncategorized'}</td><td>{record.model}</td><td>{record.serial||''}</td><td>1</td></tr>;
   })}</tbody>
  </table></div>
 </div>;
}

function ReportBreakdown({title,unit,groups,loading}){
 return <section aria-label={`${title} breakdown`}>
  <div className="section-head"><div><h3>{title}</h3><p className="muted">Share of {unit} in the selected report</p></div></div>
  {loading?<div className="ward-movement-summary"><div>Loading breakdown…</div></div>:groups.length===0?<p className="muted">No records to summarize.</p>:<div className="ward-movement-summary">{groups.map(group=><div key={group.label}><strong>{group.label}: {group.count}</strong><span>{group.share}% of {unit}</span></div>)}</div>}
 </section>;
}

function DeliveryReportTable({records,loading}){
 return <div className="panel report-table appliance-report-panel">
  {loading?<div className="empty">Loading delivery notes…</div>:records.length===0?<Empty text="No delivery notes in this period."/>:<div className="table-scroll"><table><thead><tr><th>Date delivered</th><th>From</th><th>To</th><th>Type</th><th>Model</th><th>Serial</th></tr></thead><tbody>{records.flatMap(entry=>{
   const items=Array.isArray(entry.items)&&entry.items.length?entry.items:(entry.item||entry.model||entry.serial?[{type:entry.item||'Uncategorized',model:entry.model||'',serial:entry.serial||''}]:[]);
   return items.map((item,index)=><tr key={`${entry.id}-${index}`}><td><strong>{fmt(entry.deliveryDate)}</strong></td><td>{entry.fromWhere||entry.location||'—'}</td><td>{entry.toWhere||entry.location||'—'}</td><td>{item.type||'Uncategorized'}</td><td>{item.model}</td><td>{item.serial}</td></tr>);
  })}</tbody></table></div>}
 </div>;
}

function CallReportTable({records,loading}){
 return <div className="panel report-table appliance-report-panel">
  {loading?<div className="empty">Loading calls…</div>:records.length===0?<Empty text="No calls in this period."/>:<div className="table-scroll"><table><thead><tr><th>Date</th><th>Time</th><th>Caller</th><th>Issue</th><th>Status</th></tr></thead><tbody>{records.map(call=><tr key={call.id}><td>{fmt(call.recordedDate)}</td><td>{call.recordedTime}</td><td>{call.callerName}</td><td>{call.issue}</td><td>{call.status==='Sorted'?'Sorted':'Pending'}</td></tr>)}</tbody></table></div>}
 </div>;
}

function HomeApplianceReportTable({records,loading}){
 return <div className="panel report-table appliance-report-panel">
  {loading?<div className="empty">Loading home appliance records…</div>:records.length===0?<Empty text="No home appliance records in this period."/>:<div className="table-scroll"><table className="appliance-report-table"><thead><tr><th>Date</th><th>Item</th><th>Model</th><th>Customer</th><th>Contact</th><th>Location</th><th>Issue</th><th>Status</th></tr></thead><tbody>{records.map(record=><tr key={record.id}><td>{fmt(record.date)}</td><td>{record.item||'Uncategorized'}</td><td>{record.model}</td><td>{record.name}</td><td>{record.contact}</td><td>{record.location}</td><td>{record.issue}</td><td>{applianceStatus(record)}</td></tr>)}</tbody></table></div>}
 </div>;
}
createRoot(document.getElementById('root')).render(<App/>);
