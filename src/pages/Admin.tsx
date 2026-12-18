import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  signOut, onAuthStateChanged, type User,
} from 'firebase/auth'
import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, orderBy, query, where,
} from 'firebase/firestore'
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage'
import { httpsCallable } from 'firebase/functions'
import { auth, db, storage, functions } from '../firebase'
import type { AcademyEvent, EventDetail, EventSection, EventMedia, SectionType, PricingTier, PricingModel, FormField, FormFieldType } from '../types/event'
import { PRICING_MODEL_LABELS, categorizeEvent } from '../types/event'
import type { AcademyClass, Student, Registration, ChildRequest, TeacherProfile, ISHomeworkAssignment } from '../types/portal'
import type { Program, ProgramMedia, Achievement, Review } from '../types/site'

// ── User management types ─────────────────────────────────────────────────────

type UserRole = 'admin' | 'teacher' | 'parent'

interface UserRecord {
  uid: string
  email: string
  displayName: string
  phone?: string
  role: UserRole
  createdAt: string
  invitedBy: string | null
}

// ── Date helpers ─────────────────────────────────────────────────────────────

function isoWeek(date: Date): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNum = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const wk = Math.ceil(((d.valueOf() - yearStart.valueOf()) / 86400000 + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(wk).padStart(2, '0')}`
}

function weekMondaySunday(w: string): [string, string] {
  const [yr, wkStr] = w.split('-W')
  const jan1 = new Date(Number(yr), 0, 1)
  const simple = new Date(jan1.getTime() + (Number(wkStr) - 1) * 7 * 86400000)
  const dow = simple.getDay()
  const mon = new Date(simple)
  mon.setDate(simple.getDate() - (dow === 0 ? 6 : dow - 1))
  mon.setHours(0, 0, 0, 0)
  const sun = new Date(mon)
  sun.setDate(mon.getDate() + 6)
  const fmt = (d: Date) => d.toISOString().split('T')[0]
  return [fmt(mon), fmt(sun)]
}

function currentQuarterStr(): string {
  const now = new Date()
  return `${now.getFullYear()}-Q${Math.floor(now.getMonth() / 3) + 1}`
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  teacher: 'Teacher',
  parent: 'Parent',
}

const ROLE_COLORS: Record<UserRole, string> = {
  admin: 'bg-amber-100 text-amber-700 border-amber-200',
  teacher: 'bg-sage-100 text-sage-700 border-sage-200',
  parent: 'bg-sky-100 text-sky-700 border-sky-200',
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function uid() { return Math.random().toString(36).slice(2) }

function slugify(t: string) {
  return t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
}


const DEFAULT_DETAILS: EventDetail[] = [
  { id: uid(), icon: '📅', label: 'Date', value: '' },
  { id: uid(), icon: '🕟', label: 'Time', value: '' },
  { id: uid(), icon: '📍', label: 'Location', value: '' },
  { id: uid(), icon: '👧', label: 'Ages', value: '' },
  { id: uid(), icon: '💲', label: 'Price', value: '' },
]

const DEFAULT_PRICING: PricingTier[] = [
  { id: uid(), label: '1 Child', sublabel: 'Per child rate', amount: 0 },
  { id: uid(), label: '2 Children', sublabel: 'Best for siblings', amount: 0 },
  { id: uid(), label: '3 Children', sublabel: 'Family discount', amount: 0 },
]

const EMPTY: Omit<AcademyEvent, 'id' | 'createdAt'> = {
  slug: '', title: '', description: '',
  status: 'upcoming', flyerImageUrl: '', registrationUrl: '',
  pricing: DEFAULT_PRICING.map(t => ({ ...t, id: uid() })),
  details: DEFAULT_DETAILS,
  sections: [],
  published: false,
  media: [],
}

// ── Image Uploader ────────────────────────────────────────────────────────────

function ImageUploader({ value, slug, onChange }: {
  value: string
  slug: string
  onChange: (url: string) => void
}) {
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [dragOver, setDragOver] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  function handleFile(file: File) {
    if (!file.type.startsWith('image/')) return
    if (!slug) { alert('Set a slug first before uploading an image.'); return }
    setUploading(true)
    const storageRef = ref(storage, `events/${slug}/flyer_${Date.now()}`)
    const task = uploadBytesResumable(storageRef, file)
    task.on('state_changed',
      snap => setProgress(Math.round(snap.bytesTransferred / snap.totalBytes * 100)),
      err => { console.error(err); setUploading(false) },
      async () => {
        const url = await getDownloadURL(task.snapshot.ref)
        onChange(url); setUploading(false); setProgress(0)
      }
    )
  }

  return (
    <div className="space-y-3">
      {/* Dropzone */}
      <div
        onDragOver={e => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files[0]; if (f) handleFile(f) }}
        onClick={() => fileRef.current?.click()}
        className={`relative border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-colors ${
          dragOver ? 'border-sage-500 bg-sage-50' : 'border-stone-200 hover:border-sage-300 hover:bg-stone-50'
        }`}
      >
        <input ref={fileRef} type="file" accept="image/*" className="hidden"
          onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f) }} />
        {uploading ? (
          <div className="space-y-2">
            <div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin mx-auto" />
            <p className="text-sm text-stone-500 font-quick">Uploading… {progress}%</p>
            <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
              <div className="h-full bg-sage-600 transition-all" style={{ width: `${progress}%` }} />
            </div>
          </div>
        ) : (
          <>
            <div className="text-3xl mb-2">🖼️</div>
            <p className="text-sm font-semibold text-stone-600 font-quick">Drop an image or click to upload</p>
            <p className="text-xs text-stone-400 mt-1">PNG, JPG, WEBP</p>
          </>
        )}
      </div>

      {/* URL fallback */}
      <div className="flex items-center gap-2">
        <div className="flex-1 h-px bg-stone-200" />
        <span className="text-xs text-stone-400 font-quick">or paste a URL</span>
        <div className="flex-1 h-px bg-stone-200" />
      </div>
      <input value={value} onChange={e => onChange(e.target.value)}
        placeholder="https://…"
        className="w-full rounded-xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-sm text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400" />

      {/* Preview */}
      {value && (
        <div className="relative group">
          <img src={value} alt="Preview" className="w-full max-h-64 object-contain rounded-2xl border border-stone-200 bg-stone-50" />
          <button type="button" onClick={() => onChange('')}
            className="absolute top-2 right-2 bg-white/90 backdrop-blur rounded-full w-7 h-7 flex items-center justify-center text-stone-500 hover:text-rose-600 shadow transition opacity-0 group-hover:opacity-100">
            ✕
          </button>
        </div>
      )}
    </div>
  )
}

// ── Media Gallery Uploader ────────────────────────────────────────────────────

type MediaItem = EventMedia | ProgramMedia

function MediaGalleryUploader({ items, storagePath, onChange }: {
  items: MediaItem[]
  storagePath: string
  onChange: (items: MediaItem[]) => void
}) {
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [dragOver, setDragOver] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return
    if (!storagePath) { alert('Save the item first before uploading media.'); return }
    const file = files[0]
    const isImage = file.type.startsWith('image/')
    const isVideo = file.type.startsWith('video/')
    if (!isImage && !isVideo) return
    setUploading(true)
    const ext = file.name.split('.').pop()
    const mediaId = uid()
    const storageRef = ref(storage, `${storagePath}/media_${Date.now()}.${ext}`)
    const task = uploadBytesResumable(storageRef, file)
    task.on('state_changed',
      snap => setProgress(Math.round(snap.bytesTransferred / snap.totalBytes * 100)),
      err => { console.error(err); setUploading(false) },
      async () => {
        const url = await getDownloadURL(task.snapshot.ref)
        onChange([...items, { id: mediaId, type: isVideo ? 'video' : 'image', url }])
        setUploading(false)
        setProgress(0)
      }
    )
  }

  function updateCaption(id: string, caption: string) {
    onChange(items.map(m => m.id === id ? { ...m, caption } : m))
  }

  function remove(id: string) {
    onChange(items.filter(m => m.id !== id))
  }

  function move(i: number, dir: -1 | 1) {
    const n = [...items]
    const j = i + dir
    if (j < 0 || j >= n.length) return
    ;[n[i], n[j]] = [n[j], n[i]]
    onChange(n)
  }

  return (
    <div className="space-y-4">
      {/* Dropzone */}
      <div
        onDragOver={e => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); handleFiles(e.dataTransfer.files) }}
        onClick={() => fileRef.current?.click()}
        className={`relative border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-colors ${
          dragOver ? 'border-sage-500 bg-sage-50' : 'border-stone-200 hover:border-sage-300 hover:bg-stone-50'
        }`}
      >
        <input ref={fileRef} type="file" accept="image/*,video/*" className="hidden"
          onChange={e => handleFiles(e.target.files)} />
        {uploading ? (
          <div className="space-y-2">
            <div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin mx-auto" />
            <p className="text-sm text-stone-500 font-quick">Uploading… {progress}%</p>
            <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
              <div className="h-full bg-sage-600 transition-all" style={{ width: `${progress}%` }} />
            </div>
          </div>
        ) : (
          <>
            <div className="text-3xl mb-2">📸</div>
            <p className="text-sm font-semibold text-stone-600 font-quick">Drop a photo or video, or click to upload</p>
            <p className="text-xs text-stone-400 mt-1">PNG, JPG, WEBP, MP4, MOV — one file at a time</p>
          </>
        )}
      </div>

      {/* Gallery grid */}
      {items.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {items.map((item, i) => (
            <div key={item.id} className="group relative bg-stone-100 rounded-2xl overflow-hidden border border-stone-200">
              {item.type === 'video' ? (
                <video src={item.url} className="w-full aspect-square object-cover" muted playsInline />
              ) : (
                <img src={item.url} alt={item.caption || ''} className="w-full aspect-square object-cover" />
              )}
              {/* Type badge */}
              <div className="absolute top-2 left-2 bg-black/50 text-white text-xs font-quick font-bold px-2 py-0.5 rounded-full">
                {item.type === 'video' ? '▶ Video' : '🖼 Photo'}
              </div>
              {/* Controls overlay */}
              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0}
                  className="bg-white/90 text-stone-700 w-7 h-7 rounded-full flex items-center justify-center text-sm disabled:opacity-30 hover:bg-white transition">
                  ←
                </button>
                <button type="button" onClick={() => remove(item.id)}
                  className="bg-rose-500 text-white w-7 h-7 rounded-full flex items-center justify-center text-sm hover:bg-rose-600 transition">
                  ✕
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1}
                  className="bg-white/90 text-stone-700 w-7 h-7 rounded-full flex items-center justify-center text-sm disabled:opacity-30 hover:bg-white transition">
                  →
                </button>
              </div>
              {/* Caption input */}
              <input
                value={item.caption ?? ''}
                onChange={e => updateCaption(item.id, e.target.value)}
                placeholder="Caption (optional)"
                className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-xs placeholder-white/50 px-2 py-1.5 font-quick outline-none opacity-0 group-hover:opacity-100 transition-opacity"
              />
            </div>
          ))}
        </div>
      )}
      {items.length === 0 && (
        <p className="text-xs text-stone-400 font-quick text-center">No media added yet. Upload photos or videos above to build the gallery.</p>
      )}
    </div>
  )
}

// ── Dynamic Details ───────────────────────────────────────────────────────────

function DetailsList({ items, onChange }: {
  items: EventDetail[]
  onChange: (items: EventDetail[]) => void
}) {
  function update(id: string, field: keyof EventDetail, val: string) {
    onChange(items.map(d => d.id === id ? { ...d, [field]: val } : d))
  }

  return (
    <div className="space-y-2">
      {items.map((d, i) => (
        <div key={d.id} className="flex items-center gap-2">
          <input value={d.icon} onChange={e => update(d.id, 'icon', e.target.value)}
            placeholder="📅" maxLength={4}
            className="w-12 text-center rounded-xl border border-stone-200 bg-stone-50 px-2 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-sage-400" />
          <input value={d.label} onChange={e => update(d.id, 'label', e.target.value)}
            placeholder="Label"
            className="w-28 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400" />
          <input value={d.value} onChange={e => update(d.id, 'value', e.target.value)}
            placeholder="Value"
            className="flex-1 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400" />
          <button type="button" onClick={() => onChange(items.filter((_, j) => j !== i))}
            className="text-stone-300 hover:text-rose-500 transition px-1.5 text-lg">✕</button>
        </div>
      ))}
      <button type="button"
        onClick={() => onChange([...items, { id: uid(), icon: '📌', label: '', value: '' }])}
        className="text-sm text-sage-700 font-quick font-semibold hover:underline mt-1">
        + Add detail
      </button>
    </div>
  )
}

// ── Section Editors ───────────────────────────────────────────────────────────

function ListSectionEditor({ section, onChange }: { section: EventSection; onChange: (s: EventSection) => void }) {
  const items = section.items ?? ['']
  return (
    <div className="space-y-2">
      {items.map((item, i) => (
        <div key={i} className="flex gap-2">
          <input value={item} onChange={e => { const n = [...items]; n[i] = e.target.value; onChange({ ...section, items: n }) }}
            className="flex-1 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400" />
          <button type="button" onClick={() => onChange({ ...section, items: items.filter((_, j) => j !== i) })}
            className="text-stone-300 hover:text-rose-500 transition px-1">✕</button>
        </div>
      ))}
      <button type="button" onClick={() => onChange({ ...section, items: [...items, ''] })}
        className="text-sm text-sage-700 font-quick font-semibold hover:underline">+ Add item</button>
    </div>
  )
}

function FaqSectionEditor({ section, onChange }: { section: EventSection; onChange: (s: EventSection) => void }) {
  const faqs = section.faqs ?? [{ q: '', a: '' }]
  return (
    <div className="space-y-3">
      {faqs.map((faq, i) => (
        <div key={i} className="bg-stone-50 rounded-2xl p-4 border border-stone-200 space-y-2">
          <div className="flex gap-2 items-start">
            <div className="flex-1 space-y-2">
              <input placeholder="Question" value={faq.q}
                onChange={e => { const n = [...faqs]; n[i] = { ...n[i], q: e.target.value }; onChange({ ...section, faqs: n }) }}
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sage-400" />
              <textarea placeholder="Answer" value={faq.a} rows={2}
                onChange={e => { const n = [...faqs]; n[i] = { ...n[i], a: e.target.value }; onChange({ ...section, faqs: n }) }}
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-sage-400" />
            </div>
            <button type="button" onClick={() => onChange({ ...section, faqs: faqs.filter((_, j) => j !== i) })}
              className="text-stone-300 hover:text-rose-500 transition mt-1">✕</button>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => onChange({ ...section, faqs: [...faqs, { q: '', a: '' }] })}
        className="text-sm text-sage-700 font-quick font-semibold hover:underline">+ Add question</button>
    </div>
  )
}

function TextSectionEditor({ section, onChange }: { section: EventSection; onChange: (s: EventSection) => void }) {
  return (
    <textarea value={section.body ?? ''} rows={4}
      onChange={e => onChange({ ...section, body: e.target.value })}
      placeholder="Write your content here…"
      className="w-full rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm text-stone-800 resize-none focus:outline-none focus:ring-2 focus:ring-sage-400" />
  )
}

// ── Pricing List ──────────────────────────────────────────────────────────────

function PricingTierRow({ tier, onUpdate, onRemove }: {
  tier: PricingTier
  onUpdate: (patch: Partial<PricingTier>) => void
  onRemove: () => void
}) {
  const [priceStr, setPriceStr] = useState(tier.amount > 0 ? (tier.amount / 100).toFixed(2) : '')

  function commitPrice(val: string) {
    const n = parseFloat(val.replace(/[^0-9.]/g, ''))
    onUpdate({ amount: isNaN(n) ? 0 : Math.round(n * 100) })
  }

  return (
    <div className="bg-stone-50 border border-stone-200 rounded-2xl p-4 space-y-3">
      <div className="flex items-center gap-2">
        <div className="flex-1 grid grid-cols-2 gap-2">
          <input
            value={tier.label}
            onChange={e => onUpdate({ label: e.target.value })}
            placeholder="Label (e.g. 1 Child)"
            className="rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400"
          />
          <input
            value={tier.sublabel ?? ''}
            onChange={e => onUpdate({ sublabel: e.target.value })}
            placeholder="Sublabel (optional)"
            className="rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm text-stone-500 focus:outline-none focus:ring-2 focus:ring-sage-400"
          />
        </div>
        <div className="relative flex-shrink-0">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 text-sm">$</span>
          <input
            type="text"
            inputMode="decimal"
            value={priceStr}
            onChange={e => setPriceStr(e.target.value)}
            onBlur={e => {
              const formatted = parseFloat(e.target.value.replace(/[^0-9.]/g, ''))
              const display = isNaN(formatted) ? '' : formatted.toFixed(2)
              setPriceStr(display)
              commitPrice(e.target.value)
            }}
            placeholder="0.00"
            className="pl-7 pr-4 py-2.5 rounded-xl border border-stone-200 bg-white text-stone-800 text-sm w-28 focus:outline-none focus:ring-2 focus:ring-sage-400"
          />
        </div>
        <button type="button" onClick={onRemove}
          className="text-stone-300 hover:text-rose-500 transition px-1.5 text-lg flex-shrink-0">✕</button>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs font-semibold text-stone-400 font-quick">Pricing model:</span>
        {(Object.entries(PRICING_MODEL_LABELS) as [PricingModel, string][]).map(([key, label]) => {
          const active = tier.model === key
          return (
            <button
              key={key}
              type="button"
              onClick={() => onUpdate({ model: active ? undefined : key })}
              className={`text-xs font-quick font-semibold px-3 py-1 rounded-full border transition ${
                active
                  ? 'bg-sage-600 text-white border-sage-600'
                  : 'bg-white text-stone-500 border-stone-200 hover:border-sage-400 hover:text-sage-700'
              }`}
            >
              {label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function PricingList({ tiers, onChange }: {
  tiers: PricingTier[]
  onChange: (tiers: PricingTier[]) => void
}) {
  function update(id: string, patch: Partial<PricingTier>) {
    onChange(tiers.map(t => t.id === id ? { ...t, ...patch } : t))
  }

  return (
    <div className="space-y-3">
      {tiers.map((tier, i) => (
        <PricingTierRow
          key={tier.id}
          tier={tier}
          onUpdate={patch => update(tier.id, patch)}
          onRemove={() => onChange(tiers.filter((_, j) => j !== i))}
        />
      ))}
      <button type="button"
        onClick={() => onChange([...tiers, { id: uid(), label: '', sublabel: '', amount: 0 }])}
        className="text-sm text-sage-700 font-quick font-semibold hover:underline mt-1">
        + Add tier
      </button>
    </div>
  )
}

// ── Sections List ─────────────────────────────────────────────────────────────

const SECTION_ICONS: Record<SectionType, string> = { list: '📋', faq: '❓', text: '📝' }
const SECTION_LABELS: Record<SectionType, string> = { list: 'List', faq: 'FAQ', text: 'Text' }

function SectionsList({ sections, onChange }: {
  sections: EventSection[]
  onChange: (sections: EventSection[]) => void
}) {
  function update(id: string, updated: EventSection) {
    onChange(sections.map(s => s.id === id ? updated : s))
  }
  function remove(id: string) { onChange(sections.filter(s => s.id !== id)) }
  function addSection(type: SectionType) {
    const base = { id: uid(), type, title: '' }
    const defaults: Partial<EventSection> =
      type === 'list' ? { items: [''] } :
      type === 'faq'  ? { faqs: [{ q: '', a: '' }] } :
      { body: '' }
    onChange([...sections, { ...base, ...defaults }])
  }
  function move(i: number, dir: -1 | 1) {
    const n = [...sections]
    const j = i + dir
    if (j < 0 || j >= n.length) return
    ;[n[i], n[j]] = [n[j], n[i]]
    onChange(n)
  }

  return (
    <div className="space-y-4">
      {sections.map((section, i) => (
        <div key={section.id} className="bg-white rounded-[20px] border border-stone-200/70 shadow-sm overflow-hidden">
          {/* Section header */}
          <div className="flex items-center gap-3 px-5 py-3 bg-stone-50 border-b border-stone-100">
            <span className="text-base">{SECTION_ICONS[section.type]}</span>
            <span className="text-xs font-bold uppercase tracking-widest text-stone-400 font-quick">{SECTION_LABELS[section.type]}</span>
            <input value={section.title} onChange={e => update(section.id, { ...section, title: e.target.value })}
              placeholder="Section title…"
              className="flex-1 bg-transparent text-sm font-semibold text-stone-700 placeholder-stone-300 outline-none border-b border-transparent focus:border-sage-400 pb-0.5 transition" />
            <div className="flex items-center gap-1 ml-auto">
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0}
                className="text-stone-300 hover:text-stone-600 transition disabled:opacity-30 px-1">↑</button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === sections.length - 1}
                className="text-stone-300 hover:text-stone-600 transition disabled:opacity-30 px-1">↓</button>
              <button type="button" onClick={() => remove(section.id)}
                className="text-stone-300 hover:text-rose-500 transition px-1 ml-1">✕</button>
            </div>
          </div>
          {/* Section content */}
          <div className="p-5">
            {section.type === 'list' && <ListSectionEditor section={section} onChange={s => update(section.id, s)} />}
            {section.type === 'faq'  && <FaqSectionEditor  section={section} onChange={s => update(section.id, s)} />}
            {section.type === 'text' && <TextSectionEditor section={section} onChange={s => update(section.id, s)} />}
          </div>
        </div>
      ))}

      {/* Add section buttons */}
      <div className="flex gap-2 flex-wrap">
        <span className="text-xs font-bold uppercase tracking-widest text-stone-400 font-quick self-center mr-1">Add section:</span>
        {(['list', 'faq', 'text'] as SectionType[]).map(type => (
          <button key={type} type="button" onClick={() => addSection(type)}
            className="flex items-center gap-1.5 text-sm font-quick font-semibold text-stone-600 bg-white border border-stone-200 hover:border-sage-400 hover:text-sage-700 px-4 py-2 rounded-full transition shadow-sm">
            {SECTION_ICONS[type]} {SECTION_LABELS[type]}
          </button>
        ))}
      </div>
    </div>
  )
}

// ── Form Fields Builder ───────────────────────────────────────────────────────

function FormFieldsBuilder({ fields, onChange }: {
  fields: FormField[]
  onChange: (fields: FormField[]) => void
}) {
  function addField() {
    onChange([...fields, { id: uid(), type: 'text', label: '', required: false }])
  }
  function updateField(id: string, patch: Partial<FormField>) {
    onChange(fields.map(f => f.id === id ? { ...f, ...patch } : f))
  }
  function removeField(id: string) {
    onChange(fields.filter(f => f.id !== id))
  }

  return (
    <div className="space-y-3">
      {/* Always-on base fields */}
      <div className="bg-stone-50 rounded-xl border border-stone-200 px-4 py-3 flex items-center gap-3">
        <span className="text-xs font-quick font-semibold text-stone-400 flex-1">Full Name — always collected</span>
        <span className="text-xs font-quick text-stone-300">Required</span>
      </div>
      <div className="bg-stone-50 rounded-xl border border-stone-200 px-4 py-3 flex items-center gap-3">
        <span className="text-xs font-quick font-semibold text-stone-400 flex-1">Email Address — always collected</span>
        <span className="text-xs font-quick text-stone-300">Required</span>
      </div>

      {/* Custom fields */}
      {fields.map((field) => (
        <div key={field.id} className="bg-white rounded-xl border border-stone-200 p-4 space-y-3">
          <div className="flex items-start gap-3">
            <div className="flex-1 space-y-2">
              <input
                value={field.label}
                onChange={e => updateField(field.id, { label: e.target.value })}
                placeholder="Question label…"
                className="w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 transition"
              />
              <div className="flex items-center gap-3">
                <select
                  value={field.type}
                  onChange={e => updateField(field.id, { type: e.target.value as FormFieldType, options: undefined })}
                  className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-quick text-stone-700 focus:outline-none focus:ring-2 focus:ring-sage-400 transition"
                >
                  <option value="text">Short text</option>
                  <option value="textarea">Long text</option>
                  <option value="number">Number</option>
                  <option value="select">Dropdown</option>
                  <option value="checkbox">Checkbox (Yes/No)</option>
                </select>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={field.required} onChange={e => updateField(field.id, { required: e.target.checked })} className="rounded" />
                  <span className="text-xs font-quick text-stone-500">Required</span>
                </label>
              </div>
              {field.type === 'select' && (
                <div className="space-y-1.5">
                  <p className="text-xs font-quick text-stone-400">Options (one per line)</p>
                  <textarea
                    value={(field.options ?? []).join('\n')}
                    onChange={e => updateField(field.id, { options: e.target.value.split('\n').map(s => s.trim()).filter(Boolean) })}
                    rows={3}
                    placeholder="Option 1&#10;Option 2&#10;Option 3"
                    className="w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-quick text-stone-700 focus:outline-none focus:ring-2 focus:ring-sage-400 transition resize-none"
                  />
                </div>
              )}
            </div>
            <button type="button" onClick={() => removeField(field.id)}
              className="text-stone-300 hover:text-rose-500 transition text-lg leading-none mt-1 flex-shrink-0">✕</button>
          </div>
        </div>
      ))}

      <button type="button" onClick={addField}
        className="w-full border border-dashed border-stone-300 rounded-xl py-2.5 text-sm font-quick font-semibold text-stone-400 hover:border-sage-400 hover:text-sage-600 transition">
        + Add Question
      </button>
    </div>
  )
}

// ── Event Form ────────────────────────────────────────────────────────────────

function EventForm({ initial, onSave, onCancel }: {
  initial: Partial<AcademyEvent>
  onSave: (data: Omit<AcademyEvent, 'id'>) => Promise<void>
  onCancel: () => void
}) {
  const isNew = !initial.id
  const [form, setForm] = useState<Omit<AcademyEvent, 'id'>>({
    ...EMPTY,
    createdAt: new Date().toISOString(),
    ...initial,
    pricing: initial.pricing ?? DEFAULT_PRICING.map(t => ({ ...t, id: uid() })),
    details: initial.details ?? DEFAULT_DETAILS.map(d => ({ ...d, id: uid() })),
    sections: initial.sections ?? [],
    media: initial.media ?? [],
    formFields: initial.formFields ?? [],
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [slugManual, setSlugManual] = useState(!isNew)

  function set<K extends keyof typeof form>(key: K, value: typeof form[K]) {
    setForm(prev => ({ ...prev, [key]: value }))
  }

  function handleTitleChange(title: string) {
    set('title', title)
    if (!slugManual) set('slug', slugify(title))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.slug) { setError('Slug is required.'); return }
    if (!form.title) { setError('Title is required.'); return }
    setSaving(true); setError(null)
    try {
      await onSave({
        ...form,
        details: form.details.filter(d => d.label || d.value),
        sections: form.sections.map(s => {
          const sec: typeof s = { id: s.id, type: s.type, title: s.title }
          if (s.type === 'list') sec.items = (s.items ?? []).filter(Boolean)
          if (s.type === 'faq') sec.faqs = (s.faqs ?? []).filter(f => f.q || f.a)
          if (s.type === 'text') sec.body = s.body ?? ''
          return sec
        }),
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.')
      setSaving(false)
    }
  }

  const inputCls = 'w-full rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 text-sm focus:outline-none focus:ring-2 focus:ring-sage-400 transition'
  const labelCls = 'block text-sm font-semibold text-stone-700 font-quick mb-1.5'

  return (
    <form onSubmit={handleSubmit} className="space-y-6">

      {/* ── Basic info ── */}
      <section className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-6 space-y-5">
        <h3 className="font-kids text-xl text-wood-dark">Basic Info</h3>

        <div>
          <label className={labelCls}>Title <span className="text-rose-500">*</span></label>
          <input value={form.title} onChange={e => handleTitleChange(e.target.value)} className={inputCls} />
        </div>

        <div>
          <label className={labelCls}>
            Slug <span className="text-rose-500">*</span>
            <span className="text-stone-400 font-normal ml-1">— appears in URL: /events/<em>slug</em></span>
          </label>
          <input value={form.slug}
            onChange={e => { setSlugManual(true); set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-')) }}
            className={inputCls} />
        </div>

        <div>
          <label className={labelCls}>Short Description</label>
          <textarea value={form.description} onChange={e => set('description', e.target.value)} rows={3}
            className={inputCls + ' resize-none'} />
        </div>

        <div>
          <div>
            <label className={labelCls}>Visibility</label>
            <div
              onClick={() => set('published', !form.published)}
              className={`cursor-pointer rounded-xl border-2 p-4 transition-all ${
                form.published
                  ? 'border-sage-500 bg-sage-50'
                  : 'border-stone-200 bg-stone-50 hover:border-stone-300'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className={`text-sm font-bold font-quick ${form.published ? 'text-sage-700' : 'text-stone-500'}`}>
                  {form.published ? '🟢 Live' : '⚪ Draft'}
                </span>
                <div className="relative">
                  <div className={`w-10 h-6 rounded-full transition-colors ${form.published ? 'bg-sage-600' : 'bg-stone-300'}`} />
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-all ${form.published ? 'left-5' : 'left-1'}`} />
                </div>
              </div>
              <p className="text-xs text-stone-400 font-quick leading-snug">
                {form.published
                  ? 'Visible to the public and appears in the Events nav.'
                  : 'Only you can see this. Not shown on the site.'}
              </p>
            </div>
          </div>
        </div>

        {/* Event dates */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Event Start Date <span className="text-stone-400 font-normal">— optional</span></label>
            <input type="date" value={form.eventDate ?? ''} onChange={e => set('eventDate', e.target.value)}
              className={inputCls} />
            <p className="text-xs text-stone-400 font-quick mt-1">Used to auto-classify as upcoming / current / past in the nav.</p>
          </div>
          <div>
            <label className={labelCls}>Event End Date <span className="text-stone-400 font-normal">— optional</span></label>
            <input type="date" value={form.eventEndDate ?? ''} onChange={e => set('eventEndDate', e.target.value)}
              className={inputCls} />
            <p className="text-xs text-stone-400 font-quick mt-1">If set, event shows as "Current" while today is within the interval.</p>
          </div>
        </div>

        <div>
          <label className={labelCls}>
            External Registration URL
            <span className="text-stone-400 font-normal ml-1">— optional</span>
          </label>
          <input value={form.registrationUrl} onChange={e => set('registrationUrl', e.target.value)}
            placeholder="https://forms.gle/… or any signup link"
            className={inputCls} />
          <p className="text-xs text-stone-400 font-quick mt-1">
            Use this instead of (or alongside) Stripe pricing — e.g. a Google Form, Jotform, or Eventbrite link. If set with no pricing, shows a "Register Now →" button. If set with pricing, shows as a secondary option below the payment button.
          </p>
        </div>

        {/* Registration closed toggle */}
        <div className={`rounded-2xl border-2 p-5 transition-all ${form.registrationClosed ? 'border-rose-300 bg-rose-50' : 'border-stone-200 bg-stone-50'}`}>
          <div className="flex items-center justify-between mb-1">
            <div>
              <p className="text-sm font-bold font-quick text-stone-700">Close Registration</p>
              <p className="text-xs text-stone-400 font-quick mt-0.5">
                Hides all registration options and shows a notice on the event page.
              </p>
            </div>
            <label className="flex items-center gap-2 cursor-pointer flex-shrink-0">
              <div className="relative">
                <input type="checkbox" checked={!!form.registrationClosed}
                  onChange={e => set('registrationClosed', e.target.checked)} className="sr-only peer" />
                <div className="w-10 h-6 bg-stone-300 peer-checked:bg-rose-500 rounded-full transition peer-focus:ring-2 peer-focus:ring-rose-300" />
                <div className="absolute left-1 top-1 w-4 h-4 bg-white rounded-full transition peer-checked:translate-x-4 shadow-sm" />
              </div>
              <span className={`text-xs font-bold font-quick ${form.registrationClosed ? 'text-rose-600' : 'text-stone-400'}`}>
                {form.registrationClosed ? 'Closed' : 'Open'}
              </span>
            </label>
          </div>
          {form.registrationClosed && (
            <div className="mt-4">
              <label className="block text-xs font-semibold text-stone-600 font-quick mb-1.5">
                Message shown to visitors
              </label>
              <textarea
                value={form.registrationClosedReason ?? 'We reached maximum capacity for this event. Jazak Allah khayran for the overwhelming interest and community support!'}
                onChange={e => set('registrationClosedReason', e.target.value)}
                rows={3}
                className="w-full rounded-xl border border-rose-200 bg-white px-3 py-2.5 text-sm text-stone-800 resize-none focus:outline-none focus:ring-2 focus:ring-rose-300"
              />
            </div>
          )}
        </div>
      </section>

      {/* ── Flyer image ── */}
      <section className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-6 space-y-4">
        <h3 className="font-kids text-xl text-wood-dark">Flyer / Banner Image</h3>
        <ImageUploader value={form.flyerImageUrl} slug={form.slug} onChange={url => set('flyerImageUrl', url)} />
      </section>

      {/* ── Media Gallery ── */}
      <section className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-6 space-y-4">
        <div>
          <h3 className="font-kids text-xl text-wood-dark">Event Media Gallery</h3>
          <p className="text-sm text-stone-400 font-quick mt-1">
            Photos and videos shown as a carousel on the event page once the event is past. Upload one file at a time; use arrows to reorder.
          </p>
        </div>
        <MediaGalleryUploader items={form.media ?? []} storagePath={`events/${form.slug}`} onChange={v => set('media', v as EventMedia[])} />
      </section>

      {/* ── Pricing ── */}
      <section className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-6 space-y-4">
        <div>
          <h3 className="font-kids text-xl text-wood-dark">Pricing</h3>
          <p className="text-sm text-stone-400 font-quick mt-1">Add any number of tiers. Tiers with $0 are hidden on the event page.</p>
        </div>
        <PricingList tiers={form.pricing ?? []} onChange={v => set('pricing', v)} />
      </section>

      {/* ── Payment Method ── */}
      <section className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-6 space-y-4">
        <div>
          <h3 className="font-kids text-xl text-wood-dark">Payment Method</h3>
          <p className="text-sm text-stone-400 font-quick mt-1">Choose how registrants pay after submitting the form.</p>
        </div>
        <div className="flex gap-3">
          {(['stripe', 'zelle'] as const).map(method => (
            <button key={method} type="button"
              onClick={() => set('paymentMethod', method)}
              className={`flex-1 rounded-2xl border-2 py-3 font-semibold font-quick text-sm transition ${
                (form.paymentMethod ?? 'stripe') === method
                  ? 'border-sage-600 bg-sage-50 text-sage-700'
                  : 'border-stone-200 text-stone-500 hover:border-stone-300'
              }`}>
              {method === 'stripe' ? '💳 Stripe (card)' : '📱 Zelle'}
            </button>
          ))}
        </div>
        {(form.paymentMethod === 'zelle' || (!form.paymentMethod)) && form.paymentMethod === 'zelle' && (
          <div>
            <label className="block text-xs font-bold uppercase tracking-widest text-stone-400 font-quick mb-1.5">
              Zelle Phone / Email <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={form.zelleContact ?? ''}
              onChange={e => set('zelleContact', e.target.value)}
              placeholder="e.g. (703) 555-1234 or payments@aimava.org"
              className="w-full rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 text-sm focus:outline-none focus:ring-2 focus:ring-sage-400"
            />
          </div>
        )}
      </section>

      {/* ── Registration Form ── */}
      <section className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-6 space-y-4">
        <div>
          <h3 className="font-kids text-xl text-wood-dark">Registration Form</h3>
          <p className="text-sm text-stone-400 font-quick mt-1">
            Optional extra questions appended after the standard form (parent info, children details, emergency contact, waivers, and signature are always collected).
          </p>
        </div>
        <FormFieldsBuilder fields={form.formFields ?? []} onChange={v => set('formFields', v)} />
      </section>

      {/* ── Event Details ── */}
      <section className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-6 space-y-4">
        <div>
          <h3 className="font-kids text-xl text-wood-dark">Event Details</h3>
          <p className="text-sm text-stone-400 font-quick mt-1">Add, remove, or reorder any detail rows.</p>
        </div>
        <DetailsList items={form.details} onChange={v => set('details', v)} />
      </section>

      {/* ── Content Sections ── */}
      <section className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-6 space-y-4">
        <div>
          <h3 className="font-kids text-xl text-wood-dark">Content Sections</h3>
          <p className="text-sm text-stone-400 font-quick mt-1">Build the event page with lists, FAQs, and text blocks — add as many as you need.</p>
        </div>
        <SectionsList sections={form.sections} onChange={v => set('sections', v)} />
      </section>

      {error && <p className="text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">{error}</p>}

      <div className="flex gap-3 pb-10">
        <button type="submit" disabled={saving}
          className="flex-1 bg-wood text-white font-bold font-quick py-3.5 rounded-full shadow-md hover:brightness-95 transition disabled:opacity-60">
          {saving ? 'Saving…' : (isNew ? 'Create Event' : 'Save Changes')}
        </button>
        <button type="button" onClick={onCancel}
          className="px-6 py-3.5 rounded-full border border-stone-200 text-stone-600 font-quick font-semibold hover:bg-stone-50 transition">
          Cancel
        </button>
      </div>
    </form>
  )
}

// ── Event Registrations Modal ─────────────────────────────────────────────────

interface RegistrationChild {
  name: string
  dob: string
  age: string
  allergies: string
  epipen: string
  epipenDetails: string
  other: string
}

interface EventRegistration {
  id: string
  eventId: string
  eventTitle: string
  tierId: string
  tierLabel: string
  amount: number
  name: string
  email: string
  parentName?: string
  parentEmail?: string
  parentPhone?: string
  phone?: string
  notes?: string
  answers?: Record<string, string | boolean>
  numChildren?: number
  children?: RegistrationChild[]
  emergencyName?: string
  emergencyRelationship?: string
  emergencyPhone?: string
  authorizedPickup?: string
  unauthorizedPickup?: string
  waiverConsent?: boolean
  medicalAuthConsent?: boolean
  behaviorConsent?: boolean
  refundConsent?: boolean
  signatureName?: string
  signatureDate?: string
  photoConsent?: string
  registeredAt: string
  paymentStatus: 'pending' | 'paid' | 'zelle-pending'
  paymentMethod?: 'stripe' | 'zelle'
  confirmationCode?: string
}

function EventRegistrationsModal({ event, onClose }: { event: AcademyEvent; onClose: () => void }) {
  const [registrations, setRegistrations] = useState<EventRegistration[]>([])
  const [loading, setLoading] = useState(true)
  const [markingPaid, setMarkingPaid] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)

  async function setPaymentStatus(regId: string, status: 'paid' | 'zelle-pending') {
    setMarkingPaid(regId)
    try {
      await updateDoc(doc(db, 'eventRegistrations', regId), { paymentStatus: status })
      setRegistrations(prev => prev.map(r => r.id === regId ? { ...r, paymentStatus: status } : r))
    } catch {
      alert('Failed to update payment status.')
    }
    setMarkingPaid(null)
  }

  async function deleteReg(regId: string) {
    if (!confirm('Delete this registration? This cannot be undone.')) return
    setDeleting(regId)
    try {
      await deleteDoc(doc(db, 'eventRegistrations', regId))
      setRegistrations(prev => prev.filter(r => r.id !== regId))
    } catch {
      alert('Failed to delete registration.')
    }
    setDeleting(null)
  }

  useEffect(() => {
    async function load() {
      try {
        const snap = await getDocs(
          query(
            collection(db, 'eventRegistrations'),
            where('eventId', '==', event.id)
          )
        )
        const docs = snap.docs.map(d => ({ id: d.id, ...d.data() } as EventRegistration))
        docs.sort((a, b) => b.registeredAt.localeCompare(a.registeredAt))
        setRegistrations(docs)
      } catch {
        // ignore
      }
      setLoading(false)
    }
    load()
  }, [event.id])

  function exportCSV() {
    const customFields = event.formFields ?? []
    const customLabels = customFields.map(f => f.label)
    const maxChildren = Math.max(...registrations.map(r => r.children?.length ?? 0), 0)
    const childHeaders = Array.from({ length: maxChildren }, (_, i) => [
      `Child ${i + 1} Name`, `Child ${i + 1} DOB`, `Child ${i + 1} Age`,
      `Child ${i + 1} Allergies`, `Child ${i + 1} EpiPen`, `Child ${i + 1} Other Notes`,
    ]).flat()
    const headers = ['Name', 'Email', 'Phone', 'Confirmation Code', 'Children', 'Ticket', 'Amount', 'Payment Status', 'Registered At', 'Emergency Contact', 'Relationship', 'Emergency Phone', 'Authorized Pickup', 'Unauthorized Pickup', 'Photo Consent', 'Waiver Signed', 'Medical Auth Signed', 'Behavior Policy Signed', 'Refund Policy Signed', 'Signature Name', 'Signature Date', 'Notes', ...childHeaders, ...customLabels]
    const rows = registrations.map(r => {
      const childCells = Array.from({ length: maxChildren }, (_, i) => {
        const c = r.children?.[i]
        return c ? [c.name, c.dob, c.age, c.allergies, c.epipen === 'Yes' ? `Yes — ${c.epipenDetails}` : 'No', c.other || ''] : ['', '', '', '', '', '']
      }).flat()
      return [
        r.parentName || r.name || '',
        r.parentEmail || r.email || '',
        r.parentPhone || r.phone || '',
        r.confirmationCode || '',
        r.numChildren ?? 1,
        r.tierLabel,
        `$${(parseFloat(String(r.amount ?? 0)) / 100).toFixed(2)}`,
        r.paymentStatus,
        new Date(r.registeredAt).toLocaleString(),
        r.emergencyName || '',
        r.emergencyRelationship || '',
        r.emergencyPhone || '',
        r.authorizedPickup || '',
        r.unauthorizedPickup || '',
        r.photoConsent || '',
        r.waiverConsent ? 'Yes' : 'No',
        r.medicalAuthConsent ? 'Yes' : 'No',
        r.behaviorConsent ? 'Yes' : 'No',
        r.refundConsent ? 'Yes' : 'No',
        r.signatureName || '',
        r.signatureDate || '',
        r.notes || '',
        ...childCells,
        ...customFields.map(f => {
          const val = r.answers?.[f.id]
          if (val === undefined) return ''
          if (typeof val === 'boolean') return val ? 'Yes' : 'No'
          return String(val)
        }),
      ]
    })
    const csv = [headers, ...rows]
      .map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `registrations-${event.slug || event.id}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-wood-dark/60 backdrop-blur-sm" onClick={onClose} />

      {/* Panel */}
      <div className="relative w-full max-w-2xl bg-cream rounded-[28px] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="wood-texture text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-200 font-quick">Event Registrations</p>
            <p className="font-kids text-lg sm:text-2xl mt-0.5 leading-tight truncate">{event.title}</p>
          </div>
          <div className="flex items-center gap-3">
            {registrations.length > 0 && (
              <button
                onClick={exportCSV}
                className="bg-white/20 hover:bg-white/30 text-white font-bold font-quick px-4 py-2 rounded-full text-sm transition"
              >
                Export CSV
              </button>
            )}
            <button
              onClick={onClose}
              className="bg-white/10 hover:bg-white/20 text-white w-9 h-9 rounded-full flex items-center justify-center transition text-lg"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="px-7 py-6 overflow-y-auto flex-1">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" />
            </div>
          ) : registrations.length === 0 ? (
            <div className="text-center py-12">
              <div className="text-4xl mb-3">📋</div>
              <p className="font-kids text-xl text-stone-400">No registrations yet</p>
              <p className="text-stone-400 text-sm mt-1 font-quick">Registrations will appear here once people sign up.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm font-quick text-stone-500">
                  <span className="font-semibold text-stone-700">{registrations.length}</span> registration{registrations.length !== 1 ? 's' : ''}
                  {' · '}
                  <span className="font-semibold text-sage-700">{registrations.filter(r => r.paymentStatus === 'paid').length} paid</span>
                  {' · '}
                  <span className="font-semibold text-teal-700">{registrations.reduce((sum, r) => sum + (r.numChildren ?? 1), 0)} children</span>
                  {' · '}
                  <span className="font-semibold text-emerald-700">${(registrations.filter(r => r.paymentStatus === 'paid').reduce((sum, r) => sum + (parseFloat(String(r.amount ?? 0)) || 0), 0) / 100).toFixed(2)} collected</span>
                </p>
              </div>
              {registrations.map(reg => {
                const displayName = reg.parentName || reg.name || '—'
                const displayEmail = reg.parentEmail || reg.email || ''
                const displayPhone = reg.parentPhone || reg.phone || ''
                const isPaid = reg.paymentStatus === 'paid'
                return (
                <div key={reg.id} className="bg-white rounded-[16px] border border-stone-200/70 shadow-sm p-4 space-y-1">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-semibold font-quick text-stone-800 truncate">{displayName}</p>
                    <p className="font-bold font-quick text-wood-dark whitespace-nowrap">${(reg.amount / 100).toFixed(2)}</p>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-stone-500 font-quick truncate">{displayEmail}</p>
                      {displayPhone && <p className="text-sm text-stone-400 font-quick">{displayPhone}</p>}
                    </div>
                    <p className="text-xs text-stone-400 font-quick whitespace-nowrap">{reg.tierLabel}</p>
                  </div>
                  {reg.confirmationCode && (
                    <p className="text-xs font-mono font-bold text-teal-600">#{reg.confirmationCode}</p>
                  )}
                  <div className="pt-2 mt-1 border-t border-stone-100 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-quick">
                      <span className={`font-semibold ${isPaid ? 'text-sage-700' : 'text-amber-600'}`}>
                        {isPaid ? 'Paid' : reg.paymentStatus === 'zelle-pending' ? 'Zelle Pending' : 'Pending'}
                      </span>
                      <div className="flex gap-3 font-semibold">
                        {isPaid ? (
                          <button onClick={() => setPaymentStatus(reg.id, 'zelle-pending')} disabled={markingPaid === reg.id} className="text-stone-400 hover:text-amber-600 transition disabled:opacity-50">
                            {markingPaid === reg.id ? '…' : 'Unpaid'}
                          </button>
                        ) : (
                          <button onClick={() => setPaymentStatus(reg.id, 'paid')} disabled={markingPaid === reg.id} className="text-stone-400 hover:text-sage-700 transition disabled:opacity-50">
                            {markingPaid === reg.id ? '…' : 'Mark Paid'}
                          </button>
                        )}
                        <button onClick={() => deleteReg(reg.id)} disabled={deleting === reg.id} className="text-stone-400 hover:text-rose-600 transition disabled:opacity-50">
                          {deleting === reg.id ? '…' : 'Delete'}
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-stone-400 font-quick">{new Date(reg.registeredAt).toLocaleString()}</p>
                  </div>
                  {reg.notes && <p className="text-xs text-stone-500 font-quick italic">{reg.notes}</p>}
                </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

// ── Event List ────────────────────────────────────────────────────────────────

function EventList({ events, onNew, onEdit, onDelete, onTogglePublish, onViewRegistrations }: {
  events: AcademyEvent[]
  onNew: () => void
  onEdit: (event: AcademyEvent) => void
  onDelete: (event: AcademyEvent) => void
  onTogglePublish: (event: AcademyEvent) => void
  onViewRegistrations: (event: AcademyEvent) => void
}) {
  function eventCatLabel(event: AcademyEvent) {
    const cat = categorizeEvent(event)
    if (cat === 'current') return { label: 'Happening Now', cls: 'bg-rose-100 text-rose-600' }
    if (cat === 'upcoming') return { label: 'Upcoming', cls: 'bg-sage-100 text-sage-700' }
    return { label: 'Past', cls: 'bg-stone-100 text-stone-500' }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h2 className="font-kids text-2xl text-wood-dark">Events</h2>
        <button onClick={onNew}
          className="bg-wood text-white font-bold font-quick px-5 py-2.5 rounded-full shadow-md hover:brightness-95 transition text-sm">
          + New Event
        </button>
      </div>

      {events.length > 0 && (
        <div className="flex justify-end pr-1 mb-1">
          <span className="text-xs text-stone-400 font-quick">Toggle to make live or draft</span>
        </div>
      )}
      {events.length === 0 ? (
        <div className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-12 text-center">
          <div className="text-4xl mb-3">🌿</div>
          <p className="font-kids text-xl text-stone-400">No events yet</p>
          <p className="text-stone-400 text-sm mt-1 font-quick">Click "New Event" to get started.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {events.map(event => {
            const { label, cls } = eventCatLabel(event)
            return (
              <div key={event.id} className="bg-white rounded-[20px] border border-stone-200/70 shadow-sm p-4">
                {/* Top row: image + title + badge */}
                <div className="flex items-start gap-3">
                  {event.flyerImageUrl && (
                    <img src={event.flyerImageUrl} alt="" className="w-12 h-12 rounded-xl object-cover flex-shrink-0 border border-stone-100" />
                  )}
                  <div className="flex-1 min-w-0">
                    <button onClick={() => onEdit(event)} className="font-kids text-base text-wood-dark hover:text-sage-700 transition text-left cursor-pointer w-full truncate block">
                      {event.title}
                    </button>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      <span className={`text-xs font-semibold font-quick px-2.5 py-0.5 rounded-full ${cls}`}>{label}</span>
                      <span className="text-xs text-stone-400 font-quick truncate">/events/{event.slug}</span>
                    </div>
                    {(event.eventDate || event.details.find(d => d.label === 'Date')?.value) && (
                      <div className="text-xs text-stone-400 font-quick mt-0.5">
                        {event.eventDate ?? event.details.find(d => d.label === 'Date')?.value}
                      </div>
                    )}
                  </div>
                </div>
                {/* Bottom row: live toggle + actions */}
                <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-stone-100">
                  <label className="flex items-center gap-1.5 cursor-pointer flex-shrink-0">
                    <div className="relative">
                      <input type="checkbox" checked={event.published} onChange={() => onTogglePublish(event)} className="sr-only peer" />
                      <div className="w-9 h-5 bg-stone-200 peer-checked:bg-sage-600 rounded-full transition" />
                      <div className="absolute left-0.5 top-0.5 w-4 h-4 bg-white rounded-full transition peer-checked:translate-x-4 shadow-sm" />
                    </div>
                    <span className={`text-xs font-bold font-quick ${event.published ? 'text-sage-700' : 'text-stone-400'}`}>
                      {event.published ? 'Live' : 'Draft'}
                    </span>
                  </label>
                  <div className="flex items-center gap-1 ml-auto flex-shrink-0">
                    <a href={`/events/${event.slug}`} target="_blank" rel="noopener noreferrer"
                      className="text-xs font-quick font-semibold text-stone-500 hover:text-sage-700 transition px-3 py-1.5 rounded-lg hover:bg-stone-50">
                      View
                    </a>
                    <button onClick={() => onEdit(event)}
                      className="text-xs font-quick font-semibold text-stone-500 hover:text-sage-700 transition px-3 py-1.5 rounded-lg hover:bg-stone-50 cursor-pointer">
                      Edit
                    </button>
                    <button onClick={() => onViewRegistrations(event)}
                      className="text-xs font-quick font-semibold text-stone-500 hover:text-sage-700 transition px-3 py-1.5 rounded-lg hover:bg-stone-50 cursor-pointer">
                      Registrations
                    </button>
                    <button onClick={() => onDelete(event)}
                      className="text-xs font-quick font-semibold text-stone-400 hover:text-rose-600 transition px-3 py-1.5 rounded-lg hover:bg-rose-50 cursor-pointer">
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ── Users Tab ─────────────────────────────────────────────────────────────────

function UsersTab() {
  const [users, setUsers] = useState<UserRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteName, setInviteName] = useState('')
  const [inviteRole, setInviteRole] = useState<UserRole>('teacher')
  const [inviting, setInviting] = useState(false)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [inviteSuccess, setInviteSuccess] = useState(false)
  const [changingRoleUid, setChangingRoleUid] = useState<string | null>(null)
  const [deletingUser, setDeletingUser] = useState<UserRecord | null>(null)
  const [deletingUserLoading, setDeletingUserLoading] = useState(false)
  const [deletingUserStudentCount, setDeletingUserStudentCount] = useState(0)
  const [expandedParentUid, setExpandedParentUid] = useState<string | null>(null)
  const [parentStudents, setParentStudents] = useState<Student[]>([])
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null)
  const [editUserForm, setEditUserForm] = useState<{ displayName: string; phone: string }>({ displayName: '', phone: '' })
  const [savingUser, setSavingUser] = useState(false)
  const [studentFormOpen, setStudentFormOpen] = useState(false)
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null)
  const [studentForm, setStudentForm] = useState<{ firstName: string; lastName: string; notes: string; tuitionAmount: number }>({ firstName: '', lastName: '', notes: '', tuitionAmount: 0 })
  const [savingStudent, setSavingStudent] = useState(false)
  const [roleError, setRoleError] = useState<string | null>(null)
  const [bulkInviting, setBulkInviting] = useState(false)
  const [bulkInviteResult, setBulkInviteResult] = useState<{ invited: number; skipped: number; errors: string[] } | null>(null)

  const inviteUserFn = httpsCallable(functions, 'inviteUser')
  const setUserRoleFn = httpsCallable(functions, 'setUserRole')
  const deleteUserFn = httpsCallable(functions, 'deleteUser')

  async function loadUsers() {
    setLoading(true)
    const snap = await getDocs(query(collection(db, 'users'), orderBy('createdAt', 'desc')))
    setUsers(snap.docs.map(d => ({ uid: d.id, ...d.data() } as UserRecord)))
    setLoading(false)
  }

  useEffect(() => { loadUsers() }, [])

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault()
    setInviting(true); setInviteError(null)
    try {
      await inviteUserFn({ email: inviteEmail.trim(), role: inviteRole, displayName: inviteName.trim() })
      setInviteSuccess(true)
      setInviteEmail(''); setInviteName('')
      await loadUsers()
    } catch (err: unknown) {
      setInviteError(err instanceof Error ? err.message : 'Failed to invite user.')
    } finally {
      setInviting(false)
    }
  }

  async function handleBulkInvite() {
    if (!confirm('This will send invite emails to all parent emails in the Students list that don\'t already have accounts. Continue?')) return
    setBulkInviting(true); setBulkInviteResult(null)
    try {
      const result = await bulkInviteParentsFn({})
      const data = result.data as { invited: number; skipped: number; errors: string[] }
      setBulkInviteResult(data)
      await loadUsers()
    } catch (err: unknown) {
      setBulkInviteResult({ invited: 0, skipped: 0, errors: [err instanceof Error ? err.message : 'Unknown error'] })
    } finally {
      setBulkInviting(false)
    }
  }

  async function openDeleteUser(u: UserRecord) {
    const snap = await getDocs(query(collection(db, 'students'), where('parentEmail', '==', u.email)))
    setDeletingUserStudentCount(snap.size)
    setDeletingUser(u)
  }

  async function handleDeleteUser(deleteStudents: boolean) {
    if (!deletingUser) return
    setDeletingUserLoading(true)
    try {
      await deleteUserFn({ uid: deletingUser.uid, deleteStudents })
      setUsers(prev => prev.filter(u => u.uid !== deletingUser.uid))
      setDeletingUser(null)
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to delete user.')
    } finally {
      setDeletingUserLoading(false)
    }
  }

  async function saveEditUser() {
    if (!editingUser) return
    setSavingUser(true)
    try {
      await setDoc(doc(db, 'users', editingUser.uid), {
        displayName: editUserForm.displayName.trim(),
        phone: editUserForm.phone.trim(),
      }, { merge: true })
      // Sync parentName / parentPhone on child student records
      const studentsSnap = await getDocs(query(collection(db, 'students'), where('parentEmail', '==', editingUser.email)))
      await Promise.all(studentsSnap.docs.map(d => setDoc(d.ref, {
        parentName: editUserForm.displayName.trim(),
        parentPhone: editUserForm.phone.trim(),
      }, { merge: true })))
      setUsers(prev => prev.map(u => u.uid === editingUser.uid
        ? { ...u, displayName: editUserForm.displayName.trim(), phone: editUserForm.phone.trim() }
        : u))
      setEditingUser(null)
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to save user.')
    } finally {
      setSavingUser(false)
    }
  }

  async function handleRoleChange(uid: string, role: UserRole) {
    setChangingRoleUid(uid)
    setRoleError(null)
    try {
      await setUserRoleFn({ uid, role })
      setUsers(prev => prev.map(u => u.uid === uid ? { ...u, role } : u))
    } catch (err: unknown) {
      setRoleError(err instanceof Error ? err.message : 'Failed to change role.')
      setTimeout(() => setRoleError(null), 5000)
    } finally {
      setChangingRoleUid(null)
    }
  }

  async function toggleParentStudents(u: UserRecord) {
    if (expandedParentUid === u.uid) {
      setExpandedParentUid(null)
      setParentStudents([])
      return
    }
    setExpandedParentUid(u.uid)
    const snap = await getDocs(query(collection(db, 'students'), where('parentEmail', '==', u.email)))
    setParentStudents(snap.docs.map(d => ({ id: d.id, ...d.data() } as Student)))
  }

  function openEditStudent(s: Student) {
    setStudentForm({ firstName: s.firstName, lastName: s.lastName, notes: s.notes ?? '', tuitionAmount: s.tuitionAmount ?? 0 })
    setEditingStudentId(s.id)
    setStudentFormOpen(true)
  }

  async function saveStudent() {
    if (!editingStudentId) return
    setSavingStudent(true)
    const existing = parentStudents.find(s => s.id === editingStudentId)
    await setDoc(doc(db, 'students', editingStudentId), {
      ...existing,
      ...studentForm,
    })
    // Refresh
    if (expandedParentUid) {
      const u = users.find(u => u.uid === expandedParentUid)
      if (u) {
        const snap = await getDocs(query(collection(db, 'students'), where('parentEmail', '==', u.email)))
        setParentStudents(snap.docs.map(d => ({ id: d.id, ...d.data() } as Student)))
      }
    }
    setStudentFormOpen(false)
    setEditingStudentId(null)
    setSavingStudent(false)
  }

  function initials(u: UserRecord) {
    if (u.displayName) return u.displayName.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()
    return u.email[0].toUpperCase()
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-8">
        <div>
          <h2 className="font-kids text-3xl text-wood-dark">Users</h2>
          <p className="text-stone-500 text-sm font-quick mt-1">
            Manage who can access the admin and portal areas.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleBulkInvite}
            disabled={bulkInviting}
            className="border border-sage-300 text-sage-700 font-bold font-quick px-5 py-2.5 rounded-full hover:bg-sage-50 transition text-sm disabled:opacity-50"
          >
            {bulkInviting ? 'Inviting…' : '✉ Bulk Invite Parents'}
          </button>
          <button
            onClick={() => { setInviteOpen(true); setInviteSuccess(false); setInviteError(null) }}
            className="bg-wood text-white font-bold font-quick px-5 py-2.5 rounded-full shadow-md hover:brightness-95 transition text-sm"
          >
            + Invite User
          </button>
        </div>
      </div>
      {bulkInviteResult && (
        <div className={`mb-4 rounded-2xl px-5 py-3 text-sm font-quick ${bulkInviteResult.errors.length === 0 ? 'bg-sage-50 border border-sage-200 text-sage-700' : 'bg-amber-50 border border-amber-200 text-amber-700'}`}>
          <span className="font-semibold">{bulkInviteResult.invited} invited, {bulkInviteResult.skipped} already had accounts.</span>
          {bulkInviteResult.errors.length > 0 && bulkInviteResult.errors.map((e, i) => <p key={i} className="text-xs text-rose-600 mt-1">{e}</p>)}
        </div>
      )}
      {roleError && (
        <div className="mb-4 bg-rose-50 border border-rose-200 rounded-2xl px-5 py-3 text-sm font-quick text-rose-700">
          Role change failed: {roleError}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" />
        </div>
      ) : users.length === 0 ? (
        <div className="bg-white rounded-[28px] border border-stone-200/70 p-10 text-center text-stone-400 font-quick">
          No users yet. Invite someone to get started.
        </div>
      ) : (
        <div className="space-y-3">
          {users.map(u => (
            <div key={u.uid} className="bg-white rounded-2xl border border-stone-200/70 p-4">
              {/* Top row: avatar + name/email */}
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-sage-100 flex items-center justify-center font-bold text-sage-700 font-quick text-sm flex-shrink-0">
                  {initials(u)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-stone-800 font-quick text-sm truncate">
                    {u.displayName || <span className="text-stone-400 italic">No name</span>}
                  </div>
                  <div className="text-xs text-stone-400 font-quick truncate">{u.email}</div>
                </div>
              </div>
              {/* Bottom rows: role selector + actions */}
              <div className="mt-3 pt-3 border-t border-stone-100 space-y-2">
                {changingRoleUid === u.uid ? (
                  <div className="w-5 h-5 border-2 border-sage-200 border-t-sage-600 rounded-full animate-spin" />
                ) : (
                  <select
                    value={u.role}
                    onChange={e => handleRoleChange(u.uid, e.target.value as UserRole)}
                    className={`text-xs font-bold font-quick border rounded-full px-3 py-1.5 cursor-pointer focus:outline-none ${ROLE_COLORS[u.role]}`}
                  >
                    {(Object.keys(ROLE_LABELS) as UserRole[]).map(r => (
                      <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                    ))}
                  </select>
                )}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => { setEditingUser(u); setEditUserForm({ displayName: u.displayName || '', phone: u.phone || '' }) }}
                    className="text-xs font-semibold font-quick text-stone-400 hover:text-sage-700 border border-stone-200 hover:border-sage-400 px-3 py-1.5 rounded-lg transition"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => {
                      sessionStorage.setItem('impersonating', JSON.stringify({ uid: u.uid, email: u.email, role: u.role, displayName: u.displayName || u.email }))
                      window.location.href = u.role === 'teacher' ? '/portal/teacher' : u.role === 'admin' ? '/admin' : '/portal/parent'
                    }}
                    className="text-xs font-semibold font-quick text-stone-400 hover:text-sage-700 border border-stone-200 hover:border-sage-400 px-3 py-1.5 rounded-lg transition"
                  >
                    Impersonate
                  </button>
                  <button
                    onClick={() => openDeleteUser(u)}
                    className="text-xs font-semibold font-quick text-rose-400 hover:text-rose-600 border border-rose-200 hover:border-rose-400 px-3 py-1.5 rounded-lg transition"
                  >
                    Remove
                  </button>
                </div>
              </div>
              {u.role === 'parent' && (
                <div className="mt-3 pt-3 border-t border-stone-100">
                  <button
                    onClick={() => toggleParentStudents(u)}
                    className="text-xs font-semibold font-quick text-stone-400 hover:text-sage-700 transition">
                    {expandedParentUid === u.uid ? 'Hide Children ▲' : 'View Children ▼'}
                  </button>
                  {expandedParentUid === u.uid && (
                    <div className="mt-3 space-y-2">
                      {parentStudents.length === 0 ? (
                        <p className="text-xs text-stone-400 font-quick">No registered children.</p>
                      ) : parentStudents.map(s => (
                        <div key={s.id} className="flex items-center gap-3 bg-stone-50 rounded-2xl px-4 py-3 border border-stone-100">
                          <div className="w-8 h-8 rounded-full bg-sage-100 flex items-center justify-center text-xs font-bold text-sage-700 font-quick flex-shrink-0">
                            {s.firstName[0]}{s.lastName[0]}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="font-semibold text-stone-800 font-quick text-sm">{s.firstName} {s.lastName}</div>
                            <div className="text-xs text-stone-400 font-quick">
                              {s.tuitionAmount ? `$${(s.tuitionAmount / 100).toFixed(2)}/mo` : 'No fee set'}
                            </div>
                          </div>
                          <button
                            onClick={() => openEditStudent(s)}
                            className="text-xs font-semibold font-quick text-stone-400 hover:text-sage-700 border border-stone-200 hover:border-sage-400 px-3 py-1.5 rounded-lg transition flex-shrink-0">
                            Edit
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Edit User modal */}
      {editingUser && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[28px] shadow-2xl border border-stone-200 p-8 max-w-sm w-full">
            <h3 className="font-kids text-2xl text-wood-dark mb-1">Edit User</h3>
            <p className="text-xs text-stone-400 font-quick mb-6 truncate">{editingUser.email}</p>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-600 font-quick mb-1">Full Name</label>
                <input
                  value={editUserForm.displayName}
                  onChange={e => setEditUserForm(f => ({ ...f, displayName: e.target.value }))}
                  className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm font-quick"
                  placeholder="Full name"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-600 font-quick mb-1">Phone</label>
                <input
                  value={editUserForm.phone}
                  onChange={e => setEditUserForm(f => ({ ...f, phone: e.target.value }))}
                  className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm font-quick"
                  placeholder="(555) 555-5555"
                  type="tel"
                />
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={saveEditUser}
                disabled={savingUser}
                className="flex-1 bg-wood text-white font-bold font-quick py-2.5 rounded-full shadow hover:brightness-95 transition text-sm disabled:opacity-50"
              >
                {savingUser ? 'Saving…' : 'Save'}
              </button>
              <button
                onClick={() => setEditingUser(null)}
                className="flex-1 border border-stone-200 text-stone-600 font-semibold font-quick py-2.5 rounded-full hover:bg-stone-50 transition text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation modal */}
      {deletingUser && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center px-6">
          <div className="bg-white rounded-[28px] shadow-2xl border border-stone-200 p-8 max-w-sm w-full">
            <div className="text-4xl mb-4 text-center">⚠️</div>
            <h3 className="font-kids text-2xl text-wood-dark mb-2 text-center">Remove User?</h3>
            <p className="text-stone-500 text-sm font-quick mb-4 text-center">
              This will permanently delete <strong>{deletingUser.displayName || deletingUser.email}</strong> and revoke their access.
            </p>
            {deletingUserStudentCount > 0 ? (
              <>
                <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 mb-6">
                  <p className="text-sm font-semibold text-amber-800 font-quick">
                    This parent has {deletingUserStudentCount} registered {deletingUserStudentCount === 1 ? 'child' : 'children'}.
                  </p>
                  <p className="text-xs text-amber-700 font-quick mt-0.5">What would you like to do with their student records?</p>
                </div>
                <div className="space-y-2 mb-3">
                  <button
                    onClick={() => handleDeleteUser(false)}
                    disabled={deletingUserLoading}
                    className="w-full bg-rose-500 text-white font-bold font-quick py-3 rounded-full hover:bg-rose-600 transition disabled:opacity-50 text-sm">
                    {deletingUserLoading ? 'Removing…' : 'Remove user, keep student records'}
                  </button>
                  <button
                    onClick={() => handleDeleteUser(true)}
                    disabled={deletingUserLoading}
                    className="w-full border border-rose-300 text-rose-600 font-bold font-quick py-3 rounded-full hover:bg-rose-50 transition disabled:opacity-50 text-sm">
                    {deletingUserLoading ? 'Removing…' : 'Remove user and all student records'}
                  </button>
                </div>
                <button
                  onClick={() => setDeletingUser(null)}
                  disabled={deletingUserLoading}
                  className="w-full border border-stone-200 text-stone-600 font-bold font-quick py-3 rounded-full hover:bg-stone-50 transition disabled:opacity-50 text-sm">
                  Cancel
                </button>
              </>
            ) : (
              <>
                <p className="text-stone-400 text-xs font-quick mb-6 text-center">This cannot be undone.</p>
                <div className="flex gap-3">
                  <button
                    onClick={() => setDeletingUser(null)}
                    disabled={deletingUserLoading}
                    className="flex-1 border border-stone-200 text-stone-600 font-bold font-quick py-3 rounded-full hover:bg-stone-50 transition disabled:opacity-50">
                    Cancel
                  </button>
                  <button
                    onClick={() => handleDeleteUser(false)}
                    disabled={deletingUserLoading}
                    className="flex-1 bg-rose-500 text-white font-bold font-quick py-3 rounded-full hover:bg-rose-600 transition disabled:opacity-50">
                    {deletingUserLoading ? 'Removing…' : 'Remove'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Invite modal */}
      {inviteOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center px-6">
          <div className="bg-white rounded-[28px] shadow-2xl border border-stone-200 p-8 max-w-sm w-full">
            <h3 className="font-kids text-2xl text-wood-dark mb-6">Invite User</h3>

            {inviteSuccess ? (
              <div className="text-center py-4">
                <div className="text-4xl mb-3">✉️</div>
                <p className="font-semibold text-stone-800 font-quick mb-1">Invitation sent!</p>
                <p className="text-stone-500 text-sm font-quick mb-6">
                  They'll receive an email with a link to set their password.
                </p>
                <button
                  onClick={() => { setInviteOpen(false); setInviteSuccess(false) }}
                  className="w-full bg-wood text-white font-bold font-quick py-3 rounded-full hover:brightness-95 transition"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleInvite} className="space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-stone-700 font-quick mb-1.5">Email</label>
                  <input
                    type="email" required value={inviteEmail}
                    onChange={e => setInviteEmail(e.target.value)}
                    placeholder="teacher@example.com"
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 transition text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-stone-700 font-quick mb-1.5">Display Name</label>
                  <input
                    type="text" value={inviteName}
                    onChange={e => setInviteName(e.target.value)}
                    placeholder="Sister Fatima (optional)"
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 transition text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-stone-700 font-quick mb-1.5">Role</label>
                  <select
                    value={inviteRole}
                    onChange={e => setInviteRole(e.target.value as UserRole)}
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 transition text-sm"
                  >
                    <option value="teacher">Teacher</option>
                    <option value="parent">Parent</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                {inviteError && (
                  <p className="text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">
                    {inviteError}
                  </p>
                )}
                <div className="flex gap-3 pt-2">
                  <button type="submit" disabled={inviting}
                    className="flex-1 bg-wood text-white font-bold font-quick py-3 rounded-full hover:brightness-95 transition disabled:opacity-60">
                    {inviting ? 'Sending…' : 'Send Invite'}
                  </button>
                  <button type="button" onClick={() => setInviteOpen(false)}
                    className="flex-1 border border-stone-200 text-stone-600 font-quick font-semibold py-3 rounded-full hover:bg-stone-50 transition">
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Edit student modal */}
      {studentFormOpen && editingStudentId && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center px-6">
          <div className="bg-white rounded-[28px] shadow-2xl border border-stone-200 p-8 max-w-sm w-full">
            <h3 className="font-kids text-2xl text-wood-dark mb-6">Edit Student</h3>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-600 font-quick mb-1">First Name</label>
                  <input value={studentForm.firstName} onChange={e => setStudentForm(f => ({ ...f, firstName: e.target.value }))} required
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-600 font-quick mb-1">Last Name</label>
                  <input value={studentForm.lastName} onChange={e => setStudentForm(f => ({ ...f, lastName: e.target.value }))} required
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-600 font-quick mb-1">Monthly Fee ($/mo)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 text-sm font-quick">$</span>
                  <input
                    type="number" min="0" step="0.01"
                    value={studentForm.tuitionAmount ? studentForm.tuitionAmount / 100 : ''}
                    onChange={e => setStudentForm(f => ({ ...f, tuitionAmount: e.target.value ? Math.round(parseFloat(e.target.value) * 100) : 0 }))}
                    placeholder="0.00"
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50 pl-7 pr-3 py-2.5 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-600 font-quick mb-1">Notes (optional)</label>
                <textarea value={studentForm.notes} onChange={e => setStudentForm(f => ({ ...f, notes: e.target.value }))} rows={2}
                  className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm resize-none" />
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={saveStudent} disabled={savingStudent || !studentForm.firstName.trim() || !studentForm.lastName.trim()}
                className="flex-1 bg-wood text-white font-bold font-quick py-3 rounded-full hover:brightness-95 transition disabled:opacity-60">
                {savingStudent ? 'Saving…' : 'Save'}
              </button>
              <button onClick={() => { setStudentFormOpen(false); setEditingStudentId(null) }}
                className="flex-1 border border-stone-200 text-stone-600 font-quick font-semibold py-3 rounded-full hover:bg-stone-50 transition">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Classes Tab ───────────────────────────────────────────────────────────────

const EMPTY_CLASS: Omit<AcademyClass, 'id' | 'createdAt'> = {
  name: '', description: '', teacherUid: '', teacherName: '', teacherUids: [], teacherNames: [], schedule: '', tuitionAmount: 0, nextReportDeadline: '',
}

function ClassesTab() {
  const [classes, setClasses] = useState<AcademyClass[]>([])
  const [teachers, setTeachers] = useState<UserRecord[]>([])
  const [parentMap, setParentMap] = useState<Record<string, UserRecord>>({})
  const [students, setStudents] = useState<Student[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedClass, setSelectedClass] = useState<AcademyClass | null>(null)
  const [classTab, setClassTab] = useState<'students' | 'info'>('students')

  // Class form
  const [classFormOpen, setClassFormOpen] = useState(false)
  const [classForm, setClassForm] = useState<Omit<AcademyClass, 'id' | 'createdAt'>>(EMPTY_CLASS)
  const [editingClassId, setEditingClassId] = useState<string | null>(null)
  const [savingClass, setSavingClass] = useState(false)

  // Student picker (add to class)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerStudents, setPickerStudents] = useState<Student[]>([])
  const [pickerSearch, setPickerSearch] = useState('')
  const [pickerLoading, setPickerLoading] = useState(false)
  const [addingStudent, setAddingStudent] = useState<string | null>(null)

  // Student detail modal
  const [viewingStudent, setViewingStudent] = useState<Student | null>(null)

  // Delete confirm
  const [deletingClass, setDeletingClass] = useState<AcademyClass | null>(null)
  const [deletingStudent, setDeletingStudent] = useState<Student | null>(null)

  async function load() {
    setLoading(true)
    const [classSnap, teacherSnap] = await Promise.all([
      getDocs(query(collection(db, 'classes'), orderBy('createdAt', 'desc'))),
      getDocs(collection(db, 'users')),
    ])
    setClasses(classSnap.docs.map(d => ({ id: d.id, ...d.data() } as AcademyClass)))
    const allUsers = teacherSnap.docs.map(d => ({ uid: d.id, ...d.data() } as UserRecord))
    setTeachers(allUsers.filter(u => u.role === 'teacher' || u.role === 'admin'))
    setParentMap(Object.fromEntries(allUsers.filter(u => u.email).map(u => [u.email, u])))
    setLoading(false)
  }

  async function loadStudents(classId: string) {
    const snap = await getDocs(
      query(collection(db, 'students'), where('classIds', 'array-contains', classId))
    )
    setStudents(snap.docs.map(d => ({ id: d.id, ...d.data() } as Student)))
  }

  useEffect(() => { load() }, [])
  useEffect(() => { if (selectedClass) loadStudents(selectedClass.id) }, [selectedClass])

  async function saveClass() {
    setSavingClass(true)
    const id = editingClassId ?? uid()
    await setDoc(doc(db, 'classes', id), {
      ...classForm,
      createdAt: new Date().toISOString(),
    })
    await load()
    setClassFormOpen(false)
    setEditingClassId(null)
    setClassForm(EMPTY_CLASS)
    setSavingClass(false)
  }

  async function deleteClass(cls: AcademyClass) {
    await deleteDoc(doc(db, 'classes', cls.id))
    await load()
    setDeletingClass(null)
    if (selectedClass?.id === cls.id) setSelectedClass(null)
  }

  async function removeStudentFromClass(student: Student) {
    if (!selectedClass) return
    const updatedIds = student.classIds.filter(id => id !== selectedClass.id)
    await setDoc(doc(db, 'students', student.id), { ...student, classIds: updatedIds })
    await loadStudents(selectedClass.id)
    setDeletingStudent(null)
  }

  function openEditClass(cls: AcademyClass) {
    const existingUids = cls.teacherUids?.length ? cls.teacherUids : (cls.teacherUid ? [cls.teacherUid] : [])
    const existingNames = cls.teacherNames?.length ? cls.teacherNames : (cls.teacherName ? [cls.teacherName] : [])
    setClassForm({ name: cls.name, description: cls.description ?? '', teacherUid: existingUids[0] ?? '', teacherName: existingNames[0] ?? '', teacherUids: existingUids, teacherNames: existingNames, schedule: cls.schedule ?? '', tuitionAmount: cls.tuitionAmount ?? 0, nextReportDeadline: cls.nextReportDeadline ?? '' })
    setEditingClassId(cls.id)
    setClassFormOpen(true)
  }

  async function openStudentPicker() {
    if (!selectedClass) return
    setPickerOpen(true)
    setPickerSearch('')
    setPickerLoading(true)
    const snap = await getDocs(collection(db, 'students'))
    const all = snap.docs.map(d => ({ id: d.id, ...d.data() } as Student))
    // Exclude students already in this class
    setPickerStudents(all.filter(s => !s.classIds.includes(selectedClass.id)))
    setPickerLoading(false)
  }

  async function addStudentToClass(student: Student) {
    if (!selectedClass) return
    setAddingStudent(student.id)
    const updatedIds = [...student.classIds, selectedClass.id]
    const updatedStudent = {
      ...student,
      classIds: updatedIds,
      tuitionAmount: student.tuitionAmount || selectedClass.tuitionAmount || 0,
    }
    await setDoc(doc(db, 'students', student.id), updatedStudent)
    await loadStudents(selectedClass.id)
    setPickerStudents(prev => prev.filter(s => s.id !== student.id))
    setAddingStudent(null)
  }

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" />
      </div>
    )
  }

  // Class detail view
  if (selectedClass) {
    return (
      <div>
        <button onClick={() => setSelectedClass(null)}
          className="text-sm font-quick font-semibold text-stone-500 hover:text-sage-700 transition mb-6">
          ← Back to classes
        </button>
        <div className="flex items-start justify-between mb-6">
          <div>
            <h2 className="font-kids text-3xl text-wood-dark">{selectedClass.name}</h2>
            {(selectedClass.teacherNames?.length || selectedClass.teacherName) && (
              <p className="text-stone-500 text-sm font-quick mt-1">Teacher: {selectedClass.teacherNames?.join(', ') || selectedClass.teacherName}</p>
            )}
            {selectedClass.schedule && (
              <p className="text-stone-400 text-sm font-quick">{selectedClass.schedule}</p>
            )}
          </div>
          <button onClick={() => openEditClass(selectedClass)}
            className="text-sm font-quick font-semibold text-stone-500 hover:text-sage-700 transition cursor-pointer">
            Edit
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="flex gap-1 border-b border-stone-200 mb-6">
          {(['students', 'info'] as const).map(t => (
            <button key={t} onClick={() => setClassTab(t)}
              className={`px-4 py-2 text-sm font-semibold font-quick border-b-2 -mb-px transition capitalize ${
                classTab === t ? 'border-sage-600 text-sage-700' : 'border-transparent text-stone-400 hover:text-stone-600'
              }`}>
              {t === 'students' ? `Students (${students.length})` : 'Info'}
            </button>
          ))}
        </div>

        {classTab === 'students' && (
          <div>
            <div className="flex justify-end mb-4">
              <button onClick={openStudentPicker}
                className="bg-wood text-white font-bold font-quick px-5 py-2.5 rounded-full shadow-md hover:brightness-95 transition text-sm">
                + Add Student
              </button>
            </div>
            {students.length === 0 ? (
              <div className="bg-white rounded-[28px] border border-stone-200/70 p-10 text-center text-stone-400 font-quick">
                No students enrolled yet.
              </div>
            ) : (
              <div className="space-y-2">
                {students.map(s => (
                  <div key={s.id} className="bg-white rounded-2xl border border-stone-200/70 px-5 py-4 flex items-center gap-4 cursor-pointer hover:border-sage-300 hover:bg-sage-50/30 transition" onClick={() => setViewingStudent(s)}>
                    <div className="w-9 h-9 rounded-full bg-sage-100 flex items-center justify-center font-bold text-sage-700 font-quick text-sm flex-shrink-0">
                      {s.firstName[0]}{s.lastName[0]}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-stone-800 font-quick text-sm truncate">{s.firstName} {s.lastName}</div>
                      <div className="text-xs text-stone-400 font-quick truncate">{s.parentEmail}</div>
                      <div className="text-xs font-quick mt-0.5">
                        {s.tuitionAmount ? <span className="text-sage-700 font-semibold">${(s.tuitionAmount / 100).toFixed(2)}/mo</span> : <span className="text-stone-300">No fee set</span>}
                      </div>
                    </div>
                    <div className="flex gap-3 text-xs font-quick font-semibold flex-shrink-0">
                      <button onClick={e => { e.stopPropagation(); setDeletingStudent(s) }} className="text-stone-400 hover:text-rose-600 transition cursor-pointer">Remove</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {classTab === 'info' && (
          <div className="bg-white rounded-[28px] border border-stone-200/70 p-8 space-y-3">
            {selectedClass.description && (
              <p className="text-stone-600 text-sm leading-relaxed">{selectedClass.description}</p>
            )}
            <p className="text-stone-500 text-sm font-quick"><span className="font-semibold">Teacher:</span> {selectedClass.teacherNames?.join(', ') || selectedClass.teacherName || '—'}</p>
            <p className="text-stone-500 text-sm font-quick"><span className="font-semibold">Schedule:</span> {selectedClass.schedule || '—'}</p>
          </div>
        )}

        {/* Student picker modal */}
        {pickerOpen && (
          <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center px-6">
            <div className="bg-white rounded-[28px] shadow-2xl border border-stone-200 p-8 max-w-md w-full">
              <div className="flex items-center justify-between mb-5">
                <h3 className="font-kids text-2xl text-wood-dark">Add Student</h3>
                <button onClick={() => setPickerOpen(false)} className="text-stone-400 hover:text-stone-600 text-xl leading-none">✕</button>
              </div>
              <input
                type="text"
                placeholder="Search by name…"
                value={pickerSearch}
                onChange={e => setPickerSearch(e.target.value)}
                className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-sm text-stone-800 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-sage-400 mb-4"
              />
              {pickerLoading ? (
                <div className="flex justify-center py-8">
                  <div className="w-7 h-7 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" />
                </div>
              ) : pickerStudents.length === 0 ? (
                <div className="text-center text-stone-400 font-quick text-sm py-8">
                  No registered students available to add.
                </div>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {pickerStudents
                    .filter(s => {
                      const q = pickerSearch.toLowerCase()
                      return !q || `${s.firstName} ${s.lastName}`.toLowerCase().includes(q) || (s.parentName ?? '').toLowerCase().includes(q)
                    })
                    .map(s => (
                      <div key={s.id} className="flex items-center gap-3 bg-stone-50 rounded-2xl px-4 py-3 border border-stone-100">
                        <div className="w-9 h-9 rounded-full bg-sage-100 flex items-center justify-center font-bold text-sage-700 font-quick text-sm flex-shrink-0">
                          {s.firstName[0]}{s.lastName[0]}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-stone-800 font-quick text-sm">{s.firstName} {s.lastName}</div>
                          {s.parentName && <div className="text-xs text-stone-400 font-quick">{s.parentName}</div>}
                        </div>
                        <button
                          onClick={() => addStudentToClass(s)}
                          disabled={addingStudent === s.id}
                          className="bg-sage-600 text-white font-bold font-quick px-4 py-1.5 rounded-full text-xs hover:brightness-95 transition disabled:opacity-60 flex-shrink-0">
                          {addingStudent === s.id ? '…' : 'Add'}
                        </button>
                      </div>
                    ))
                  }
                </div>
              )}
            </div>
          </div>
        )}

        {/* Student detail modal */}
        {viewingStudent && (() => {
          const s = viewingStudent
          const parent = s.parentEmail ? parentMap[s.parentEmail] : null
          const name = parent?.displayName || s.parentName
          const phone = parent?.phone || s.parentPhone
          return (
            <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setViewingStudent(null)}>
              <div className="bg-white rounded-[28px] shadow-2xl border border-stone-200 p-8 max-w-sm w-full" onClick={e => e.stopPropagation()}>
                <div className="flex items-center gap-4 mb-6">
                  <div className="w-12 h-12 rounded-full bg-sage-100 flex items-center justify-center font-bold text-sage-700 font-quick text-lg flex-shrink-0">
                    {s.firstName[0]}{s.lastName[0]}
                  </div>
                  <div>
                    <h3 className="font-kids text-xl text-wood-dark">{s.firstName} {s.lastName}</h3>
                    <p className="text-xs text-stone-400 font-quick">Student</p>
                  </div>
                </div>
                <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm">
                  <div className="text-stone-400 font-quick text-xs font-semibold uppercase tracking-wide pt-0.5">Fee</div>
                  <div className="font-quick">
                    {s.tuitionAmount ? <span className="text-sage-700 font-semibold">${(s.tuitionAmount / 100).toFixed(2)}/mo</span> : <span className="text-stone-300 text-xs">No fee set</span>}
                  </div>
                  {name && <>
                    <div className="text-stone-400 font-quick text-xs font-semibold uppercase tracking-wide pt-0.5">Parent</div>
                    <div className="text-stone-700 font-quick">{name}</div>
                  </>}
                  {s.parentEmail && <>
                    <div className="text-stone-400 font-quick text-xs font-semibold uppercase tracking-wide pt-0.5">Email</div>
                    <div className="text-stone-700 font-quick break-all">{s.parentEmail}</div>
                  </>}
                  {phone && <>
                    <div className="text-stone-400 font-quick text-xs font-semibold uppercase tracking-wide pt-0.5">Phone</div>
                    <div className="text-stone-700 font-quick">{phone}</div>
                  </>}
                </div>
                <div className="flex gap-3 mt-6">
                  <button
                    onClick={() => { setDeletingStudent(s); setViewingStudent(null) }}
                    className="flex-1 border border-rose-200 text-rose-500 font-semibold font-quick py-2.5 rounded-full hover:bg-rose-50 transition text-sm"
                  >
                    Remove
                  </button>
                  <button
                    onClick={() => setViewingStudent(null)}
                    className="flex-1 border border-stone-200 text-stone-600 font-semibold font-quick py-2.5 rounded-full hover:bg-stone-50 transition text-sm"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )
        })()}

        {/* Remove student confirm */}
        {deletingStudent && (
          <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center px-6">
            <div className="bg-white rounded-[28px] shadow-2xl border border-stone-200 p-8 max-w-sm w-full text-center">
              <div className="text-4xl mb-4">⚠️</div>
              <h3 className="font-kids text-2xl text-wood-dark mb-2">Remove student?</h3>
              <p className="text-stone-500 text-sm mb-6">
                <strong>{deletingStudent.firstName} {deletingStudent.lastName}</strong> will be removed from this class.
              </p>
              <div className="flex gap-3">
                <button onClick={() => removeStudentFromClass(deletingStudent)}
                  className="flex-1 bg-rose-600 text-white font-bold font-quick py-3 rounded-full hover:brightness-95 transition">Remove</button>
                <button onClick={() => setDeletingStudent(null)}
                  className="flex-1 border border-stone-200 text-stone-600 font-quick font-semibold py-3 rounded-full hover:bg-stone-50 transition">Cancel</button>
              </div>
            </div>
          </div>
        )}

        {/* Edit class modal (re-used) */}
        {classFormOpen && (
          <ClassFormModal
            form={classForm} teachers={teachers} saving={savingClass}
            onChange={setClassForm} onSave={saveClass}
            onCancel={() => { setClassFormOpen(false); setEditingClassId(null); setClassForm(EMPTY_CLASS) }}
          />
        )}
      </div>
    )
  }

  // Classes list view
  return (
    <div>
      <div className="flex items-center justify-between mb-8">
        <div>
          <h2 className="font-kids text-3xl text-wood-dark">Classes</h2>
          <p className="text-stone-500 text-sm font-quick mt-1">Manage classes and student enrollment.</p>
        </div>
        <button
          onClick={() => { setClassForm(EMPTY_CLASS); setEditingClassId(null); setClassFormOpen(true) }}
          className="bg-wood text-white font-bold font-quick px-5 py-2.5 rounded-full shadow-md hover:brightness-95 transition text-sm">
          + New Class
        </button>
      </div>

      {classes.length === 0 ? (
        <div className="bg-white rounded-[28px] border border-stone-200/70 p-10 text-center text-stone-400 font-quick">
          No classes yet. Create your first class to get started.
        </div>
      ) : (
        <div className="space-y-3">
          {classes.map(cls => (
            <div key={cls.id} className="bg-white rounded-2xl border border-stone-200/70 px-5 py-4">
              <div className="flex items-center gap-3 cursor-pointer" onClick={() => setSelectedClass(cls)}>
                <div className="w-9 h-9 rounded-full bg-sage-100 flex items-center justify-center text-lg flex-shrink-0">📚</div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-stone-800 font-quick truncate">{cls.name}</div>
                  <div className="text-xs text-stone-400 font-quick truncate">
                    {cls.teacherNames?.join(', ') || cls.teacherName || 'No teacher assigned'}{cls.schedule ? ` · ${cls.schedule}` : ''}
                  </div>
                </div>
              </div>
              <div className="flex gap-4 text-xs font-quick font-semibold mt-3 pt-3 border-t border-stone-100">
                <button onClick={() => setSelectedClass(cls)} className="text-stone-400 hover:text-sage-700 transition">View</button>
                <button onClick={() => openEditClass(cls)} className="text-stone-400 hover:text-sage-700 transition">Edit</button>
                <button onClick={() => setDeletingClass(cls)} className="text-stone-400 hover:text-rose-600 transition">Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {classFormOpen && (
        <ClassFormModal
          form={classForm} teachers={teachers} saving={savingClass}
          onChange={setClassForm} onSave={saveClass}
          onCancel={() => { setClassFormOpen(false); setEditingClassId(null); setClassForm(EMPTY_CLASS) }}
        />
      )}

      {deletingClass && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center px-6">
          <div className="bg-white rounded-[28px] shadow-2xl border border-stone-200 p-8 max-w-sm w-full text-center">
            <div className="text-4xl mb-4">⚠️</div>
            <h3 className="font-kids text-2xl text-wood-dark mb-2">Delete class?</h3>
            <p className="text-stone-500 text-sm mb-6">
              "<strong>{deletingClass.name}</strong>" will be permanently deleted. Students won't be deleted but will be unenrolled.
            </p>
            <div className="flex gap-3">
              <button onClick={() => deleteClass(deletingClass)}
                className="flex-1 bg-rose-600 text-white font-bold font-quick py-3 rounded-full hover:brightness-95 transition">Delete</button>
              <button onClick={() => setDeletingClass(null)}
                className="flex-1 border border-stone-200 text-stone-600 font-quick font-semibold py-3 rounded-full hover:bg-stone-50 transition">Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function ClassFormModal({
  form, teachers, saving, onChange, onSave, onCancel,
}: {
  form: Omit<AcademyClass, 'id' | 'createdAt'>
  teachers: UserRecord[]
  saving: boolean
  onChange: (f: Omit<AcademyClass, 'id' | 'createdAt'>) => void
  onSave: () => void
  onCancel: () => void
}) {
  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center px-6">
      <div className="bg-white rounded-[28px] shadow-2xl border border-stone-200 p-8 max-w-sm w-full">
        <h3 className="font-kids text-2xl text-wood-dark mb-6">
          {form.name ? 'Edit Class' : 'New Class'}
        </h3>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-stone-600 font-quick mb-1">Class Name</label>
            <input value={form.name} onChange={e => onChange({ ...form, name: e.target.value })} required
              placeholder="e.g. Quran for Beginners"
              className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 font-quick mb-1">Teachers</label>
            <div className="rounded-2xl border border-stone-200 bg-stone-50 divide-y divide-stone-100 overflow-hidden">
              {teachers.length === 0 && (
                <p className="px-4 py-3 text-xs text-stone-400 font-quick">No teachers found.</p>
              )}
              {teachers.map(t => {
                const checked = (form.teacherUids ?? []).includes(t.uid)
                return (
                  <label key={t.uid} className="flex items-center gap-3 px-4 py-2.5 cursor-pointer hover:bg-stone-100 transition">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const uids = form.teacherUids ?? []
                        const names = form.teacherNames ?? []
                        const newUids = checked ? uids.filter(u => u !== t.uid) : [...uids, t.uid]
                        const newNames = checked ? names.filter(n => n !== (t.displayName || t.email)) : [...names, t.displayName || t.email || '']
                        onChange({
                          ...form,
                          teacherUids: newUids,
                          teacherNames: newNames,
                          teacherUid: newUids[0] ?? '',
                          teacherName: newNames[0] ?? '',
                        })
                      }}
                      className="rounded accent-sage-600"
                    />
                    <span className="text-sm font-quick text-stone-700">{t.displayName || t.email}</span>
                  </label>
                )
              })}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 font-quick mb-1">Schedule</label>
            <input value={form.schedule} onChange={e => onChange({ ...form, schedule: e.target.value })}
              placeholder="e.g. Saturdays 10am–12pm"
              className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 font-quick mb-1">Description</label>
            <textarea value={form.description} onChange={e => onChange({ ...form, description: e.target.value })} rows={2}
              className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm resize-none" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 font-quick mb-1">Current Year Default Fee ($/mo)</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-stone-400 text-sm font-quick">$</span>
              <input
                type="number" min="0" step="0.01"
                value={form.tuitionAmount ? form.tuitionAmount / 100 : ''}
                onChange={e => onChange({ ...form, tuitionAmount: e.target.value ? Math.round(parseFloat(e.target.value) * 100) : 0 })}
                placeholder="0.00"
                className="w-full rounded-2xl border border-stone-200 bg-stone-50 pl-8 pr-4 py-3 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-600 font-quick mb-1">Progress Report Deadline</label>
            <input
              type="date"
              value={form.nextReportDeadline ?? ''}
              onChange={e => onChange({ ...form, nextReportDeadline: e.target.value })}
              className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm"
            />
          </div>
        </div>
        <div className="flex gap-3 mt-6">
          <button onClick={onSave} disabled={saving || !form.name.trim()}
            className="flex-1 bg-wood text-white font-bold font-quick py-3 rounded-full hover:brightness-95 transition disabled:opacity-60">
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button onClick={onCancel}
            className="flex-1 border border-stone-200 text-stone-600 font-quick font-semibold py-3 rounded-full hover:bg-stone-50 transition">
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Registrations Tab ─────────────────────────────────────────────────────────

function RegistrationsTab() {
  const [registrations, setRegistrations] = useState<Registration[]>([])
  const [childRequests, setChildRequests] = useState<ChildRequest[]>([])
  const [classes, setClasses] = useState<AcademyClass[]>([])
  const [loading, setLoading] = useState(true)
  const [modalReg, setModalReg] = useState<Registration | null>(null)
  const [modalCr, setModalCr] = useState<ChildRequest | null>(null)
  // classAssignments[regId][childIndex] = classIds[]
  const [assignments, setAssignments] = useState<Record<string, Record<number, string[]>>>({})
  const [crAssignments, setCrAssignments] = useState<Record<string, string[]>>({})
  const [rejectTarget, setRejectTarget] = useState<Registration | null>(null)
  const [rejectCrTarget, setRejectCrTarget] = useState<ChildRequest | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [processing, setProcessing] = useState<string | null>(null)
  const [deletingReg, setDeletingReg] = useState<string | null>(null) // id being deleted

  const approveRegistrationFn = httpsCallable(functions, 'approveRegistration')
  const rejectRegistrationFn = httpsCallable(functions, 'rejectRegistration')

  async function load() {
    setLoading(true)
    const [regSnap, crSnap, clsSnap] = await Promise.all([
      getDocs(query(collection(db, 'registrations'), orderBy('submittedAt', 'desc'))),
      getDocs(query(collection(db, 'childRequests'), orderBy('submittedAt', 'desc'))),
      getDocs(query(collection(db, 'classes'), orderBy('createdAt', 'asc'))),
    ])
    setRegistrations(regSnap.docs.map(d => ({ id: d.id, ...d.data() } as Registration)))
    setChildRequests(crSnap.docs.map(d => ({ id: d.id, ...d.data() } as ChildRequest)))
    setClasses(clsSnap.docs.map(d => ({ id: d.id, ...d.data() } as AcademyClass)))
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  function toggleAssignment(regId: string, childIndex: number, classId: string) {
    setAssignments(prev => {
      const regMap = prev[regId] ?? {}
      const current = regMap[childIndex] ?? []
      const updated = current.includes(classId)
        ? current.filter(id => id !== classId)
        : [...current, classId]
      return { ...prev, [regId]: { ...regMap, [childIndex]: updated } }
    })
  }

  async function handleDeleteReg(id: string) {
    setDeletingReg(id)
    try {
      await deleteDoc(doc(db, 'registrations', id))
      setRegistrations(prev => prev.filter(r => r.id !== id))
      setModalReg(null)
    } finally {
      setDeletingReg(null)
    }
  }

  async function handleDeleteChildRequest(id: string) {
    setDeletingReg(id)
    try {
      await deleteDoc(doc(db, 'childRequests', id))
      setChildRequests(prev => prev.filter(r => r.id !== id))
      setModalCr(null)
    } finally {
      setDeletingReg(null)
    }
  }

  async function handleApprove(reg: Registration) {
    setProcessing(reg.id)
    const regAssignments = assignments[reg.id] ?? {}
    const classAssignments = reg.children.map((_, i) => ({
      childIndex: i,
      classIds: regAssignments[i] ?? [],
    }))
    try {
      await approveRegistrationFn({ registrationId: reg.id, classAssignments })
      await load()
      setModalReg(null); setModalCr(null)
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to approve.')
    } finally { setProcessing(null) }
  }

  async function handleReject() {
    if (!rejectTarget) return
    setProcessing(rejectTarget.id)
    try {
      await rejectRegistrationFn({ registrationId: rejectTarget.id, reason: rejectReason.trim() })
      await load()
      setRejectTarget(null)
      setRejectReason('')
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to reject.')
    } finally { setProcessing(null) }
  }

  async function handleApproveChildRequest(cr: ChildRequest) {
    setProcessing(cr.id)
    try {
      const classIds = crAssignments[cr.id] ?? []
      const studentId = Math.random().toString(36).slice(2)
      await setDoc(doc(db, 'students', studentId), {
        firstName: cr.child.firstName,
        lastName: cr.child.lastName,
        dateOfBirth: cr.child.dateOfBirth ?? null,
        grade: cr.child.grade ?? null,
        classIds,
        parentName: cr.parentName,
        parentEmail: cr.parentEmail,
        parentPhone: '',
        notes: '',
        createdAt: new Date().toISOString(),
      })
      await updateDoc(doc(db, 'childRequests', cr.id), {
        status: 'approved',
        classIds,
        reviewedAt: new Date().toISOString(),
      })
      await load()
      setModalReg(null); setModalCr(null)
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to approve.')
    } finally { setProcessing(null) }
  }

  async function handleRejectChildRequest() {
    if (!rejectCrTarget) return
    setProcessing(rejectCrTarget.id)
    try {
      await updateDoc(doc(db, 'childRequests', rejectCrTarget.id), {
        status: 'rejected',
        rejectReason: rejectReason.trim(),
        reviewedAt: new Date().toISOString(),
      })
      await load()
      setRejectCrTarget(null)
      setRejectReason('')
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to reject.')
    } finally { setProcessing(null) }
  }

  const pending = registrations.filter(r => r.status === 'pending')
  const reviewed = registrations.filter(r => r.status !== 'pending')
  const pendingCr = childRequests.filter(r => r.status === 'pending')
  const reviewedCr = childRequests.filter(r => r.status !== 'pending')

  const statusColor = (s: Registration['status']) =>
    s === 'approved' ? 'bg-sage-100 text-sage-700 border-sage-200' :
    s === 'rejected' ? 'bg-rose-100 text-rose-600 border-rose-200' :
    'bg-amber-100 text-amber-700 border-amber-200'

  function RegistrationCard({ reg }: { reg: Registration }) {
    return (
      <div className="bg-white rounded-2xl border border-stone-200/70 px-5 py-4 flex items-center gap-4 cursor-pointer hover:bg-stone-50 transition"
        onClick={() => setModalReg(reg)}>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-stone-800 font-quick">{reg.parentName}</div>
          <div className="text-xs text-stone-400 font-quick">
            <div className="truncate">{reg.email}</div>
            <div>{reg.children.length} {reg.children.length === 1 ? 'child' : 'children'} · {new Date(reg.submittedAt).toLocaleDateString()}</div>
          </div>
        </div>
        <span className={`text-xs font-bold font-quick border px-2.5 py-1 rounded-full capitalize flex-shrink-0 ${statusColor(reg.status)}`}>
          {reg.status}
        </span>
        <span className="text-stone-300 flex-shrink-0">›</span>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div>
      <div className="mb-8">
        <h2 className="font-kids text-3xl text-wood-dark">Registrations</h2>
        <p className="text-stone-500 text-sm font-quick mt-1">Review and approve new family registrations and child requests.</p>
      </div>

      {/* Child registration requests */}
      {(pendingCr.length > 0 || reviewedCr.length > 0) && (
        <div className="mb-10">
          <p className="text-xs font-bold font-quick text-stone-500 uppercase tracking-wider mb-3">Child Registration Requests</p>
          <div className="space-y-3">
            {[...pendingCr, ...reviewedCr].map(cr => {
              const crStatusColor = cr.status === 'approved'
                ? 'bg-sage-100 text-sage-700 border-sage-200'
                : cr.status === 'rejected'
                ? 'bg-rose-100 text-rose-600 border-rose-200'
                : 'bg-amber-100 text-amber-700 border-amber-200'
              return (
                <div key={cr.id} className="bg-white rounded-2xl border border-stone-200/70 px-5 py-4 flex items-center gap-4 cursor-pointer hover:bg-stone-50 transition"
                  onClick={() => setModalCr(cr)}>
                  <div className="w-9 h-9 rounded-full bg-sage-100 flex items-center justify-center text-xs font-bold text-sage-700 font-quick flex-shrink-0">
                    {cr.child.firstName[0]}{cr.child.lastName[0]}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-stone-800 font-quick">{cr.child.firstName} {cr.child.lastName}</div>
                    <div className="text-xs text-stone-400 font-quick">
                      <div className="truncate">Requested by {cr.parentName}</div>
                      <div>{new Date(cr.submittedAt).toLocaleDateString()}</div>
                    </div>
                  </div>
                  <span className={`text-xs font-bold font-quick border px-2.5 py-1 rounded-full capitalize flex-shrink-0 ${crStatusColor}`}>{cr.status}</span>
                  <span className="text-stone-300 flex-shrink-0">›</span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Family registrations */}
      {pending.length === 0 && reviewed.length === 0 && pendingCr.length === 0 && reviewedCr.length === 0 ? (
        <div className="bg-white rounded-[28px] border border-stone-200/70 p-10 text-center text-stone-400 font-quick">
          No registrations yet.
        </div>
      ) : (pending.length > 0 || reviewed.length > 0) && (
        <div className="space-y-8">
          <p className="text-xs font-bold font-quick text-stone-500 uppercase tracking-wider">Family Registrations</p>
          {pending.length > 0 && (
            <div>
              <p className="text-xs font-bold font-quick text-amber-600 uppercase tracking-wider mb-3">
                Pending ({pending.length})
              </p>
              <div className="space-y-3">
                {pending.map(reg => <RegistrationCard key={reg.id} reg={reg} />)}
              </div>
            </div>
          )}
          {reviewed.length > 0 && (
            <div>
              <p className="text-xs font-bold font-quick text-stone-400 uppercase tracking-wider mb-3">
                Reviewed ({reviewed.length})
              </p>
              <div className="space-y-3">
                {reviewed.map(reg => <RegistrationCard key={reg.id} reg={reg} />)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Family registration detail modal */}
      {modalReg && (() => {
        const reg = modalReg
        const regAssignments = assignments[reg.id] ?? {}
        return (
          <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-[28px] shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col">
              <div className="px-6 py-5 border-b border-stone-100 flex items-center justify-between flex-shrink-0">
                <div>
                  <h3 className="font-kids text-xl text-wood-dark">{reg.parentName}</h3>
                  <span className={`text-xs font-bold font-quick border px-2.5 py-0.5 rounded-full capitalize ${statusColor(reg.status)}`}>{reg.status}</span>
                </div>
                <button onClick={() => setModalReg(null)} className="text-stone-400 hover:text-stone-600 text-xl leading-none">✕</button>
              </div>
              <div className="overflow-y-auto px-6 py-5 space-y-5">
                {/* Contact info */}
                <div className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                  <div className="text-stone-400 font-quick">Phone</div>
                  <div className="text-stone-700 font-quick">{reg.phone || '—'}</div>
                  <div className="text-stone-400 font-quick">Email</div>
                  <div className="text-stone-700 font-quick break-all">{reg.email}</div>
                </div>
                {/* Children */}
                <div className="space-y-3">
                  <p className="text-xs font-bold font-quick text-stone-400 uppercase tracking-wider">Children</p>
                  {reg.children.map((child, i) => (
                    <div key={i} className="border border-stone-100 rounded-2xl p-4">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="w-8 h-8 rounded-full bg-sage-100 flex items-center justify-center text-xs font-bold text-sage-700 font-quick flex-shrink-0">
                          {child.firstName[0]}{child.lastName[0]}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-stone-800 font-quick text-sm">{child.firstName} {child.lastName}</div>
                          <div className="text-xs text-stone-400 font-quick">{[child.grade, child.dateOfBirth].filter(Boolean).join(' · ') || 'No additional info'}</div>
                        </div>
                      </div>
                      {(reg.status === 'pending' || reg.status === 'rejected') && classes.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold font-quick text-stone-500 mb-2">Assign to class(es):</p>
                          <div className="flex flex-wrap gap-2">
                            {classes.map(cls => {
                              const selected = (regAssignments[i] ?? []).includes(cls.id)
                              return (
                                <button key={cls.id} type="button"
                                  onClick={() => toggleAssignment(reg.id, i, cls.id)}
                                  className={`text-xs font-quick font-semibold border px-3 py-1.5 rounded-full transition ${selected ? 'bg-sage-600 text-white border-sage-600' : 'border-stone-200 text-stone-500 hover:border-sage-300'}`}>
                                  {cls.name}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}
                      {reg.status === 'approved' && (
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-xs text-stone-400 font-quick italic">Review completed — edit assignments in Classes tab.</p>
                          <button
                            onClick={() => handleDeleteReg(reg.id)}
                            disabled={deletingReg === reg.id}
                            className="flex-shrink-0 text-xs font-semibold font-quick text-rose-400 hover:text-rose-600 border border-rose-200 hover:border-rose-400 px-3 py-1.5 rounded-lg transition disabled:opacity-50"
                          >
                            {deletingReg === reg.id ? 'Deleting…' : 'Delete Record'}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {/* Reject reason */}
                {reg.status === 'rejected' && reg.rejectReason && (
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-3">
                    <p className="text-xs font-bold font-quick text-rose-400 mb-1">Rejection reason</p>
                    <p className="text-xs text-rose-700 font-quick">{reg.rejectReason}</p>
                  </div>
                )}
                {/* Actions */}
                {(reg.status === 'pending' || reg.status === 'rejected') && (
                  <div className="flex gap-3 pb-2">
                    <button onClick={() => handleApprove(reg)} disabled={processing === reg.id}
                      className="flex-1 bg-sage-600 text-white font-bold font-quick py-2.5 rounded-full hover:brightness-95 transition disabled:opacity-60 text-sm">
                      {processing === reg.id ? 'Approving…' : 'Approve'}
                    </button>
                    {reg.status === 'pending' && (
                      <button onClick={() => { setRejectTarget(reg); setRejectReason('') }} disabled={processing === reg.id}
                        className="flex-1 border border-rose-200 text-rose-600 font-quick font-semibold py-2.5 rounded-full hover:bg-rose-50 transition disabled:opacity-60 text-sm">
                        Reject
                      </button>
                    )}
                    {reg.status === 'rejected' && (
                      <button onClick={() => handleDeleteReg(reg.id)} disabled={deletingReg === reg.id}
                        className="flex-1 border border-rose-200 text-rose-600 font-quick font-semibold py-2.5 rounded-full hover:bg-rose-50 transition disabled:opacity-60 text-sm">
                        {deletingReg === reg.id ? 'Deleting…' : 'Delete Record'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      })()}

      {/* Child request detail modal */}
      {modalCr && (() => {
        const cr = modalCr
        const selectedClasses = crAssignments[cr.id] ?? []
        const crStatusColor = cr.status === 'approved'
          ? 'bg-sage-100 text-sage-700 border-sage-200'
          : cr.status === 'rejected'
          ? 'bg-rose-100 text-rose-600 border-rose-200'
          : 'bg-amber-100 text-amber-700 border-amber-200'
        return (
          <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-[28px] shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col">
              <div className="px-6 py-5 border-b border-stone-100 flex items-center justify-between flex-shrink-0">
                <div>
                  <h3 className="font-kids text-xl text-wood-dark">{cr.child.firstName} {cr.child.lastName}</h3>
                  <span className={`text-xs font-bold font-quick border px-2.5 py-0.5 rounded-full capitalize ${crStatusColor}`}>{cr.status}</span>
                </div>
                <button onClick={() => setModalCr(null)} className="text-stone-400 hover:text-stone-600 text-xl leading-none">✕</button>
              </div>
              <div className="overflow-y-auto px-6 py-5 space-y-5">
                {/* Parent info */}
                <div className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                  <div className="text-stone-400 font-quick">Requested by</div>
                  <div className="text-stone-700 font-quick">{cr.parentName}</div>
                  <div className="text-stone-400 font-quick">Email</div>
                  <div className="text-stone-700 font-quick break-all">{cr.parentEmail}</div>
                  <div className="text-stone-400 font-quick">Submitted</div>
                  <div className="text-stone-700 font-quick">{new Date(cr.submittedAt).toLocaleDateString()}</div>
                  {cr.child.dateOfBirth && <>
                    <div className="text-stone-400 font-quick">Date of Birth</div>
                    <div className="text-stone-700 font-quick">{cr.child.dateOfBirth}</div>
                  </>}
                  {cr.child.grade && <>
                    <div className="text-stone-400 font-quick">Grade</div>
                    <div className="text-stone-700 font-quick">{cr.child.grade}</div>
                  </>}
                </div>
                {/* Class assignment */}
                {cr.status === 'pending' && classes.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold font-quick text-stone-500 mb-2">Assign to class(es):</p>
                    <div className="flex flex-wrap gap-2">
                      {classes.map(cls => {
                        const selected = selectedClasses.includes(cls.id)
                        return (
                          <button key={cls.id} type="button"
                            onClick={() => setCrAssignments(prev => {
                              const cur = prev[cr.id] ?? []
                              return { ...prev, [cr.id]: selected ? cur.filter(id => id !== cls.id) : [...cur, cls.id] }
                            })}
                            className={`text-xs font-quick font-semibold border px-3 py-1.5 rounded-full transition ${selected ? 'bg-sage-600 text-white border-sage-600' : 'border-stone-200 text-stone-500 hover:border-sage-300'}`}>
                            {cls.name}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
                {/* Reject reason */}
                {cr.status === 'rejected' && cr.rejectReason && (
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-3">
                    <p className="text-xs font-bold font-quick text-rose-400 mb-1">Rejection reason</p>
                    <p className="text-xs text-rose-700 font-quick">{cr.rejectReason}</p>
                  </div>
                )}
                {/* Actions */}
                <div className="flex gap-3 pb-2">
                  {cr.status === 'pending' && (
                    <>
                      <button onClick={() => handleApproveChildRequest(cr)} disabled={processing === cr.id}
                        className="flex-1 bg-sage-600 text-white font-bold font-quick py-2.5 rounded-full hover:brightness-95 transition disabled:opacity-60 text-sm">
                        {processing === cr.id ? 'Approving…' : 'Approve'}
                      </button>
                      <button onClick={() => { setRejectCrTarget(cr); setRejectReason('') }} disabled={processing === cr.id}
                        className="flex-1 border border-rose-200 text-rose-600 font-quick font-semibold py-2.5 rounded-full hover:bg-rose-50 transition disabled:opacity-60 text-sm">
                        Reject
                      </button>
                    </>
                  )}
                  {(cr.status === 'approved' || cr.status === 'rejected') && (
                    <button onClick={() => handleDeleteChildRequest(cr.id)} disabled={deletingReg === cr.id}
                      className="flex-1 border border-rose-200 text-rose-600 font-quick font-semibold py-2.5 rounded-full hover:bg-rose-50 transition disabled:opacity-60 text-sm">
                      {deletingReg === cr.id ? 'Deleting…' : 'Delete Record'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Reject family registration modal */}
      {rejectTarget && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center px-6">
          <div className="bg-white rounded-[28px] shadow-2xl border border-stone-200 p-8 max-w-sm w-full">
            <h3 className="font-kids text-2xl text-wood-dark mb-2">Reject Registration</h3>
            <p className="text-stone-500 text-sm font-quick mb-5">
              Rejecting <strong>{rejectTarget.parentName}</strong>. Optionally provide a reason.
            </p>
            <textarea
              value={rejectReason}
              onChange={e => setRejectReason(e.target.value)}
              rows={3}
              placeholder="e.g. Class is currently full. Please check back next semester."
              className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm resize-none mb-5"
            />
            <div className="flex gap-3">
              <button onClick={handleReject} disabled={processing === rejectTarget.id}
                className="flex-1 bg-rose-600 text-white font-bold font-quick py-3 rounded-full hover:brightness-95 transition disabled:opacity-60">
                {processing === rejectTarget.id ? 'Rejecting…' : 'Reject'}
              </button>
              <button onClick={() => { setRejectTarget(null); setRejectReason('') }}
                className="flex-1 border border-stone-200 text-stone-600 font-quick font-semibold py-3 rounded-full hover:bg-stone-50 transition">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject child request modal */}
      {rejectCrTarget && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center px-6">
          <div className="bg-white rounded-[28px] shadow-2xl border border-stone-200 p-8 max-w-sm w-full">
            <h3 className="font-kids text-2xl text-wood-dark mb-2">Reject Child Request</h3>
            <p className="text-stone-500 text-sm font-quick mb-5">
              Rejecting request for <strong>{rejectCrTarget.child.firstName} {rejectCrTarget.child.lastName}</strong>. Optionally provide a reason.
            </p>
            <textarea
              value={rejectReason}
              onChange={e => setRejectReason(e.target.value)}
              rows={3}
              placeholder="e.g. Class is currently full. Please check back next semester."
              className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm resize-none mb-5"
            />
            <div className="flex gap-3">
              <button onClick={handleRejectChildRequest} disabled={processing === rejectCrTarget.id}
                className="flex-1 bg-rose-600 text-white font-bold font-quick py-3 rounded-full hover:brightness-95 transition disabled:opacity-60">
                {processing === rejectCrTarget.id ? 'Rejecting…' : 'Reject'}
              </button>
              <button onClick={() => { setRejectCrTarget(null); setRejectReason('') }}
                className="flex-1 border border-stone-200 text-stone-600 font-quick font-semibold py-3 rounded-full hover:bg-stone-50 transition">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Content Tab ────────────────────────────────────────────────────────────────

const ABOUT_DOC_ID = 'about'

interface AboutContent {
  heading: string
  subheading: string
  pillars: Array<{ title: string; description: string }>
}

const DEFAULT_ABOUT: AboutContent = {
  heading: 'What sets AIMAVA apart',
  subheading: 'Three pillars make our weekend academy a place families trust and children love.',
  pillars: [
    { title: 'Individualized Learning', description: 'We meet each student where they are, honoring every child\'s unique pace in Qur\'an, Arabic, and Islamic studies.' },
    { title: 'Qualified Teachers', description: 'Learn from experienced instructors with formal qualifications in Qur\'an and Tajweed, bringing authentic scholarship and compassion to every class.' },
    { title: 'Holistic Education', description: 'Integrating Islamic Studies, Arabic, and Montessori-based creativity in a nurturing, faith-filled environment.' },
  ],
}

// ── Contact Submissions Tab ───────────────────────────────────────────────────

interface ContactSubmission {
  id: string
  name: string
  email: string
  phone: string
  interests: string[]
  message: string
  submittedAt: { toDate: () => Date } | null
}

function ContactSubmissionsTab() {
  const [submissions, setSubmissions] = useState<ContactSubmission[]>([])
  const [loading, setLoading] = useState(true)
  const [deleting, setDeleting] = useState<string | null>(null)

  useEffect(() => {
    getDocs(query(collection(db, 'contactSubmissions'), orderBy('submittedAt', 'desc')))
      .then(snap => {
        setSubmissions(snap.docs.map(d => ({ id: d.id, ...d.data() } as ContactSubmission)))
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [])

  async function deleteSubmission(id: string) {
    if (!confirm('Delete this contact submission? This cannot be undone.')) return
    setDeleting(id)
    try {
      await deleteDoc(doc(db, 'contactSubmissions', id))
      setSubmissions(prev => prev.filter(s => s.id !== id))
    } catch {
      alert('Failed to delete submission.')
    }
    setDeleting(null)
  }

  if (loading) return <div className="flex justify-center py-20"><div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" /></div>

  if (submissions.length === 0) return (
    <div className="text-center py-20 text-stone-400 font-quick">No contact submissions yet.</div>
  )

  return (
    <div className="space-y-4">
      {submissions.map(s => (
        <div key={s.id} className="bg-white rounded-[20px] border border-stone-200/70 shadow-sm p-6">
          <div className="mb-3">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div className="font-semibold text-stone-800">{s.name}</div>
              {s.submittedAt && (
                <div className="text-xs text-stone-400 font-quick flex-shrink-0">
                  {(typeof s.submittedAt.toDate === 'function' ? s.submittedAt.toDate() : new Date(s.submittedAt as unknown as string))
                    .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                </div>
              )}
            </div>
            <div className="text-sm text-stone-500 font-quick break-all">{s.email} · {s.phone}</div>
          </div>
          {s.interests?.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-3">
              {s.interests.map(i => (
                <span key={i} className="text-xs bg-sage-100 text-sage-700 px-2.5 py-1 rounded-full font-quick font-semibold">{i}</span>
              ))}
            </div>
          )}
          {s.message && (
            <p className="text-sm text-stone-600 leading-relaxed border-t border-stone-100 pt-3 mt-3">{s.message}</p>
          )}
          <div className="mt-3 pt-3 border-t border-stone-100">
            <button
              onClick={() => deleteSubmission(s.id)}
              disabled={deleting === s.id}
              className="text-xs font-bold font-quick px-3 py-1 rounded-full bg-rose-100 text-rose-600 hover:bg-rose-200 transition disabled:opacity-50"
            >
              {deleting === s.id ? '…' : 'Delete'}
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}

function ContentTab() {
  const [section, setSection] = useState<'programs' | 'achievements' | 'reviews' | 'about' | 'profiles'>('programs')

  // ── Programs ──
  const [programs, setPrograms] = useState<Program[]>([])
  const [progLoading, setProgLoading] = useState(true)
  const [editingProg, setEditingProg] = useState<Program | null>(null)
  const [showProgForm, setShowProgForm] = useState(false)
  const [progForm, setProgForm] = useState<Omit<Program, 'id'>>({
    emoji: '📖', name: '', label: '', title: '', description: '',
    imageUrl: '', imageStyle: '', href: '', comingSoon: false, order: 0, published: true, media: [],
  })
  const [savingProg, setSavingProg] = useState(false)
  const [deletingProgId, setDeletingProgId] = useState<string | null>(null)

  // ── Achievements ──
  const [achievements, setAchievements] = useState<Achievement[]>([])
  const [achLoading, setAchLoading] = useState(true)
  const [newAchText, setNewAchText] = useState('')
  const [addingAch, setAddingAch] = useState(false)
  const [editingAchId, setEditingAchId] = useState<string | null>(null)
  const [editingAchText, setEditingAchText] = useState('')
  const [deletingAchId, setDeletingAchId] = useState<string | null>(null)

  // ── Reviews ──
  const [reviews, setReviews] = useState<Review[]>([])
  const [reviewsLoading, setReviewsLoading] = useState(true)
  const [showReviewForm, setShowReviewForm] = useState(false)
  const [editingReview, setEditingReview] = useState<Review | null>(null)
  const [reviewForm, setReviewForm] = useState<Omit<Review, 'id'>>({ quote: '', author: '', role: '', order: 0, published: true })
  const [savingReview, setSavingReview] = useState(false)
  const [deletingReviewId, setDeletingReviewId] = useState<string | null>(null)
  const [approvingReviewId, setApprovingReviewId] = useState<string | null>(null)
  const [rejectingReviewId, setRejectingReviewId] = useState<string | null>(null)

  // ── About ──
  const [about, setAbout] = useState<AboutContent>(DEFAULT_ABOUT)
  const [aboutLoading, setAboutLoading] = useState(true)
  const [savingAbout, setSavingAbout] = useState(false)

  // ── Teacher Profiles ──
  const [teachers, setTeachers] = useState<UserRecord[]>([])
  const [teacherClasses, setTeacherClasses] = useState<AcademyClass[]>([])
  const [profiles, setProfiles] = useState<TeacherProfile[]>([])
  const [profilesLoading, setProfilesLoading] = useState(true)
  const [editingProfile, setEditingProfile] = useState<UserRecord | null>(null)
  const [editingStandalone, setEditingStandalone] = useState<TeacherProfile | 'new' | null>(null)
  const [profileForm, setProfileForm] = useState({ displayName: '', role: '', bio: '', schoolEmail: '', visibility: 'internal' as TeacherProfile['visibility'] })
  const [savingProfile, setSavingProfile] = useState(false)
  const [deletingProfileId, setDeletingProfileId] = useState<string | null>(null)

  useEffect(() => { loadPrograms() }, [])
  useEffect(() => { loadAchievements() }, [])
  useEffect(() => { loadReviews() }, [])
  useEffect(() => { loadAbout() }, [])
  useEffect(() => { loadProfiles() }, [])

  async function loadPrograms() {
    setProgLoading(true)
    const snap = await getDocs(query(collection(db, 'programs'), orderBy('order', 'asc')))
    setPrograms(snap.docs.map(d => ({ id: d.id, ...d.data() } as Program)))
    setProgLoading(false)
  }

  async function loadAchievements() {
    setAchLoading(true)
    const snap = await getDocs(query(collection(db, 'achievements'), orderBy('order', 'asc')))
    setAchievements(snap.docs.map(d => ({ id: d.id, ...d.data() } as Achievement)))
    setAchLoading(false)
  }

  async function loadAbout() {
    setAboutLoading(true)
    const snap = await getDocs(collection(db, 'site'))
    const aboutDoc = snap.docs.find(d => d.id === ABOUT_DOC_ID)
    if (aboutDoc) setAbout(aboutDoc.data() as AboutContent)
    setAboutLoading(false)
  }

  async function loadReviews() {
    setReviewsLoading(true)
    const snap = await getDocs(query(collection(db, 'reviews'), orderBy('order', 'asc')))
    setReviews(snap.docs.map(d => ({ id: d.id, ...d.data() } as Review)))
    setReviewsLoading(false)
  }

  function openNewReview() {
    setEditingReview(null)
    setReviewForm({ quote: '', author: '', role: '', order: reviews.length, published: true })
    setShowReviewForm(true)
  }

  function openEditReview(r: Review) {
    setEditingReview(r)
    setReviewForm({ quote: r.quote, author: r.author, role: r.role ?? '', order: r.order, published: r.published })
    setShowReviewForm(true)
  }

  async function saveReview() {
    setSavingReview(true)
    const id = editingReview?.id ?? uid()
    const data: Omit<Review, 'id'> = { ...reviewForm }
    if (!data.role) delete (data as Partial<Review>).role
    await setDoc(doc(db, 'reviews', id), data)
    await loadReviews()
    setShowReviewForm(false)
    setEditingReview(null)
    setSavingReview(false)
  }

  async function toggleReview(r: Review) {
    await setDoc(doc(db, 'reviews', r.id), { ...r, published: !r.published })
    setReviews(prev => prev.map(x => x.id === r.id ? { ...x, published: !x.published } : x))
  }

  async function deleteReview(id: string) {
    setDeletingReviewId(id)
    await deleteDoc(doc(db, 'reviews', id))
    setReviews(prev => prev.filter(r => r.id !== id))
    setDeletingReviewId(null)
  }

  async function approveReview(r: Review) {
    setApprovingReviewId(r.id)
    await setDoc(doc(db, 'reviews', r.id), { ...r, published: true, status: 'approved' })
    setReviews(prev => prev.map(x => x.id === r.id ? { ...x, published: true, status: 'approved' } : x))
    setApprovingReviewId(null)
  }

  async function rejectReview(r: Review) {
    setRejectingReviewId(r.id)
    await setDoc(doc(db, 'reviews', r.id), { ...r, published: false, status: 'rejected' })
    setReviews(prev => prev.map(x => x.id === r.id ? { ...x, published: false, status: 'rejected' } : x))
    setRejectingReviewId(null)
  }

  function openNewProgram() {
    setEditingProg(null)
    setProgForm({ emoji: '📖', name: '', label: '', title: '', description: '', imageUrl: '', imageStyle: '', href: '', comingSoon: false, order: programs.length, published: true, media: [] })
    setShowProgForm(true)
  }

  function openEditProgram(p: Program) {
    setEditingProg(p)
    setProgForm({ emoji: p.emoji, name: p.name, label: p.label, title: p.title, description: p.description, imageUrl: p.imageUrl ?? '', imageStyle: p.imageStyle ?? '', href: p.href ?? '', comingSoon: p.comingSoon ?? false, order: p.order, published: p.published, media: p.media ?? [] })
    setShowProgForm(true)
  }

  async function saveProgram() {
    setSavingProg(true)
    const id = editingProg?.id ?? uid()
    const data: Omit<Program, 'id'> = { ...progForm }
    if (!data.imageUrl) delete (data as Partial<Program>).imageUrl
    if (!data.imageStyle) delete (data as Partial<Program>).imageStyle
    if (!data.href) delete (data as Partial<Program>).href
    if (!data.media || data.media.length === 0) delete (data as Partial<Program>).media
    await setDoc(doc(db, 'programs', id), data)
    await loadPrograms()
    setEditingProg(null)
    setShowProgForm(false)
    setSavingProg(false)
  }

  async function toggleProgram(p: Program) {
    await setDoc(doc(db, 'programs', p.id), { ...p, published: !p.published })
    setPrograms(prev => prev.map(x => x.id === p.id ? { ...x, published: !x.published } : x))
  }

  async function deleteProgram(id: string) {
    setDeletingProgId(id)
    await deleteDoc(doc(db, 'programs', id))
    setPrograms(prev => prev.filter(p => p.id !== id))
    setDeletingProgId(null)
  }

  async function addAchievement() {
    if (!newAchText.trim()) return
    setAddingAch(true)
    const id = uid()
    await setDoc(doc(db, 'achievements', id), { text: newAchText.trim(), order: achievements.length })
    await loadAchievements()
    setNewAchText('')
    setAddingAch(false)
  }

  async function saveAchievement(id: string) {
    if (!editingAchText.trim()) return
    const ach = achievements.find(a => a.id === id)
    if (!ach) return
    await setDoc(doc(db, 'achievements', id), { ...ach, text: editingAchText.trim() })
    setAchievements(prev => prev.map(a => a.id === id ? { ...a, text: editingAchText.trim() } : a))
    setEditingAchId(null)
  }

  async function deleteAchievement(id: string) {
    setDeletingAchId(id)
    await deleteDoc(doc(db, 'achievements', id))
    setAchievements(prev => prev.filter(a => a.id !== id))
    setDeletingAchId(null)
  }

  async function saveAbout() {
    setSavingAbout(true)
    await setDoc(doc(db, 'site', ABOUT_DOC_ID), about)
    setSavingAbout(false)
  }

  async function loadProfiles() {
    setProfilesLoading(true)
    const [usersSnap, classesSnap, profilesSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), where('role', '==', 'teacher'))),
      getDocs(collection(db, 'classes')),
      getDocs(collection(db, 'teacherProfiles')),
    ])
    setTeachers(usersSnap.docs.map(d => ({ uid: d.id, ...d.data() } as UserRecord)))
    setTeacherClasses(classesSnap.docs.map(d => ({ id: d.id, ...d.data() } as AcademyClass)))
    setProfiles(profilesSnap.docs.map(d => ({ id: d.id, ...d.data() } as TeacherProfile)))
    setProfilesLoading(false)
  }

  async function saveProfile() {
    if (!editingProfile) return
    setSavingProfile(true)
    const now = new Date().toISOString()
    const existing = profiles.find(p => p.uid === editingProfile.uid)
    const data: Omit<TeacherProfile, 'id'> = {
      uid: editingProfile.uid,
      displayName: editingProfile.displayName,
      role: profileForm.role || undefined,
      bio: profileForm.bio,
      schoolEmail: profileForm.schoolEmail,
      visibility: profileForm.visibility,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await setDoc(doc(db, 'teacherProfiles', editingProfile.uid), data)
    const saved: TeacherProfile = { id: editingProfile.uid, ...data }
    setProfiles(prev => {
      const idx = prev.findIndex(p => p.uid === editingProfile.uid)
      if (idx >= 0) { const next = [...prev]; next[idx] = saved; return next }
      return [...prev, saved]
    })
    setSavingProfile(false)
    setEditingProfile(null)
  }

  function openProfileEditor(teacher: UserRecord) {
    const existing = profiles.find(p => p.uid === teacher.uid)
    setProfileForm({
      displayName: teacher.displayName,
      role: existing?.role ?? '',
      bio: existing?.bio ?? '',
      schoolEmail: existing?.schoolEmail ?? teacher.email,
      visibility: existing?.visibility ?? 'internal',
    })
    setEditingProfile(teacher)
  }

  function openStandaloneEditor(profile?: TeacherProfile) {
    setProfileForm({
      displayName: profile?.displayName ?? '',
      role: profile?.role ?? '',
      bio: profile?.bio ?? '',
      schoolEmail: profile?.schoolEmail ?? '',
      visibility: profile?.visibility ?? 'public',
    })
    setEditingStandalone(profile ?? 'new')
  }

  async function saveStandaloneProfile() {
    setSavingProfile(true)
    const now = new Date().toISOString()
    const isNew = editingStandalone === 'new'
    const existing = isNew ? null : (editingStandalone as TeacherProfile)
    const docId = isNew
      ? 'teacher-' + profileForm.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      : existing!.id
    const data: Omit<TeacherProfile, 'id'> = {
      uid: docId,
      displayName: profileForm.displayName,
      role: profileForm.role || undefined,
      bio: profileForm.bio,
      schoolEmail: profileForm.schoolEmail,
      visibility: profileForm.visibility,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await setDoc(doc(db, 'teacherProfiles', docId), data)
    const saved: TeacherProfile = { id: docId, ...data }
    setProfiles(prev => {
      const idx = prev.findIndex(p => p.id === docId)
      if (idx >= 0) { const next = [...prev]; next[idx] = saved; return next }
      return [...prev, saved]
    })
    setSavingProfile(false)
    setEditingStandalone(null)
  }

  async function deleteStandaloneProfile(id: string) {
    if (!window.confirm('Delete this teacher profile?')) return
    setDeletingProfileId(id)
    await deleteDoc(doc(db, 'teacherProfiles', id))
    setProfiles(prev => prev.filter(p => p.id !== id))
    setDeletingProfileId(null)
  }

  const inputCls = 'w-full rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 text-sm focus:outline-none focus:ring-2 focus:ring-sage-400 transition'
  const labelCls = 'block text-sm font-semibold text-stone-700 font-quick mb-1.5'

  return (
    <div>
      <div className="mb-8">
        <h2 className="font-kids text-3xl text-wood-dark">Site Content</h2>
        <p className="text-stone-500 text-sm font-quick mt-1 mb-4">Manage programs, achievements, and about us content.</p>
        <div className="flex gap-2 flex-wrap">
          {(['programs', 'achievements', 'reviews', 'about', 'profiles'] as const).map(s => (
            <button key={s} onClick={() => setSection(s)}
              className={`font-quick text-sm font-semibold px-4 py-2 rounded-full transition whitespace-nowrap ${section === s ? 'bg-wood text-white shadow' : 'border border-stone-200 text-stone-600 hover:bg-stone-50'}`}>
              {s === 'programs' ? 'Programs' : s === 'achievements' ? 'Achievements' : s === 'reviews' ? 'Reviews' : s === 'about' ? 'About Us' : 'Teacher Profiles'}
            </button>
          ))}
        </div>
      </div>

      {/* ── Programs ── */}
      {section === 'programs' && (
        <div>
          <div className="flex justify-end mb-4">
            <button onClick={openNewProgram}
              className="bg-wood text-white font-bold font-quick px-5 py-2.5 rounded-full shadow-md hover:brightness-95 transition text-sm">
              + New Program
            </button>
          </div>
          {progLoading ? (
            <div className="flex justify-center py-12"><div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" /></div>
          ) : (
            <div className="space-y-3">
              {programs.map(p => (
                <div key={p.id} className="bg-white rounded-2xl border border-stone-200/70 p-4">
                  {/* Top row */}
                  <div className="flex items-start gap-3">
                    <div className="text-2xl flex-shrink-0 mt-0.5">{p.emoji}</div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-stone-800 font-quick text-sm truncate">{p.name}</div>
                      <div className="text-xs text-stone-400 font-quick truncate">{p.title}</div>
                    </div>
                    {p.comingSoon && <span className="text-xs font-quick bg-stone-100 text-stone-500 px-2 py-0.5 rounded-full flex-shrink-0">Coming soon</span>}
                  </div>
                  {/* Bottom row */}
                  <div className="flex items-center gap-2 mt-3 pt-3 border-t border-stone-100">
                    <label className="flex items-center gap-1.5 cursor-pointer mr-auto">
                      <div className="relative">
                        <input type="checkbox" checked={p.published} onChange={() => toggleProgram(p)} className="sr-only peer" />
                        <div className="w-9 h-5 bg-stone-200 peer-checked:bg-sage-600 rounded-full transition" />
                        <div className="absolute left-0.5 top-0.5 w-4 h-4 bg-white rounded-full transition peer-checked:translate-x-4 shadow-sm" />
                      </div>
                      <span className={`text-xs font-bold font-quick ${p.published ? 'text-sage-700' : 'text-stone-400'}`}>
                        {p.published ? 'Live' : 'Draft'}
                      </span>
                    </label>
                    <button onClick={() => openEditProgram(p)}
                      className="text-xs font-quick text-stone-400 hover:text-sage-700 border border-stone-200 hover:border-sage-300 px-3 py-1.5 rounded-lg transition">
                      Edit
                    </button>
                    <button onClick={() => deleteProgram(p.id)}
                      className="text-xs font-quick text-stone-400 hover:text-rose-600 border border-stone-200 hover:border-rose-300 px-3 py-1.5 rounded-lg transition">
                      {deletingProgId === p.id ? '…' : 'Delete'}
                    </button>
                  </div>
                </div>
              ))}
              {programs.length === 0 && (
                <div className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-12 text-center">
                  <p className="font-kids text-xl text-stone-400">No programs yet</p>
                </div>
              )}
            </div>
          )}

          {/* Program form modal */}
          {showProgForm && (
            <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-start justify-center px-6 py-12 overflow-y-auto">
              <div className="bg-cream rounded-[32px] shadow-2xl w-full max-w-lg p-8 space-y-5">
                <h3 className="font-kids text-2xl text-wood-dark">{editingProg?.id ? 'Edit Program' : 'New Program'}</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>Emoji</label>
                    <input value={progForm.emoji} onChange={e => setProgForm(f => ({...f, emoji: e.target.value}))} className={inputCls} />
                  </div>
                  <div>
                    <label className={labelCls}>Order</label>
                    <input type="number" value={progForm.order} onChange={e => setProgForm(f => ({...f, order: +e.target.value}))} className={inputCls} />
                  </div>
                </div>
                <div>
                  <label className={labelCls}>Nav Name <span className="text-stone-400 font-normal">— shown in dropdown</span></label>
                  <input value={progForm.name} onChange={e => setProgForm(f => ({...f, name: e.target.value}))} className={inputCls} placeholder="Saturday Weekend School" />
                </div>
                <div>
                  <label className={labelCls}>Card Label <span className="text-stone-400 font-normal">— small uppercase label</span></label>
                  <input value={progForm.label} onChange={e => setProgForm(f => ({...f, label: e.target.value}))} className={inputCls} placeholder="Weekend Academy" />
                </div>
                <div>
                  <label className={labelCls}>Card Title</label>
                  <input value={progForm.title} onChange={e => setProgForm(f => ({...f, title: e.target.value}))} className={inputCls} placeholder="Consistent, structured learning" />
                </div>
                <div>
                  <label className={labelCls}>Description</label>
                  <textarea rows={3} value={progForm.description} onChange={e => setProgForm(f => ({...f, description: e.target.value}))} className={inputCls + ' resize-none'} />
                </div>
                <div>
                  <label className={labelCls}>Image URL <span className="text-stone-400 font-normal">— optional</span></label>
                  <input value={progForm.imageUrl} onChange={e => setProgForm(f => ({...f, imageUrl: e.target.value}))} className={inputCls} placeholder="/class-photo.jpg" />
                </div>
                <div>
                  <label className={labelCls}>Classroom Gallery <span className="text-stone-400 font-normal">— photos & videos shown on the public site</span></label>
                  <p className="text-xs text-stone-400 font-quick mb-3">
                    {editingProg ? 'Upload classroom photos and videos. They appear as a scrollable strip on the Programs section.' : 'Save the program first, then re-open to upload media.'}
                  </p>
                  {editingProg && (
                    <MediaGalleryUploader
                      items={progForm.media ?? []}
                      storagePath={`programs/${editingProg.id}`}
                      onChange={v => setProgForm(f => ({...f, media: v as ProgramMedia[]}))}
                    />
                  )}
                </div>
                <div>
                  <label className={labelCls}>Link / Anchor <span className="text-stone-400 font-normal">— optional, defaults to #dc-programs</span></label>
                  <input value={progForm.href} onChange={e => setProgForm(f => ({...f, href: e.target.value}))} className={inputCls} placeholder="#dc-programs" />
                </div>
                <div className="flex gap-6">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={progForm.comingSoon} onChange={e => setProgForm(f => ({...f, comingSoon: e.target.checked}))} className="w-4 h-4 accent-sage-600" />
                    <span className="text-sm font-quick font-semibold text-stone-700">Coming Soon</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={progForm.published} onChange={e => setProgForm(f => ({...f, published: e.target.checked}))} className="w-4 h-4 accent-sage-600" />
                    <span className="text-sm font-quick font-semibold text-stone-700">Published</span>
                  </label>
                </div>
                <div className="flex gap-3 pt-2">
                  <button onClick={saveProgram} disabled={savingProg}
                    className="flex-1 bg-wood text-white font-bold font-quick py-3 rounded-full shadow-md hover:brightness-95 transition disabled:opacity-60">
                    {savingProg ? 'Saving…' : 'Save Program'}
                  </button>
                  <button onClick={() => { setShowProgForm(false); setEditingProg(null) }}
                    className="px-6 py-3 border border-stone-200 rounded-full font-quick text-sm font-semibold text-stone-600 hover:bg-stone-50 transition">
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Reviews ── */}
      {section === 'reviews' && (
        <div>
          <div className="flex justify-end mb-4">
            <button onClick={openNewReview}
              className="bg-wood text-white font-bold font-quick px-5 py-2.5 rounded-full shadow-md hover:brightness-95 transition text-sm">
              + New Review
            </button>
          </div>
          {reviewsLoading ? (
            <div className="flex justify-center py-12"><div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" /></div>
          ) : (
            <div className="space-y-3">
              {/* Pending parent-submitted reviews */}
              {reviews.filter(r => r.status === 'pending').length > 0 && (
                <div className="mb-2">
                  <p className="text-xs font-bold font-quick text-amber-600 uppercase tracking-wider mb-2">
                    Pending Approval ({reviews.filter(r => r.status === 'pending').length})
                  </p>
                  {reviews.filter(r => r.status === 'pending').map(r => (
                    <div key={r.id} className="bg-amber-50 border border-amber-200 rounded-2xl p-4 mb-3">
                      <div className="flex items-start gap-3">
                        <div className="text-2xl flex-shrink-0 mt-0.5">💬</div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-stone-700 font-quick leading-relaxed">"{r.quote}"</p>
                          <p className="text-xs text-stone-400 font-quick mt-1">— {r.author}{r.role ? `, ${r.role}` : ''}</p>
                          {r.submittedAt && (
                            <p className="text-xs text-amber-600 font-quick mt-1">
                              Submitted {new Date(r.submittedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 mt-3 pt-3 border-t border-amber-200">
                        <button
                          onClick={() => approveReview(r)}
                          disabled={approvingReviewId === r.id}
                          className="flex-1 bg-sage-600 text-white font-bold font-quick py-2 rounded-full text-xs hover:brightness-95 transition disabled:opacity-60">
                          {approvingReviewId === r.id ? 'Approving…' : '✓ Approve'}
                        </button>
                        <button
                          onClick={() => rejectReview(r)}
                          disabled={rejectingReviewId === r.id}
                          className="flex-1 border border-rose-300 text-rose-600 font-bold font-quick py-2 rounded-full text-xs hover:bg-rose-50 transition disabled:opacity-60">
                          {rejectingReviewId === r.id ? 'Rejecting…' : '✕ Reject'}
                        </button>
                        <button onClick={() => deleteReview(r.id)}
                          className="text-xs font-quick text-stone-400 hover:text-rose-600 border border-stone-200 hover:border-rose-300 px-3 py-2 rounded-lg transition">
                          {deletingReviewId === r.id ? '…' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  ))}
                  <div className="border-t border-stone-200 pt-4 mb-2">
                    <p className="text-xs font-bold font-quick text-stone-400 uppercase tracking-wider">All Reviews</p>
                  </div>
                </div>
              )}
              {reviews.filter(r => r.status !== 'pending').map(r => (
                <div key={r.id} className="bg-white rounded-2xl border border-stone-200/70 p-4">
                  <div className="flex items-start gap-3">
                    <div className="text-2xl flex-shrink-0 mt-0.5">💬</div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-stone-700 font-quick leading-relaxed line-clamp-2">"{r.quote}"</p>
                      <p className="text-xs text-stone-400 font-quick mt-1">— {r.author}{r.role ? `, ${r.role}` : ''}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 mt-3 pt-3 border-t border-stone-100">
                    <label className="flex items-center gap-1.5 cursor-pointer mr-auto">
                      <div className="relative">
                        <input type="checkbox" checked={r.published} onChange={() => toggleReview(r)} className="sr-only peer" />
                        <div className="w-9 h-5 bg-stone-200 peer-checked:bg-sage-600 rounded-full transition" />
                        <div className="absolute left-0.5 top-0.5 w-4 h-4 bg-white rounded-full transition peer-checked:translate-x-4 shadow-sm" />
                      </div>
                      <span className={`text-xs font-bold font-quick ${r.published ? 'text-sage-700' : 'text-stone-400'}`}>
                        {r.published ? 'Live' : 'Draft'}
                      </span>
                    </label>
                    <button onClick={() => openEditReview(r)}
                      className="text-xs font-quick text-stone-400 hover:text-sage-700 border border-stone-200 hover:border-sage-300 px-3 py-1.5 rounded-lg transition">
                      Edit
                    </button>
                    <button onClick={() => deleteReview(r.id)}
                      className="text-xs font-quick text-stone-400 hover:text-rose-600 border border-stone-200 hover:border-rose-300 px-3 py-1.5 rounded-lg transition">
                      {deletingReviewId === r.id ? '…' : 'Delete'}
                    </button>
                  </div>
                </div>
              ))}
              {reviews.filter(r => r.status !== 'pending').length === 0 && reviews.filter(r => r.status === 'pending').length === 0 && (
                <div className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-12 text-center">
                  <p className="font-kids text-xl text-stone-400">No reviews yet</p>
                  <p className="text-stone-400 text-sm mt-1 font-quick">Click "New Review" to add a parent testimonial.</p>
                </div>
              )}
            </div>
          )}

          {/* Review form modal */}
          {showReviewForm && (
            <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-start justify-center px-6 py-12 overflow-y-auto">
              <div className="bg-cream rounded-[32px] shadow-2xl w-full max-w-lg p-8 space-y-5">
                <h3 className="font-kids text-2xl text-wood-dark">{editingReview ? 'Edit Review' : 'New Review'}</h3>
                <div>
                  <label className="block text-sm font-semibold text-stone-700 font-quick mb-1.5">Quote</label>
                  <textarea rows={4} value={reviewForm.quote}
                    onChange={e => setReviewForm(f => ({...f, quote: e.target.value}))}
                    placeholder="What did this parent say about AIMAVA?"
                    className="w-full rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 text-sm focus:outline-none focus:ring-2 focus:ring-sage-400 transition resize-none" />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-stone-700 font-quick mb-1.5">Author Name</label>
                  <input value={reviewForm.author}
                    onChange={e => setReviewForm(f => ({...f, author: e.target.value}))}
                    placeholder="e.g. Fatima"
                    className="w-full rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 text-sm focus:outline-none focus:ring-2 focus:ring-sage-400 transition" />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-stone-700 font-quick mb-1.5">Role <span className="text-stone-400 font-normal">— optional</span></label>
                  <select value={reviewForm.role ?? ''}
                    onChange={e => setReviewForm(f => ({...f, role: e.target.value}))}
                    className="w-full rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 text-sm focus:outline-none focus:ring-2 focus:ring-sage-400 transition">
                    <option value="">— None —</option>
                    <option value="Parent">Parent</option>
                    <option value="Teacher">Teacher</option>
                    <option value="Admin">Admin</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-stone-700 font-quick mb-1.5">Order</label>
                    <input type="number" value={reviewForm.order}
                      onChange={e => setReviewForm(f => ({...f, order: +e.target.value}))}
                      className="w-full rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 text-sm focus:outline-none focus:ring-2 focus:ring-sage-400 transition" />
                  </div>
                  <div className="flex items-end pb-3">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={reviewForm.published}
                        onChange={e => setReviewForm(f => ({...f, published: e.target.checked}))}
                        className="w-4 h-4 accent-sage-600" />
                      <span className="text-sm font-quick font-semibold text-stone-700">Published</span>
                    </label>
                  </div>
                </div>
                <div className="flex gap-3 pt-2">
                  <button onClick={saveReview} disabled={savingReview || !reviewForm.quote.trim() || !reviewForm.author.trim()}
                    className="flex-1 bg-wood text-white font-bold font-quick py-3 rounded-full shadow-md hover:brightness-95 transition disabled:opacity-60">
                    {savingReview ? 'Saving…' : 'Save Review'}
                  </button>
                  <button onClick={() => { setShowReviewForm(false); setEditingReview(null) }}
                    className="px-6 py-3 border border-stone-200 rounded-full font-quick text-sm font-semibold text-stone-600 hover:bg-stone-50 transition">
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Achievements ── */}
      {section === 'achievements' && (
        <div className="space-y-4">
          {achLoading ? (
            <div className="flex justify-center py-12"><div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" /></div>
          ) : (
            <>
              <div className="space-y-2">
                {achievements.map(a => (
                  <div key={a.id} className="bg-white rounded-2xl border border-stone-200/70 px-5 py-3 flex items-center gap-3">
                    <span className="text-sage-600 flex-shrink-0">✔</span>
                    {editingAchId === a.id ? (
                      <input autoFocus value={editingAchText}
                        onChange={e => setEditingAchText(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') saveAchievement(a.id); if (e.key === 'Escape') setEditingAchId(null) }}
                        className="flex-1 rounded-xl border border-sage-300 bg-sage-50 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-sage-400" />
                    ) : (
                      <span className="flex-1 text-sm text-stone-700 font-quick">{a.text}</span>
                    )}
                    <div className="flex gap-2 flex-shrink-0">
                      {editingAchId === a.id ? (
                        <>
                          <button onClick={() => saveAchievement(a.id)} className="text-xs font-quick text-sage-700 border border-sage-300 hover:bg-sage-50 px-3 py-1 rounded-full transition">Save</button>
                          <button onClick={() => setEditingAchId(null)} className="text-xs font-quick text-stone-400 border border-stone-200 px-3 py-1 rounded-full transition">Cancel</button>
                        </>
                      ) : (
                        <>
                          <button onClick={() => { setEditingAchId(a.id); setEditingAchText(a.text) }}
                            className="text-xs font-quick text-stone-400 hover:text-sage-700 border border-stone-200 hover:border-sage-300 px-3 py-1 rounded-full transition">Edit</button>
                          <button onClick={() => deleteAchievement(a.id)}
                            className="text-xs font-quick text-stone-400 hover:text-rose-600 border border-stone-200 hover:border-rose-300 px-3 py-1 rounded-full transition">
                            {deletingAchId === a.id ? '…' : 'Delete'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <input value={newAchText} onChange={e => setNewAchText(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') addAchievement() }}
                  placeholder="Add an achievement…"
                  className="flex-1 rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-sage-400 transition" />
                <button onClick={addAchievement} disabled={addingAch || !newAchText.trim()}
                  className="bg-wood text-white font-bold font-quick px-5 py-2.5 rounded-full shadow-md hover:brightness-95 transition disabled:opacity-50 text-sm">
                  {addingAch ? '…' : '+ Add'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── About Us ── */}
      {section === 'about' && (
        <div className="space-y-6">
          {aboutLoading ? (
            <div className="flex justify-center py-12"><div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" /></div>
          ) : (
            <>
              <div className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-6 space-y-4">
                <h3 className="font-kids text-xl text-wood-dark">Section Header</h3>
                <div>
                  <label className={labelCls}>Heading</label>
                  <input value={about.heading} onChange={e => setAbout(a => ({...a, heading: e.target.value}))} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Subheading</label>
                  <input value={about.subheading} onChange={e => setAbout(a => ({...a, subheading: e.target.value}))} className={inputCls} />
                </div>
              </div>
              {about.pillars.map((pillar, i) => (
                <div key={i} className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-6 space-y-4">
                  <h3 className="font-kids text-xl text-wood-dark">Pillar {i + 1}</h3>
                  <div>
                    <label className={labelCls}>Title</label>
                    <input value={pillar.title} onChange={e => setAbout(a => ({...a, pillars: a.pillars.map((p, j) => j === i ? {...p, title: e.target.value} : p)}))} className={inputCls} />
                  </div>
                  <div>
                    <label className={labelCls}>Description</label>
                    <textarea rows={3} value={pillar.description} onChange={e => setAbout(a => ({...a, pillars: a.pillars.map((p, j) => j === i ? {...p, description: e.target.value} : p)}))} className={inputCls + ' resize-none'} />
                  </div>
                </div>
              ))}
              <button onClick={saveAbout} disabled={savingAbout}
                className="w-full bg-wood text-white font-bold font-quick py-4 rounded-full shadow-md hover:brightness-95 transition disabled:opacity-60">
                {savingAbout ? 'Saving…' : 'Save About Us'}
              </button>
            </>
          )}
        </div>
      )}

      {/* ── Teacher Profiles ── */}
      {section === 'profiles' && (
        <div className="space-y-4">
          {profilesLoading ? (
            <div className="flex justify-center py-12"><div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" /></div>
          ) : editingProfile || editingStandalone ? (
            /* ── Profile editor ── */
            <div className="bg-white rounded-[24px] border border-stone-200/70 shadow-sm p-6 space-y-5">
              <div className="flex items-center gap-3">
                <button onClick={() => { setEditingProfile(null); setEditingStandalone(null) }} className="text-sm font-quick font-semibold text-stone-500 hover:text-sage-700 transition">← Back</button>
                <h3 className="font-kids text-xl text-wood-dark">
                  {editingProfile ? editingProfile.displayName : editingStandalone === 'new' ? 'New Teacher Profile' : (editingStandalone as TeacherProfile).displayName}
                </h3>
              </div>
              {editingProfile && (
                <div className="text-sm text-stone-500 font-quick">
                  Assigned class: <span className="font-semibold text-stone-700">
                    {teacherClasses.filter(c => c.teacherUid === editingProfile.uid).map(c => c.name).join(', ') || 'None'}
                  </span>
                </div>
              )}
              {editingStandalone && (
                <div>
                  <label className={labelCls}>Display Name</label>
                  <input
                    value={profileForm.displayName}
                    onChange={e => setProfileForm(f => ({ ...f, displayName: e.target.value }))}
                    placeholder="e.g. Ustadha Sarah"
                    className={inputCls}
                  />
                </div>
              )}
              <div>
                <label className={labelCls}>Role / Title</label>
                <input
                  value={profileForm.role}
                  onChange={e => setProfileForm(f => ({ ...f, role: e.target.value }))}
                  placeholder="e.g. Boys' Quran & Islamic Studies Teacher"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Bio</label>
                <textarea
                  rows={5}
                  value={profileForm.bio}
                  onChange={e => setProfileForm(f => ({ ...f, bio: e.target.value }))}
                  placeholder="A short bio shown to parents and/or on the public website…"
                  className={inputCls + ' resize-none'}
                />
              </div>
              <div>
                <label className={labelCls}>School Contact Email</label>
                <input
                  type="email"
                  value={profileForm.schoolEmail}
                  onChange={e => setProfileForm(f => ({ ...f, schoolEmail: e.target.value }))}
                  placeholder="e.g. teacher@aimacademy.com"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Visibility</label>
                <select
                  value={profileForm.visibility}
                  onChange={e => setProfileForm(f => ({ ...f, visibility: e.target.value as TeacherProfile['visibility'] }))}
                  className={inputCls}
                >
                  <option value="internal">Internal only (admin/staff)</option>
                  <option value="parents">Parents can see this</option>
                  <option value="public">Public website</option>
                </select>
              </div>
              <div className="flex gap-3 pt-1">
                <button
                  onClick={editingProfile ? saveProfile : saveStandaloneProfile}
                  disabled={savingProfile}
                  className="flex-1 bg-sage-600 hover:bg-sage-700 text-white font-bold font-quick py-3 rounded-full shadow transition disabled:opacity-60">
                  {savingProfile ? 'Saving…' : 'Save Profile'}
                </button>
                <button onClick={() => { setEditingProfile(null); setEditingStandalone(null) }}
                  className="px-6 py-3 rounded-full border border-stone-200 text-stone-600 font-semibold font-quick text-sm hover:bg-stone-50 transition">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* ── Teacher auth accounts ── */}
              {teachers.length > 0 && (
                <div className="space-y-3">
                  <p className="text-xs font-bold uppercase tracking-widest text-stone-400 font-quick">Teacher Accounts</p>
                  {teachers.map(teacher => {
                    const profile = profiles.find(p => p.uid === teacher.uid)
                    const assignedClasses = teacherClasses.filter(c => c.teacherUid === teacher.uid)
                    const visibilityLabel = profile?.visibility === 'public' ? 'Public' : profile?.visibility === 'parents' ? 'Parents' : profile ? 'Internal' : null
                    const visibilityColor = profile?.visibility === 'public' ? 'bg-sage-100 text-sage-700' : profile?.visibility === 'parents' ? 'bg-sky-100 text-sky-700' : 'bg-stone-100 text-stone-500'
                    return (
                      <div key={teacher.uid} className="bg-white rounded-[20px] border border-stone-200/70 shadow-sm px-5 py-4 flex items-center gap-4">
                        <div className="w-10 h-10 rounded-full bg-sage-100 flex items-center justify-center font-bold text-sage-700 font-quick text-base flex-shrink-0">
                          {(teacher.displayName || teacher.email)[0].toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-stone-800 font-quick text-sm">{teacher.displayName || teacher.email}</div>
                          <div className="text-xs text-stone-400 font-quick">
                            {assignedClasses.length > 0 ? assignedClasses.map(c => c.name).join(', ') : 'No class assigned'}
                          </div>
                          {profile?.role && <div className="text-xs text-teal-600 font-quick font-semibold mt-0.5">{profile.role}</div>}
                          {profile?.bio && <div className="text-xs text-stone-500 font-quick mt-0.5 line-clamp-1">{profile.bio}</div>}
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          {visibilityLabel ? (
                            <span className={`text-xs font-bold font-quick px-2.5 py-1 rounded-full ${visibilityColor}`}>{visibilityLabel}</span>
                          ) : (
                            <span className="text-xs text-stone-400 font-quick italic">No profile</span>
                          )}
                          <button onClick={() => openProfileEditor(teacher)}
                            className="text-xs font-semibold font-quick text-sage-600 hover:text-sage-800 border border-sage-200 hover:border-sage-400 px-3 py-1.5 rounded-full transition">
                            {profile ? 'Edit' : 'Create'}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* ── Standalone profiles (not linked to auth users) ── */}
              {(() => {
                const teacherUids = new Set(teachers.map(t => t.uid))
                const standalone = profiles.filter(p => !teacherUids.has(p.uid))
                return (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold uppercase tracking-widest text-stone-400 font-quick">Public Profiles</p>
                      <button onClick={() => openStandaloneEditor()}
                        className="text-xs font-semibold font-quick text-sage-600 hover:text-sage-800 border border-sage-200 hover:border-sage-400 px-3 py-1.5 rounded-full transition">
                        + New Profile
                      </button>
                    </div>
                    {standalone.length === 0 ? (
                      <div className="bg-stone-50 rounded-2xl border border-dashed border-stone-200 p-6 text-center text-stone-400 font-quick text-sm">
                        No standalone profiles yet. Add teachers who don't have login accounts here.
                      </div>
                    ) : standalone.map(profile => {
                      const visibilityLabel = profile.visibility === 'public' ? 'Public' : profile.visibility === 'parents' ? 'Parents' : 'Internal'
                      const visibilityColor = profile.visibility === 'public' ? 'bg-sage-100 text-sage-700' : profile.visibility === 'parents' ? 'bg-sky-100 text-sky-700' : 'bg-stone-100 text-stone-500'
                      return (
                        <div key={profile.id} className="bg-white rounded-[20px] border border-stone-200/70 shadow-sm px-5 py-4">
                          <div className="flex items-start gap-3">
                            <div className="w-9 h-9 rounded-full bg-wood/10 flex items-center justify-center font-bold text-wood font-quick text-sm flex-shrink-0 mt-0.5">
                              {profile.displayName.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="font-semibold text-stone-800 font-quick text-sm">{profile.displayName}</div>
                              {profile.role && <div className="text-xs text-teal-600 font-quick font-semibold mt-0.5 leading-snug">{profile.role}</div>}
                              {profile.bio && <div className="text-xs text-stone-500 font-quick mt-0.5 line-clamp-1">{profile.bio}</div>}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 mt-3 pt-3 border-t border-stone-100">
                            <span className={`text-xs font-bold font-quick px-2.5 py-1 rounded-full ${visibilityColor}`}>{visibilityLabel}</span>
                            <button onClick={() => openStandaloneEditor(profile)}
                              className="text-xs font-semibold font-quick text-sage-600 hover:text-sage-800 border border-sage-200 hover:border-sage-400 px-3 py-1.5 rounded-full transition">
                              Edit
                            </button>
                            <button onClick={() => deleteStandaloneProfile(profile.id)}
                              disabled={deletingProfileId === profile.id}
                              className="text-xs font-semibold font-quick text-rose-500 hover:text-rose-700 border border-rose-200 hover:border-rose-400 px-3 py-1.5 rounded-full transition disabled:opacity-50">
                              {deletingProfileId === profile.id ? '…' : 'Delete'}
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )
              })()}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Payments Tab ──────────────────────────────────────────────────────────────

interface PaymentRecord {
  id: string
  studentId: string
  studentName: string
  parentEmail: string
  tuitionAmount: number
  month: string
  paidAt: string
  markedByUid: string
}

// ── Attendance Admin Tab ──────────────────────────────────────────────────────

const ATT_STATUS_COLORS: Record<string, string> = {
  present: 'bg-sage-100 text-sage-700',
  late: 'bg-amber-100 text-amber-700',
  excused: 'bg-stone-100 text-stone-600',
  absent: 'bg-rose-100 text-rose-600',
}

interface AttendanceAdminSession {
  id: string
  classId: string
  date: string
  records: Array<{ studentId: string; studentName: string; status?: string; present?: boolean }>
  createdAt: string
}

const sendAttendanceRemindersFn = httpsCallable(functions, 'sendAttendanceReminders')
const seedDatabaseFn       = httpsCallable(functions, 'seedDatabase')
const clearSeedDataFn      = httpsCallable(functions, 'clearSeedData')
const bulkInviteParentsFn  = httpsCallable(functions, 'bulkInviteParents')

// ── CSV parser ────────────────────────────────────────────────────────────────

function parseCSV(text: string): Record<string, string>[] {
  const lines = text.trim().split(/\r?\n/)
  if (lines.length < 2) return []
  const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
  return lines.slice(1).map(line => {
    const values: string[] = []
    let cur = '', inQ = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (ch === '"') { inQ = !inQ }
      else if (ch === ',' && !inQ) { values.push(cur); cur = '' }
      else { cur += ch }
    }
    values.push(cur)
    return Object.fromEntries(headers.map((h, i) => [h, (values[i] ?? '').trim()]))
  }).filter(r => Object.values(r).some(v => v))
}

// ── Import Students Section ───────────────────────────────────────────────────

type ImportRow = {
  firstName: string; lastName: string
  parentName: string; parentEmail: string; parentPhone: string
  grade: string; dateOfBirth: string
  className: string; tuitionAmount: string; notes: string
  _classId?: string; _error?: string
}

function ImportStudentsSection() {
  const [classes, setClasses]     = useState<AcademyClass[]>([])
  const [rows, setRows]           = useState<ImportRow[]>([])
  const [importing, setImporting] = useState(false)
  const [result, setResult]       = useState<{ imported: number; updated: number; errors: string[] } | null>(null)
  const fileRef                   = useRef<HTMLInputElement>(null)

  useEffect(() => {
    getDocs(collection(db, 'classes')).then(snap =>
      setClasses(snap.docs.map(d => ({ id: d.id, ...d.data() } as AcademyClass)))
    )
  }, [])

  function downloadTemplate() {
    const header = 'firstName,lastName,parentName,parentEmail,parentPhone,grade,dateOfBirth,className,tuitionAmount,notes'
    const ex     = 'Fatima,Ahmed,Omar Ahmed,omar@example.com,(571) 555-0101,3rd Grade,2016-05-10,Ustadh Tameem\'s Class,120,'
    const blob   = new Blob([header + '\n' + ex + '\n'], { type: 'text/csv' })
    const url    = URL.createObjectURL(blob)
    const a      = Object.assign(document.createElement('a'), { href: url, download: 'aim_students_template.csv' })
    a.click(); URL.revokeObjectURL(url)
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setResult(null)
    const reader = new FileReader()
    reader.onload = ev => {
      const parsed = parseCSV(ev.target!.result as string) as ImportRow[]
      const enriched = parsed.map(r => {
        const matched = classes.find(c => c.name.trim().toLowerCase() === r.className.trim().toLowerCase())
        return { ...r, _classId: matched?.id, _error: r.className && !matched ? `Class "${r.className}" not found` : undefined }
      })
      setRows(enriched)
    }
    reader.readAsText(file)
  }

  async function handleImport() {
    if (!rows.length) return
    setImporting(true); setResult(null)
    let imported = 0, updated = 0
    const errors: string[] = []

    for (const row of rows) {
      if (!row.firstName || !row.lastName || !row.parentEmail) {
        errors.push(`Skipped row — missing firstName, lastName, or parentEmail`)
        continue
      }
      const tuition = row.tuitionAmount ? Math.round(parseFloat(row.tuitionAmount) * 100) : null
      const classIds = row._classId ? [row._classId] : []

      const studentData = {
        firstName:   row.firstName,
        lastName:    row.lastName,
        parentName:  row.parentName,
        parentEmail: row.parentEmail.toLowerCase(),
        parentPhone: row.parentPhone,
        grade:       row.grade,
        dateOfBirth: row.dateOfBirth || null,
        classIds,
        tuitionAmount: tuition,
        notes:       row.notes || '',
        createdAt:   new Date().toISOString(),
      }

      try {
        // Check for existing student by parentEmail + name
        const existing = await getDocs(query(
          collection(db, 'students'),
          where('parentEmail', '==', studentData.parentEmail),
          where('firstName',   '==', studentData.firstName),
          where('lastName',    '==', studentData.lastName),
        ))
        if (!existing.empty) {
          await updateDoc(existing.docs[0].ref, studentData)
          updated++
        } else {
          const id = `${row.parentEmail.split('@')[0]}_${row.firstName}_${row.lastName}_${Date.now()}`.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase()
          await setDoc(doc(db, 'students', id), studentData)
          imported++
        }
      } catch (e) {
        errors.push(`${row.firstName} ${row.lastName}: ${e instanceof Error ? e.message : 'unknown error'}`)
      }
    }

    setImporting(false)
    setResult({ imported, updated, errors })
    if (fileRef.current) fileRef.current.value = ''
    setRows([])
  }

  const hasErrors = rows.some(r => r._error)

  return (
    <div className="bg-white rounded-2xl border border-stone-200/70 p-6 space-y-5 mt-6">
      <div>
        <div className="font-semibold text-stone-800 font-quick text-sm mb-0.5">Import Students from CSV</div>
        <div className="text-xs text-stone-400 font-quick">Load student and parent data from a spreadsheet. Existing students (matched by parentEmail + name) will be updated.</div>
      </div>

      <div className="flex flex-wrap gap-3">
        <button onClick={downloadTemplate}
          className="flex items-center gap-1.5 text-xs font-quick font-semibold text-sage-700 border border-sage-300 bg-sage-50 px-3 py-2 rounded-lg hover:brightness-95 transition">
          ↓ Download Template
        </button>
        <label className="flex items-center gap-1.5 text-xs font-quick font-semibold text-stone-600 border border-stone-200 bg-stone-50 px-3 py-2 rounded-lg hover:bg-stone-100 transition cursor-pointer">
          📂 Choose CSV File
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleFile} />
        </label>
      </div>

      {rows.length > 0 && (
        <div className="space-y-3">
          <div className="text-xs font-quick font-semibold text-stone-500">{rows.length} row{rows.length !== 1 ? 's' : ''} parsed</div>
          <div className="overflow-x-auto rounded-xl border border-stone-200">
            <table className="w-full text-xs font-quick">
              <thead className="bg-stone-50 text-stone-500">
                <tr>
                  {['First', 'Last', 'Parent', 'Email', 'Class', 'Tuition', ''].map(h => (
                    <th key={h} className="px-3 py-2 text-left font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rows.map((r, i) => (
                  <tr key={i} className={r._error ? 'bg-rose-50' : ''}>
                    <td className="px-3 py-2 text-stone-700">{r.firstName}</td>
                    <td className="px-3 py-2 text-stone-700">{r.lastName}</td>
                    <td className="px-3 py-2 text-stone-500">{r.parentName}</td>
                    <td className="px-3 py-2 text-stone-500">{r.parentEmail}</td>
                    <td className="px-3 py-2 text-stone-500">{r.className || '—'}</td>
                    <td className="px-3 py-2 text-stone-500">{r.tuitionAmount ? `$${r.tuitionAmount}` : '—'}</td>
                    <td className="px-3 py-2 text-rose-500">{r._error ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {hasErrors && (
            <p className="text-xs font-quick text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Rows with errors will be skipped. Fix the CSV and re-upload, or proceed and import the valid rows.
            </p>
          )}

          <button onClick={handleImport} disabled={importing}
            className="bg-wood text-white font-bold font-quick px-5 py-2.5 rounded-full text-sm hover:brightness-95 transition disabled:opacity-50">
            {importing ? 'Importing…' : `Import ${rows.filter(r => !r._error || r.firstName).length} Student${rows.length !== 1 ? 's' : ''}`}
          </button>
        </div>
      )}

      {result && (
        <div className={`rounded-xl px-4 py-3 text-sm font-quick font-semibold ${result.errors.length === 0 ? 'bg-sage-50 text-sage-700 border border-sage-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
          <p>✓ {result.imported} imported, {result.updated} updated{result.errors.length > 0 ? `, ${result.errors.length} error(s)` : ''}</p>
          {result.errors.map((e, i) => <p key={i} className="text-xs mt-1 text-rose-600">{e}</p>)}
        </div>
      )}
    </div>
  )
}

// ── Dev Tools Tab ─────────────────────────────────────────────────────────────

function DevToolsTab() {
  const [seeding, setSeeding]   = useState(false)
  const [clearing, setClearing] = useState(false)
  const [msg, setMsg]           = useState<{ text: string; ok: boolean } | null>(null)

  async function handleSeed() {
    if (!confirm('This will write seed data (classes, students, attendance, etc.) with "seed_" prefixed IDs. Continue?')) return
    setSeeding(true); setMsg(null)
    try {
      const result = await seedDatabaseFn({})
      const counts = (result.data as { counts: Record<string, number> }).counts
      setMsg({ text: `Seeded: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}`, ok: true })
    } catch (e: unknown) {
      setMsg({ text: `Error: ${e instanceof Error ? e.message : 'Unknown error'}`, ok: false })
    }
    setSeeding(false)
  }

  async function handleClear() {
    if (!confirm('This will permanently delete all documents whose ID starts with "seed_". Continue?')) return
    setClearing(true); setMsg(null)
    try {
      const result = await clearSeedDataFn({})
      const deleted = (result.data as { deleted: number }).deleted
      setMsg({ text: `Cleared ${deleted} seed document(s).`, ok: true })
    } catch (e: unknown) {
      setMsg({ text: `Error: ${e instanceof Error ? e.message : 'Unknown error'}`, ok: false })
    }
    setClearing(false)
  }

  return (
    <div className="max-w-lg">
      <h2 className="font-kids text-3xl text-wood-dark mb-2">Dev Tools</h2>
      <p className="text-stone-400 font-quick text-sm mb-8">Seed and clear test data in this environment. Safe to run in any environment — all seed documents use <code className="bg-stone-100 px-1 rounded text-xs">seed_</code> prefixed IDs.</p>

      <div className="bg-white rounded-2xl border border-stone-200/70 p-6 space-y-4">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <div className="font-semibold text-stone-800 font-quick text-sm">Seed Database</div>
            <div className="text-xs text-stone-400 font-quick mt-0.5">Writes 4 classes, 17 students, 12 attendance sessions, progress records, homework, quiz results, and announcements.</div>
          </div>
          <button
            onClick={handleSeed}
            disabled={seeding || clearing}
            className="flex-shrink-0 bg-sage-600 text-white font-bold font-quick px-4 py-2 rounded-full text-sm hover:brightness-95 transition disabled:opacity-50">
            {seeding ? 'Seeding…' : 'Seed'}
          </button>
        </div>

        <div className="border-t border-stone-100" />

        <div className="flex items-start gap-4">
          <div className="flex-1">
            <div className="font-semibold text-stone-800 font-quick text-sm">Clear Seed Data</div>
            <div className="text-xs text-stone-400 font-quick mt-0.5">Deletes all documents with IDs starting with <code className="bg-stone-100 px-1 rounded text-xs">seed_</code>. Does not touch real data.</div>
          </div>
          <button
            onClick={handleClear}
            disabled={seeding || clearing}
            className="flex-shrink-0 bg-red-500 text-white font-bold font-quick px-4 py-2 rounded-full text-sm hover:brightness-95 transition disabled:opacity-50">
            {clearing ? 'Clearing…' : 'Clear'}
          </button>
        </div>
      </div>

      {msg && (
        <div className={`mt-4 rounded-xl px-4 py-3 text-sm font-quick font-semibold ${msg.ok ? 'bg-sage-50 text-sage-700 border border-sage-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.text}
        </div>
      )}

      <div className="mt-10">
        <ImportStudentsSection />
      </div>
    </div>
  )
}

function currentWeekRange() {
  const now = new Date()
  const day = now.getDay()
  const diff = day === 0 ? -6 : 1 - day
  const monday = new Date(now)
  monday.setDate(now.getDate() + diff)
  monday.setHours(0, 0, 0, 0)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  const fmt = (d: Date) => d.toISOString().split('T')[0]
  return {
    monday: fmt(monday),
    sunday: fmt(sunday),
    label: monday.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
  }
}

function AttendanceAdminTab() {
  const [classes, setClasses] = useState<AcademyClass[]>([])
  const [selectedClassId, setSelectedClassId] = useState('')
  const [sessions, setSessions] = useState<AttendanceAdminSession[]>([])
  const [loadingClasses, setLoadingClasses] = useState(true)
  const [loadingSessions, setLoadingSessions] = useState(false)
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null)

  // Weekly status
  const [weekStatus, setWeekStatus] = useState<{ cls: AcademyClass; submitted: boolean }[]>([])
  const [loadingWeek, setLoadingWeek] = useState(true)
  const [reminding, setReminding] = useState<string | null>(null) // classId or 'all'
  const [reminderMsg, setReminderMsg] = useState('')

  useEffect(() => {
    async function loadClasses() {
      setLoadingClasses(true)
      const snap = await getDocs(query(collection(db, 'classes'), orderBy('createdAt', 'desc')))
      const loaded = snap.docs.map(d => ({ id: d.id, ...d.data() } as AcademyClass))
      setClasses(loaded)
      setLoadingClasses(false)

      // Load this week's submission status for all classes
      setLoadingWeek(true)
      const { monday, sunday } = currentWeekRange()
      const statuses = await Promise.all(loaded.map(async cls => {
        const attSnap = await getDocs(
          query(collection(db, 'attendance'),
            where('classId', '==', cls.id),
            where('date', '>=', monday),
            where('date', '<=', sunday),
          )
        )
        return { cls, submitted: !attSnap.empty }
      }))
      setWeekStatus(statuses)
      setLoadingWeek(false)
    }
    loadClasses()
  }, [])

  async function remindClass(classId: string) {
    setReminding(classId)
    try {
      const result = await sendAttendanceRemindersFn({ classIds: [classId] })
      const data = result.data as { emailsSent: number }
      setReminderMsg(data.emailsSent > 0 ? 'Reminder sent!' : 'No teacher email found.')
    } catch { setReminderMsg('Failed to send.') }
    setReminding(null)
    setTimeout(() => setReminderMsg(''), 4000)
  }

  async function remindAll() {
    setReminding('all')
    try {
      const result = await sendAttendanceRemindersFn({})
      const data = result.data as { emailsSent: number; teachersReminded: number }
      setReminderMsg(`Reminders sent to ${data.teachersReminded} teacher(s).`)
    } catch { setReminderMsg('Failed to send reminders.') }
    setReminding(null)
    setTimeout(() => setReminderMsg(''), 4000)
  }

  useEffect(() => {
    if (!selectedClassId) { setSessions([]); return }
    async function loadSessions() {
      setLoadingSessions(true)
      const snap = await getDocs(
        query(collection(db, 'attendance'), where('classId', '==', selectedClassId), orderBy('date', 'desc'))
      )
      setSessions(snap.docs.map(d => ({ id: d.id, ...d.data() } as AttendanceAdminSession)))
      setLoadingSessions(false)
    }
    loadSessions()
  }, [selectedClassId])

  function resolveStatus(r: { status?: string; present?: boolean }): string {
    return r.status ?? (r.present ? 'present' : 'absent')
  }

  const totalSessions = sessions.length
  const avgAttendanceRate = totalSessions === 0 ? null : (() => {
    const total = sessions.reduce((sum, sess) => {
      const presentCount = sess.records.filter(r => {
        const st = resolveStatus(r)
        return st === 'present' || st === 'late'
      }).length
      return sum + (sess.records.length > 0 ? presentCount / sess.records.length : 0)
    }, 0)
    return Math.round((total / totalSessions) * 100)
  })()

  return (
    <div>
      <h2 className="font-kids text-3xl text-wood-dark mb-6">Attendance</h2>

      {/* This Week Overview */}
      <div className="bg-white rounded-2xl border border-stone-200/70 p-6 mb-8">
        <div className="flex items-center justify-between gap-4 mb-4 flex-wrap">
          <div>
            <h3 className="font-semibold text-stone-800 font-quick">This Week</h3>
            <p className="text-xs text-stone-400 font-quick">Week of {currentWeekRange().label}</p>
          </div>
          <div className="flex items-center gap-3">
            {reminderMsg && <span className="text-sm font-quick text-sage-600 font-semibold">{reminderMsg}</span>}
            <button
              onClick={remindAll}
              disabled={reminding !== null || weekStatus.every(w => w.submitted)}
              className="bg-wood text-white font-bold font-quick px-4 py-2 rounded-full text-sm hover:brightness-95 transition disabled:opacity-50">
              {reminding === 'all' ? 'Sending…' : 'Remind All Incomplete'}
            </button>
          </div>
        </div>

        {loadingWeek ? (
          <div className="flex justify-center py-6"><div className="w-6 h-6 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" /></div>
        ) : weekStatus.length === 0 ? (
          <p className="text-stone-400 font-quick text-sm">No classes found.</p>
        ) : (
          <div className="space-y-2">
            {weekStatus.map(({ cls, submitted }) => (
              <div key={cls.id} className={`flex items-center gap-4 rounded-xl px-4 py-3 border ${submitted ? 'bg-sage-50 border-sage-200' : 'bg-amber-50 border-amber-200'}`}>
                <span className={`text-sm font-bold flex-shrink-0 ${submitted ? 'text-sage-600' : 'text-amber-600'}`}>
                  {submitted ? '✓' : '!'}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="font-quick text-sm font-semibold text-stone-800">{cls.name}</div>
                  <div className="text-xs text-stone-400 font-quick">{cls.teacherName || 'No teacher assigned'}</div>
                </div>
                <span className={`text-xs font-bold font-quick px-2.5 py-1 rounded-full ${submitted ? 'bg-sage-100 text-sage-700' : 'bg-amber-100 text-amber-700'}`}>
                  {submitted ? 'Submitted' : 'Missing'}
                </span>
                {!submitted && cls.teacherUid && (
                  <button
                    onClick={() => remindClass(cls.id)}
                    disabled={reminding !== null}
                    className="text-xs font-bold font-quick text-wood border border-wood/30 px-3 py-1 rounded-full hover:bg-wood/5 transition disabled:opacity-50 flex-shrink-0">
                    {reminding === cls.id ? 'Sending…' : 'Remind'}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Session History */}
      <div className="mb-6">
        <label className="block text-xs font-semibold text-stone-500 font-quick mb-1">Select Class</label>
        {loadingClasses ? (
          <div className="w-5 h-5 border-2 border-sage-200 border-t-sage-600 rounded-full animate-spin" />
        ) : (
          <select
            value={selectedClassId}
            onChange={e => { setSelectedClassId(e.target.value); setExpandedSessionId(null) }}
            className="rounded-2xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 text-sm font-quick w-full max-w-sm">
            <option value="">— Choose a class —</option>
            {classes.map(cls => (
              <option key={cls.id} value={cls.id}>{cls.name}</option>
            ))}
          </select>
        )}
      </div>

      {selectedClassId && (
        <>
          {loadingSessions ? (
            <div className="flex justify-center py-12"><div className="w-7 h-7 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" /></div>
          ) : sessions.length === 0 ? (
            <div className="bg-stone-50 rounded-2xl border border-stone-200 p-8 text-center text-stone-400 font-quick text-sm">No attendance sessions recorded for this class yet.</div>
          ) : (
            <>
              {/* Stats */}
              <div className="grid grid-cols-2 gap-4 mb-6">
                <div className="bg-white rounded-2xl border border-stone-200/70 px-5 py-4">
                  <div className="text-xs font-semibold text-stone-400 font-quick mb-1">Total Sessions</div>
                  <div className="text-2xl font-bold text-stone-800 font-quick">{totalSessions}</div>
                </div>
                <div className="bg-white rounded-2xl border border-stone-200/70 px-5 py-4">
                  <div className="text-xs font-semibold text-stone-400 font-quick mb-1">Avg Attendance Rate</div>
                  <div className={`text-2xl font-bold font-quick ${avgAttendanceRate !== null && avgAttendanceRate >= 70 ? 'text-sage-700' : 'text-rose-600'}`}>
                    {avgAttendanceRate !== null ? `${avgAttendanceRate}%` : '—'}
                  </div>
                </div>
              </div>

              {/* Session list */}
              <div className="space-y-3">
                {sessions.map(sess => {
                  const counts = { present: 0, late: 0, excused: 0, absent: 0 } as Record<string, number>
                  sess.records.forEach(r => {
                    const st = resolveStatus(r)
                    counts[st] = (counts[st] ?? 0) + 1
                  })
                  const isExpanded = expandedSessionId === sess.id

                  return (
                    <div key={sess.id} className="bg-white rounded-2xl border border-stone-200/70 overflow-hidden">
                      <button
                        onClick={() => setExpandedSessionId(isExpanded ? null : sess.id)}
                        className="w-full px-5 py-4 flex items-center gap-4 hover:bg-stone-50/50 transition text-left">
                        <div className="text-xl flex-shrink-0">📋</div>
                        <div className="flex-1">
                          <div className="font-semibold text-stone-800 font-quick text-sm">{sess.date}</div>
                          <div className="text-xs text-stone-400 font-quick mt-0.5">
                            {counts.present ?? 0} present · {counts.late ?? 0} late · {counts.excused ?? 0} excused · {counts.absent ?? 0} absent
                          </div>
                        </div>
                        <span className="text-xs text-stone-400 font-quick flex-shrink-0">{isExpanded ? '▲' : '▼'}</span>
                      </button>
                      {isExpanded && (
                        <div className="px-5 pb-4 border-t border-stone-100">
                          <div className="space-y-2 mt-3">
                            {sess.records.map(r => {
                              const status = resolveStatus(r)
                              return (
                                <div key={r.studentId} className={`flex items-center gap-3 rounded-xl px-4 py-2.5 border ${
                                  status === 'present' ? 'bg-sage-50 border-sage-200' :
                                  status === 'late' ? 'bg-amber-50 border-amber-200' :
                                  status === 'excused' ? 'bg-stone-50 border-stone-200' :
                                  'bg-rose-50 border-rose-200'
                                }`}>
                                  <span className="font-quick text-sm text-stone-700 flex-1">{r.studentName}</span>
                                  <span className={`text-xs font-bold font-quick px-2.5 py-0.5 rounded-full ${ATT_STATUS_COLORS[status] ?? 'bg-stone-100 text-stone-600'}`}>
                                    {status.charAt(0).toUpperCase() + status.slice(1)}
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

function PaymentsTab() {
  const today = new Date()
  const defaultMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`

  const [selectedMonth, setSelectedMonth] = useState(defaultMonth)
  const [students, setStudents] = useState<Student[]>([])
  const [payments, setPayments] = useState<PaymentRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [sendingReminders, setSendingReminders] = useState(false)
  const [reminderResult, setReminderResult] = useState<string | null>(null)

  const markPaymentFn = httpsCallable(functions, 'markPayment')
  const sendPaymentRemindersFn = httpsCallable(functions, 'sendPaymentReminders')

  async function loadData(month: string) {
    setLoading(true)
    try {
      const [studentsSnap, paymentsSnap] = await Promise.all([
        getDocs(collection(db, 'students')),
        getDocs(query(collection(db, 'payments'), where('month', '==', month))),
      ])
      setStudents(studentsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Student)))
      setPayments(paymentsSnap.docs.map(d => ({ id: d.id, ...d.data() } as PaymentRecord)))
    } catch (err) {
      console.error('Payments loadData error:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadData(selectedMonth) }, [selectedMonth])

  async function handleMarkPayment(student: Student, paid: boolean) {
    setActionLoading(student.id)
    try {
      await markPaymentFn({
        studentId: student.id,
        studentName: `${student.firstName} ${student.lastName}`,
        parentEmail: student.parentEmail ?? '',
        tuitionAmount: student.tuitionAmount ?? 0,
        month: selectedMonth,
        paid,
      })
      await loadData(selectedMonth)
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to update payment.')
    } finally {
      setActionLoading(null)
    }
  }

  async function handleSendReminders() {
    setSendingReminders(true)
    setReminderResult(null)
    try {
      const result = await sendPaymentRemindersFn({ month: selectedMonth })
      const data = result.data as { success: boolean; emailsSent: number }
      setReminderResult(`Reminders sent to ${data.emailsSent} parent${data.emailsSent !== 1 ? 's' : ''}`)
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to send reminders.')
    } finally {
      setSendingReminders(false)
    }
  }

  const paidMap = new Map(payments.map(p => [p.studentId, p]))
  const studentsWithFee = students.filter(s => (s.tuitionAmount ?? 0) > 0)
  const paidCount = studentsWithFee.filter(s => paidMap.has(s.id)).length
  const unpaidCount = studentsWithFee.filter(s => !paidMap.has(s.id)).length
  const totalOutstanding = studentsWithFee
    .filter(s => !paidMap.has(s.id))
    .reduce((sum, s) => sum + (s.tuitionAmount ?? 0), 0)

  const [yearStr, monthStr] = selectedMonth.split('-')
  const monthLabel = new Date(Number(yearStr), Number(monthStr) - 1, 1)
    .toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-kids text-3xl text-wood-dark">Payments</h2>
          <p className="text-sm text-stone-500 font-quick mt-0.5">{monthLabel}</p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <input
            type="month"
            value={selectedMonth}
            onChange={e => { setSelectedMonth(e.target.value); setReminderResult(null) }}
            className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-sm font-quick text-stone-700 focus:outline-none focus:ring-2 focus:ring-sage-400"
          />
          <button
            onClick={handleSendReminders}
            disabled={sendingReminders}
            className="bg-sage-600 text-white font-quick font-semibold text-sm px-4 py-2 rounded-full hover:brightness-95 transition disabled:opacity-60"
          >
            {sendingReminders ? 'Sending…' : 'Send Reminders'}
          </button>
        </div>
      </div>

      {reminderResult && (
        <div className="bg-sage-50 border border-sage-200 text-sage-700 font-quick text-sm rounded-xl px-4 py-3">
          {reminderResult}
        </div>
      )}

      {/* Stats */}
      {!loading && (
        <div className="flex flex-wrap gap-3">
          <div className="bg-white rounded-2xl border border-stone-200 shadow-sm px-5 py-3 text-center min-w-[100px]">
            <div className="text-2xl font-bold text-sage-700 font-kids">{paidCount}</div>
            <div className="text-xs text-stone-500 font-quick mt-0.5">Paid</div>
          </div>
          <div className="bg-white rounded-2xl border border-stone-200 shadow-sm px-5 py-3 text-center min-w-[100px]">
            <div className="text-2xl font-bold text-amber-600 font-kids">{unpaidCount}</div>
            <div className="text-xs text-stone-500 font-quick mt-0.5">Unpaid</div>
          </div>
          <div className="bg-white rounded-2xl border border-stone-200 shadow-sm px-5 py-3 text-center min-w-[140px]">
            <div className="text-2xl font-bold text-rose-600 font-kids">${(totalOutstanding / 100).toFixed(2)}</div>
            <div className="text-xs text-stone-500 font-quick mt-0.5">Total Outstanding</div>
          </div>
        </div>
      )}

      {/* Student list */}
      {loading ? (
        <div className="flex justify-center py-20">
          <div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" />
        </div>
      ) : students.length === 0 ? (
        <div className="text-center py-20 text-stone-400 font-quick">No students found.</div>
      ) : (
        <div className="space-y-3">
          {students.map(student => {
            const hasFee = (student.tuitionAmount ?? 0) > 0
            const payment = paidMap.get(student.id)
            const isPaid = !!payment
            const isActioning = actionLoading === student.id

            return (
              <div key={student.id} className={`bg-white rounded-[20px] border shadow-sm p-5 flex items-center justify-between gap-4 flex-wrap ${hasFee ? 'border-stone-200/70' : 'border-stone-100 opacity-60'}`}>
                <div className="min-w-0">
                  <div className="font-semibold text-stone-800 font-quick">
                    {student.firstName} {student.lastName}
                  </div>
                  <div className="text-sm text-stone-500 font-quick mt-0.5">
                    {student.parentEmail ?? '—'}
                  </div>
                  <div className="text-xs font-quick mt-0.5">
                    {hasFee
                      ? <span className="text-sage-700 font-semibold">${((student.tuitionAmount ?? 0) / 100).toFixed(2)}/mo</span>
                      : <span className="text-stone-400 italic">No fee set — go to Users tab to set a fee</span>
                    }
                  </div>
                </div>
                <div className="flex-shrink-0">
                  {!hasFee ? null : isPaid ? (
                    <button
                      onClick={() => handleMarkPayment(student, false)}
                      disabled={isActioning}
                      className="flex items-center gap-1.5 bg-sage-100 text-sage-700 border border-sage-200 font-quick font-semibold text-sm px-3 py-1.5 rounded-full hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition disabled:opacity-60"
                      title="Click to unmark as paid"
                    >
                      {isActioning ? (
                        <span className="w-4 h-4 border-2 border-sage-300 border-t-sage-600 rounded-full animate-spin inline-block" />
                      ) : (
                        <>
                          <span>✓ Paid</span>
                          <span className="text-xs font-normal text-sage-500">
                            {new Date(payment.paidAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                          </span>
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      onClick={() => handleMarkPayment(student, true)}
                      disabled={isActioning}
                      className="bg-stone-100 text-stone-500 border border-stone-200 font-quick font-semibold text-sm px-3 py-1.5 rounded-full hover:bg-sage-50 hover:text-sage-700 hover:border-sage-200 transition disabled:opacity-60"
                    >
                      {isActioning ? (
                        <span className="w-4 h-4 border-2 border-stone-300 border-t-stone-500 rounded-full animate-spin inline-block" />
                      ) : 'Mark Paid'}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ── Overview Tab ─────────────────────────────────────────────────────────────

interface TaskStatus {
  attendance: boolean
  homework: boolean
  quran: boolean
  qaidah: boolean
  quiz: boolean
  reportsSubmitted: number
  reportsTotal: number
}

function OverviewTab() {
  const today = new Date()
  const week = isoWeek(today)
  const [weekStart, weekEnd] = weekMondaySunday(week)
  const month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  const quarter = currentQuarterStr()

  const [classes, setClasses] = useState<AcademyClass[]>([])
  const [taskMap, setTaskMap] = useState<Record<string, TaskStatus>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { loadOverview() }, [])

  async function loadOverview() {
    setLoading(true)
    setError(null)
    try {
      const classesSnap = await getDocs(collection(db, 'classes'))
      const allClasses = classesSnap.docs.map(d => ({ id: d.id, ...d.data() } as AcademyClass))
      setClasses(allClasses)
      if (allClasses.length === 0) { setLoading(false); return }

      const classIds = allClasses.map(c => c.id)
      // Firestore 'in' supports up to 30 items; fine for a school's class count
      const [studentsSnap, attendanceSnap, hwSnap, quranSnap, qaidahSnap, quizSnap, reportsSnap] =
        await Promise.all([
          getDocs(collection(db, 'students')),
          getDocs(query(collection(db, 'attendance'), where('date', '>=', weekStart), where('date', '<=', weekEnd))),
          getDocs(query(collection(db, 'isHomework'), where('week', '==', week))),
          getDocs(query(collection(db, 'quranProgress'), where('classId', 'in', classIds))),
          getDocs(query(collection(db, 'qaidahProgress'), where('classId', 'in', classIds))),
          getDocs(query(collection(db, 'isQuizProgress'), where('classId', 'in', classIds))),
          getDocs(query(collection(db, 'quarterlyReports'), where('quarter', '==', quarter))),
        ])

      const students = studentsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Student))
      const map: Record<string, TaskStatus> = {}

      for (const cls of allClasses) {
        const studentCount = students.filter(s => (s.classIds ?? []).includes(cls.id)).length

        map[cls.id] = {
          attendance: attendanceSnap.docs.some(d => d.data().classId === cls.id),
          homework:   hwSnap.docs.some(d => d.data().classId === cls.id),
          quran:      quranSnap.docs.some(d => d.data().classId === cls.id && (d.data().updatedAt ?? '') >= weekStart),
          qaidah:     qaidahSnap.docs.some(d => d.data().classId === cls.id && (d.data().updatedAt ?? '') >= weekStart),
          quiz:       quizSnap.docs.some(d =>
            d.data().classId === cls.id &&
            ((d.data().results ?? []) as { month: string }[]).some(r => r.month === month)
          ),
          reportsSubmitted: reportsSnap.docs.filter(d => d.data().classId === cls.id && d.data().status === 'submitted').length,
          reportsTotal: studentCount,
        }
      }

      setTaskMap(map)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overview')
    } finally {
      setLoading(false)
    }
  }

  const done = 'bg-sage-100 text-sage-700'
  const pending = 'bg-rose-50 text-rose-500'
  const neutral = 'bg-stone-100 text-stone-400'

  function Chip({ ok, label, neutral: isNeutral }: { ok: boolean; label: string; neutral?: boolean }) {
    return (
      <span className={`inline-flex items-center gap-1 text-xs font-quick font-semibold px-2.5 py-1 rounded-full ${isNeutral ? neutral : ok ? done : pending}`}>
        {isNeutral ? '—' : ok ? '✓' : '✗'} {label}
      </span>
    )
  }

  return (
    <div>
      <div className="mb-6">
        <h2 className="font-kids text-3xl text-wood-dark">Teacher Task Overview</h2>
        <p className="text-stone-500 text-sm font-quick mt-1">
          Week {week} · {month} · {quarter}
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" />
        </div>
      ) : error ? (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-6 text-rose-700 font-quick text-sm">
          <p className="font-semibold mb-1">Failed to load overview</p>
          <p className="text-xs text-rose-500 font-mono break-all">{error}</p>
          <button onClick={loadOverview} className="mt-3 text-xs font-bold underline hover:no-underline">Retry</button>
        </div>
      ) : classes.length === 0 ? (
        <div className="bg-stone-50 rounded-2xl border border-stone-200 p-8 text-center text-stone-400 font-quick text-sm">
          No classes found.
        </div>
      ) : (
        <div className="space-y-3">
          {classes.map(cls => {
            const s = taskMap[cls.id]
            if (!s) return null
            const reportsAllSubmitted = s.reportsTotal > 0 && s.reportsSubmitted === s.reportsTotal
            const reportsLabel = s.reportsTotal > 0 ? `Reports ${s.reportsSubmitted}/${s.reportsTotal}` : 'Reports'
            return (
              <div key={cls.id} className="bg-white rounded-[20px] border border-stone-200/70 shadow-sm px-5 py-4">
                <div className="flex items-baseline gap-2 mb-3">
                  <span className="font-semibold text-stone-800 font-quick text-sm">{cls.name}</span>
                  <span className="text-xs text-stone-400 font-quick">{cls.teacherName}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Chip ok={s.attendance} label="Attendance" />
                  <Chip ok={s.homework}   label="Homework" />
                  <Chip ok={s.quran}      label="Qur'an" />
                  <Chip ok={s.qaidah}     label="Qa'idah" />
                  <Chip ok={s.quiz}       label="Quiz" />
                  <Chip ok={reportsAllSubmitted} label={reportsLabel} neutral={s.reportsTotal === 0} />
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="mt-6 flex flex-wrap gap-2 items-center text-xs font-quick text-stone-400">
        <span className={`px-2.5 py-1 rounded-full font-semibold ${done}`}>✓ Done</span>
        <span className={`px-2.5 py-1 rounded-full font-semibold ${pending}`}>✗ Pending</span>
        <span className="ml-1">Attendance, Homework, Qur'an, Qa'idah refresh weekly · Quiz monthly · Reports per quarter</span>
      </div>
    </div>
  )
}

// ── Islamic Studies Assignments (global, admin-managed) ───────────────────────

function islamicStudiesWeekLabel(w: string): string {
  const [mon, sun] = weekMondaySunday(w)
  const fmt = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return `${fmt(mon)} – ${fmt(sun)}`
}

function islamicStudiesShiftWeek(w: string, delta: number): string {
  const [mon] = weekMondaySunday(w)
  const d = new Date(mon + 'T00:00:00')
  d.setDate(d.getDate() + delta * 7)
  return isoWeek(d)
}

function IslamicStudiesTab() {
  const [week, setWeek] = useState(isoWeek(new Date()))
  const [assignment, setAssignment] = useState<ISHomeworkAssignment | null>(null)
  const [form, setForm] = useState({ title: '', description: '' })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    async function load() {
      setLoading(true)
      const snap = await getDoc(doc(db, 'isAssignments', week))
      if (snap.exists()) {
        const a = { id: snap.id, ...snap.data() } as ISHomeworkAssignment
        setAssignment(a)
        setForm({ title: a.title, description: a.description })
      } else {
        setAssignment(null)
        setForm({ title: '', description: '' })
      }
      setLoading(false)
    }
    load()
  }, [week])

  async function handleSave() {
    if (!form.title.trim()) return
    setSaving(true)
    const now = new Date().toISOString()
    const data: Omit<ISHomeworkAssignment, 'id'> = {
      week,
      title: form.title.trim(),
      description: form.description.trim(),
      createdAt: assignment?.createdAt ?? now,
      createdBy: 'admin',
      createdByName: 'Admin',
    }
    await setDoc(doc(db, 'isAssignments', week), data)
    setAssignment({ id: week, ...data })
    setSaving(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 3000)
  }

  return (
    <div className="max-w-xl">
      <h2 className="font-kids text-2xl text-wood-dark mb-1">Islamic Studies</h2>
      <p className="text-sm font-quick text-stone-500 mb-6">Post the weekly IS assignment — visible to all teachers and parents.</p>

      <div className="flex items-center gap-3 mb-6">
        <button onClick={() => setWeek(w => islamicStudiesShiftWeek(w, -1))} className="w-8 h-8 rounded-full border border-stone-200 flex items-center justify-center text-stone-500 hover:bg-stone-50 transition">‹</button>
        <span className="font-quick text-sm font-semibold text-stone-700 flex-1 text-center">{islamicStudiesWeekLabel(week)}</span>
        <button onClick={() => setWeek(w => islamicStudiesShiftWeek(w, 1))} className="w-8 h-8 rounded-full border border-stone-200 flex items-center justify-center text-stone-500 hover:bg-stone-50 transition">›</button>
      </div>

      {loading ? (
        <div className="flex justify-center py-10"><div className="w-7 h-7 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" /></div>
      ) : (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-stone-500 font-quick mb-1">Assignment Title</label>
            <input
              value={form.title}
              onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
              placeholder="e.g. Chapter 4 Review — The Five Pillars"
              className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-400 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-500 font-quick mb-1">Description (optional)</label>
            <textarea
              value={form.description}
              onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
              placeholder="Pages to read, topics to study, etc."
              rows={3}
              className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-stone-800 focus:outline-none focus:ring-2 focus:ring-amber-400 text-sm resize-none"
            />
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={handleSave}
              disabled={saving || !form.title.trim()}
              className="bg-amber-500 text-white font-bold font-quick px-6 py-2.5 rounded-full text-sm hover:brightness-95 transition disabled:opacity-60">
              {saving ? 'Saving…' : assignment ? 'Update Assignment' : 'Post Assignment'}
            </button>
            {saved && <span className="text-sm text-amber-700 font-quick font-semibold">Saved!</span>}
            {assignment && !saved && <span className="text-xs text-stone-400 font-quick">Posted · visible to teachers & parents</span>}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Admin Root ────────────────────────────────────────────────────────────────

export default function Admin() {
  const [user, setUser] = useState<User | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [authLoading, setAuthLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<'events' | 'classes' | 'users' | 'registrations' | 'content' | 'contact' | 'payments' | 'attendance' | 'devtools' | 'overview' | 'islamicStudies'>('events')
  const [pendingCount, setPendingCount] = useState(0)
  const [events, setEvents] = useState<AcademyEvent[]>([])
  const [editing, setEditing] = useState<Partial<AcademyEvent> | null>(null)
  const [deleting, setDeleting] = useState<AcademyEvent | null>(null)
  const [viewingRegsEvent, setViewingRegsEvent] = useState<AcademyEvent | null>(null)

  useEffect(() => {
    return onAuthStateChanged(auth, async u => {
      setUser(u)
      if (u) {
        const token = await u.getIdTokenResult()
        setIsAdmin(token.claims['role'] === 'admin')
      } else {
        setIsAdmin(false)
      }
      setAuthLoading(false)
    })
  }, [])

  useEffect(() => {
    if (user && isAdmin) {
      loadEvents()
      // Load pending registration count for badge (family + child requests)
      Promise.all([
        getDocs(query(collection(db, 'registrations'), where('status', '==', 'pending'))),
        getDocs(query(collection(db, 'childRequests'), where('status', '==', 'pending'))),
      ]).then(([regSnap, crSnap]) => setPendingCount(regSnap.size + crSnap.size))
        .catch(() => {})
    }
  }, [user, isAdmin])

  async function loadEvents() {
    const q = query(collection(db, 'events'), orderBy('createdAt', 'desc'))
    const snap = await getDocs(q)
    setEvents(snap.docs.map(d => ({ id: d.id, ...d.data() } as AcademyEvent)))
  }

  async function handleSave(data: Omit<AcademyEvent, 'id'>) {
    const clean: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(data)) {
      if (v !== undefined && v !== '') clean[k] = v
    }
    if (!clean.eventDate) delete clean.eventDate
    if (!clean.eventEndDate) delete clean.eventEndDate
    await setDoc(doc(db, 'events', data.slug), clean)
    await loadEvents()
    setEditing(null)
  }

  async function handleDelete(event: AcademyEvent) {
    await deleteDoc(doc(db, 'events', event.slug))
    await loadEvents()
    setDeleting(null)
  }

  async function handleTogglePublish(event: AcademyEvent) {
    await setDoc(doc(db, 'events', event.slug), { ...event, published: !event.published })
    setEvents(prev => prev.map(e => e.id === event.id ? { ...e, published: !e.published } : e))
  }

  if (authLoading) {
    return (
      <div className="bg-cream min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-sage-200 border-t-sage-600 rounded-full animate-spin" />
      </div>
    )
  }

  if (!user) { window.location.href = '/login'; return null }

  if (!isAdmin) {
    return (
      <div className="bg-cream min-h-screen flex flex-col items-center justify-center gap-4 font-body text-center px-6">
        <div className="text-5xl">🔒</div>
        <h1 className="font-kids text-3xl text-wood-dark">Access Denied</h1>
        <p className="text-stone-500 text-sm max-w-xs">
          Your account doesn't have admin access. Contact the academy if you think this is a mistake.
        </p>
        <button onClick={() => signOut(auth)}
          className="font-quick text-sm font-semibold text-rose-600 hover:underline mt-2">
          Sign Out
        </button>
      </div>
    )
  }

  const TABS: { id: typeof activeTab; label: string; icon: string }[] = [
    { id: 'events',         label: 'Events',           icon: '📅' },
    { id: 'classes',        label: 'Classes',          icon: '🏫' },
    { id: 'registrations',  label: 'Registrations',    icon: '📋' },
    { id: 'users',          label: 'Users',            icon: '👥' },
    { id: 'attendance',     label: 'Attendance',       icon: '✅' },
    { id: 'islamicStudies', label: 'Islamic Studies',  icon: '📖' },
    { id: 'overview',       label: 'Overview',         icon: '📊' },
    { id: 'content',        label: 'Content',          icon: '✏️' },
    { id: 'contact',        label: 'Contact',          icon: '✉️' },
    { id: 'payments',       label: 'Payments',         icon: '💳' },
    { id: 'devtools',       label: 'Dev Tools',        icon: '🛠️' },
  ]

  return (
    <div className="bg-cream min-h-screen font-body flex">

      {/* ── Sidebar (desktop) ───────────────────────────────────────────── */}
      <aside className="hidden sm:flex flex-col w-52 shrink-0 sticky top-0 h-screen border-r border-stone-200/70 bg-white/80 backdrop-blur z-40">
        {/* Logo */}
        <div className="px-5 h-16 flex items-center gap-3 border-b border-stone-100 shrink-0">
          <img src="/logo.png" alt="" className="w-8 h-8 rounded-lg object-contain bg-white p-0.5 shadow-sm" />
          <span className="font-kids text-lg text-wood-dark">Admin</span>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-0.5">
          {TABS.map(t => (
            <button
              key={t.id}
              onClick={() => { setActiveTab(t.id); setEditing(null) }}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-sm font-semibold font-quick transition flex items-center gap-2.5 ${
                activeTab === t.id
                  ? 'bg-sage-50 text-sage-700'
                  : 'text-stone-500 hover:bg-stone-100 hover:text-stone-700'
              }`}
            >
              <span className="text-base leading-none">{t.icon}</span>
              {t.label}
              {t.id === 'registrations' && pendingCount > 0 && (
                <span className="ml-auto bg-amber-500 text-white text-xs font-bold rounded-full w-4 h-4 flex items-center justify-center leading-none shrink-0">
                  {pendingCount}
                </span>
              )}
            </button>
          ))}
        </nav>

        {/* Footer */}
        <div className="px-3 py-4 border-t border-stone-100 space-y-0.5 shrink-0">
          <a href="/" className="block px-3 py-2 text-sm font-quick font-semibold text-stone-400 hover:text-sage-700 rounded-xl hover:bg-stone-50 transition">
            ← View Site
          </a>
          <a href="/portal/teacher" className="block px-3 py-2 text-sm font-quick font-semibold text-stone-400 hover:text-sage-700 rounded-xl hover:bg-stone-50 transition">
            ← Teacher Portal
          </a>
          <a href="/portal/parent" className="block px-3 py-2 text-sm font-quick font-semibold text-stone-400 hover:text-sage-700 rounded-xl hover:bg-stone-50 transition">
            ← Parent Portal
          </a>
          <button onClick={() => signOut(auth)}
            className="w-full text-left px-3 py-2 text-sm font-quick font-semibold text-stone-400 hover:text-rose-600 rounded-xl hover:bg-stone-50 transition">
            Sign Out
          </button>
        </div>
      </aside>

      {/* ── Right column ────────────────────────────────────────────────── */}
      <div className="flex-1 min-w-0 flex flex-col">

        {/* Mobile header */}
        <header className="sm:hidden sticky top-0 z-50 bg-cream/95 backdrop-blur border-b border-stone-200/70 shrink-0">
          <div className="px-4 h-14 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <img src="/logo.png" alt="" className="w-7 h-7 rounded-lg object-contain bg-white p-0.5 shadow-sm" />
              <span className="font-kids text-base text-wood-dark">Admin</span>
            </div>
            <div className="flex items-center gap-3">
              <a href="/" className="text-xs font-quick font-semibold text-stone-500 hover:text-sage-700 transition whitespace-nowrap">View Site</a>
              <button onClick={() => signOut(auth)}
                className="text-xs font-quick font-semibold text-stone-500 hover:text-rose-600 transition whitespace-nowrap">
                Sign Out
              </button>
            </div>
          </div>
          <div className="px-4 pb-3">
            <select
              value={activeTab}
              onChange={e => { setActiveTab(e.target.value as typeof activeTab); setEditing(null) }}
              className="w-full rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-semibold font-quick text-stone-700 focus:outline-none focus:ring-2 focus:ring-sage-400 appearance-none"
              style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%23888' d='M6 8L1 3h10z'/%3E%3C/svg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 14px center' }}
              aria-label="Admin section"
            >
              {TABS.map(t => (
                <option key={t.id} value={t.id}>
                  {t.label}{t.id === 'registrations' && pendingCount > 0 ? ` (${pendingCount})` : ''}
                </option>
              ))}
            </select>
          </div>
        </header>

        <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-10">
          {activeTab === 'events' ? (
            editing ? (
              <div>
                <button onClick={() => setEditing(null)}
                  className="text-sm font-quick font-semibold text-stone-500 hover:text-sage-700 transition mb-6">
                  ← Back to events
                </button>
                <h2 className="font-kids text-3xl text-wood-dark mb-8">
                  {editing.id ? 'Edit Event' : 'New Event'}
                </h2>
              <EventForm initial={editing} onSave={handleSave} onCancel={() => setEditing(null)} />
            </div>
          ) : (
            <EventList
              events={events}
              onNew={() => setEditing({})}
              onEdit={setEditing}
              onDelete={setDeleting}
              onTogglePublish={handleTogglePublish}
              onViewRegistrations={setViewingRegsEvent}
            />
          )
        ) : activeTab === 'classes' ? (
          <ClassesTab />
        ) : activeTab === 'registrations' ? (
          <RegistrationsTab />
        ) : activeTab === 'users' ? (
          <UsersTab />
        ) : activeTab === 'attendance' ? (
          <AttendanceAdminTab />
        ) : activeTab === 'islamicStudies' ? (
          <IslamicStudiesTab />
        ) : activeTab === 'devtools' ? (
          <DevToolsTab />
        ) : activeTab === 'contact' ? (
          <ContactSubmissionsTab />
        ) : activeTab === 'payments' ? (
          <PaymentsTab />
        ) : activeTab === 'overview' ? (
          <OverviewTab />
        ) : (
          <ContentTab />
        )}
        </main>

      </div>{/* end right column */}

      {deleting && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center px-6">
          <div className="bg-white rounded-[28px] shadow-2xl border border-stone-200 p-8 max-w-sm w-full text-center">
            <div className="text-4xl mb-4">⚠️</div>
            <h3 className="font-kids text-2xl text-wood-dark mb-2">Delete event?</h3>
            <p className="text-stone-500 text-sm mb-6">
              "<strong>{deleting.title}</strong>" will be permanently deleted.
            </p>
            <div className="flex gap-3">
              <button onClick={() => handleDelete(deleting)}
                className="flex-1 bg-rose-600 text-white font-bold font-quick py-3 rounded-full hover:brightness-95 transition">
                Delete
              </button>
              <button onClick={() => setDeleting(null)}
                className="flex-1 border border-stone-200 text-stone-600 font-quick font-semibold py-3 rounded-full hover:bg-stone-50 transition">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {viewingRegsEvent && (
        <EventRegistrationsModal
          event={viewingRegsEvent}
          onClose={() => setViewingRegsEvent(null)}
        />
      )}
    </div>
  )
}
