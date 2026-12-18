import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import type { FormField } from '../types/event'

// ── Types ────────────────────────────────────────────────────────────────────

export interface ChildData {
  name: string
  dob: string
  age: string
  allergies: string
  epipen: 'No' | 'Yes'
  epipenDetails: string
  other: string
}

export interface EventRegistrationData {
  parentName: string
  parentPhone: string
  parentEmail: string
  numChildren: number
  children: ChildData[]
  emergencyName: string
  emergencyRelationship: string
  emergencyPhone: string
  authorizedPickup: string
  unauthorizedPickup: string
  photoConsent: string
  waiverConsent: boolean
  medicalAuthConsent: boolean
  behaviorConsent: boolean
  refundConsent: boolean
  signatureName: string
  signatureDate: string
  answers: Record<string, string | boolean>
}

interface EventRegistrationModalProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (data: EventRegistrationData) => Promise<void>
  onNumChildrenChange?: (n: number) => void
  eventTitle: string
  tierLabel: string
  amount: number
  formFields: FormField[]
}

// ── Constants ────────────────────────────────────────────────────────────────

const WAIVER_TEXT = `I understand that participation in this event may involve ordinary risks associated with children's activities, including the use of art materials, movement, games, food service, and interaction with other children. I voluntarily authorize my child/children to participate and accept the ordinary and inherent risks associated with these activities. To the fullest extent permitted by law, I release and hold harmless Anas ibn Malik Academy and its directors, teachers, staff members, volunteers, and representatives from claims arising from these ordinary and inherent risks. I understand that I am responsible for informing Anas ibn Malik Academy of any allergies, dietary restrictions, medical conditions, behavioral concerns, or accommodations relevant to my child's participation. This release does not apply to gross negligence, willful misconduct, or any responsibility that cannot legally be waived.`

const MEDICAL_AUTH_TEXT = `If I cannot be reached during an emergency, I authorize Anas ibn Malik Academy staff to contact emergency medical services and obtain reasonably necessary emergency care for my child. I understand that I am responsible for any medical expenses incurred. I understand that academy staff may not administer medication unless the medication, written instructions, and any required authorization have been provided in advance.`

const BEHAVIOR_TEXT = `Children are expected to follow staff instructions and behave safely and respectfully. If a child's behavior creates a significant or ongoing safety concern, the parent or guardian may be contacted and required to pick up the child early. Early pickup due to behavioral or safety concerns does not qualify for a refund.`

const REFUND_TEXT = `All sales are final. Registration fees are nonrefundable, including in cases of absence, illness, scheduling conflicts, late arrival, early pickup, or failure to attend. If Anas ibn Malik Academy cancels the event, registered families will be contacted regarding a refund or event credit.`

// ── Shared input class ───────────────────────────────────────────────────────

const INPUT_CLASS =
  'w-full border border-stone-200 rounded-xl px-4 py-2.5 text-sm font-quick text-stone-800 bg-white focus:outline-none focus:ring-2 focus:ring-sage-400 placeholder:text-stone-300'

const LABEL_CLASS =
  'block text-xs font-bold uppercase tracking-widest text-stone-400 font-quick mb-1.5'

const SECTION_TITLE_CLASS =
  'text-xs font-bold uppercase tracking-widest text-teal-700 font-quick border-b border-stone-100 pb-2.5 mb-4'

const WAIVER_BOX_CLASS =
  'bg-stone-50 border border-stone-200 rounded-xl p-4 max-h-36 overflow-y-auto text-xs text-stone-500 leading-relaxed mb-3 font-quick'

// ── Helper: today's date ─────────────────────────────────────────────────────

function todayISO() {
  return new Date().toISOString().split('T')[0]
}

function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 10)
  if (digits.length <= 3) return digits
  if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`
}

function emptyChild(): ChildData {
  return { name: '', dob: '', age: '', allergies: '', epipen: 'No', epipenDetails: '', other: '' }
}

function emptyFormData(): EventRegistrationData {
  return {
    parentName: '',
    parentPhone: '',
    parentEmail: '',
    numChildren: 1,
    children: [emptyChild()],
    emergencyName: '',
    emergencyRelationship: '',
    emergencyPhone: '',
    authorizedPickup: '',
    unauthorizedPickup: '',
    photoConsent: '',
    waiverConsent: false,
    medicalAuthConsent: false,
    behaviorConsent: false,
    refundConsent: false,
    signatureName: '',
    signatureDate: todayISO(),
    answers: {},
  }
}

// ── Step Indicator ───────────────────────────────────────────────────────────

function StepIndicator({ step }: { step: 1 | 2 }) {
  return (
    <div className="flex items-center justify-center gap-0 mt-4 mb-1">
      {/* Step 1 circle */}
      <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold font-quick border-2 transition-all ${
        step === 1
          ? 'bg-white text-teal-700 border-white'
          : 'bg-teal-500 text-white border-teal-400'
      }`}>
        {step === 2 ? '✓' : '1'}
      </div>
      {/* Line */}
      <div className={`w-16 h-0.5 transition-all ${step === 2 ? 'bg-teal-400' : 'bg-white/30'}`} />
      {/* Step 2 circle */}
      <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold font-quick border-2 transition-all ${
        step === 2
          ? 'bg-white text-teal-700 border-white'
          : 'bg-white/20 text-white/60 border-white/30'
      }`}>
        2
      </div>
      {/* Labels */}
    </div>
  )
}

// ── Child Box ────────────────────────────────────────────────────────────────

function ChildBox({
  index,
  data,
  onChange,
}: {
  index: number
  data: ChildData
  onChange: (updated: ChildData) => void
}) {
  function set<K extends keyof ChildData>(key: K, value: ChildData[K]) {
    onChange({ ...data, [key]: value })
  }

  return (
    <div className="bg-stone-50/50 border border-stone-200 rounded-2xl p-4 mb-4">
      <p className="text-xs font-bold uppercase tracking-widest text-teal-700 font-quick mb-3">
        Child {index + 1}
      </p>

      <div className="space-y-3">
        {/* Name */}
        <div>
          <label className={LABEL_CLASS}>
            Child's Full Name <span className="text-rose-500">*</span>
          </label>
          <input
            type="text"
            name={`child-name-${index}`}
            autoComplete="off"
            required
            value={data.name}
            onChange={e => set('name', e.target.value)}
            placeholder="First and last name"
            className={INPUT_CLASS}
          />
        </div>

        {/* DOB — auto-calculates age */}
        <div>
          <label className={LABEL_CLASS}>
            Date of Birth <span className="text-rose-500">*</span>
          </label>
          <input
            type="date"
            name={`child-dob-${index}`}
            required
            value={data.dob}
            onChange={e => {
              const dob = e.target.value
              let age = ''
              if (dob) {
                const [y, m, d] = dob.split('-').map(Number)
                const today = new Date()
                let a = today.getFullYear() - y
                if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) a--
                age = a > 0 ? String(a) : ''
              }
              onChange({ ...data, dob, age })
            }}
            className={INPUT_CLASS}
          />
          {data.age && (
            <p className="text-xs text-stone-400 font-quick mt-1">{data.age} years old</p>
          )}
        </div>

        {/* Allergies */}
        <div>
          <label className={LABEL_CLASS}>
            Allergies, Dietary Restrictions, Medical Conditions{' '}
            <span className="text-rose-500">*</span>
          </label>
          <p className="text-xs text-stone-400 font-quick mb-1.5">
            Please enter 'None' if no known allergies or medical conditions.
          </p>
          <textarea
            name={`child-allergies-${index}`}
            required
            value={data.allergies}
            onChange={e => set('allergies', e.target.value)}
            rows={2}
            className={INPUT_CLASS + ' resize-none'}
          />
        </div>

        {/* EpiPen */}
        <div>
          <label className={LABEL_CLASS}>
            Does your child carry an EpiPen or inhaler?{' '}
            <span className="text-rose-500">*</span>
          </label>
          <div className="flex items-center gap-6 mt-1">
            {(['No', 'Yes'] as const).map(val => (
              <label key={val} className="flex items-center gap-2 cursor-pointer text-sm font-quick text-stone-700">
                <input
                  type="radio"
                  name={`epipen-${index}`}
                  value={val}
                  checked={data.epipen === val}
                  onChange={() => set('epipen', val)}
                  className="accent-teal-600"
                  required
                />
                {val}
              </label>
            ))}
          </div>
          {data.epipen === 'Yes' && (
            <div className="mt-3">
              <label className={LABEL_CLASS}>
                Please explain what medication <span className="text-rose-500">*</span>
              </label>
              <textarea
                required
                value={data.epipenDetails}
                onChange={e => set('epipenDetails', e.target.value)}
                rows={2}
                placeholder="Describe the medication and when it is used"
                className={INPUT_CLASS + ' resize-none mt-1'}
              />
            </div>
          )}
        </div>

        {/* Other */}
        <div>
          <label className={LABEL_CLASS}>
            Anything else we should know?{' '}
            <span className="text-stone-300 normal-case font-normal">(optional)</span>
          </label>
          <textarea
            value={data.other}
            onChange={e => set('other', e.target.value)}
            rows={2}
            className={INPUT_CLASS + ' resize-none'}
          />
        </div>
      </div>
    </div>
  )
}

// ── Main Component ───────────────────────────────────────────────────────────

export default function EventRegistrationModal({
  isOpen,
  onClose,
  onSubmit,
  onNumChildrenChange,
  eventTitle,
  tierLabel,
  amount,
  formFields,
}: EventRegistrationModalProps) {
  const [step, setStep] = useState<1 | 2>(1)
  const [formData, setFormData] = useState<EventRegistrationData>(emptyFormData)
  const [confirmAccurate, setConfirmAccurate] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  // Reset when modal opens
  useEffect(() => {
    if (isOpen) {
      setStep(1)
      setFormData(emptyFormData())
      setConfirmAccurate(false)
      setSubmitting(false)
    }
  }, [isOpen])

  if (!isOpen) return null

  const dollarsLabel = `$${(amount / 100).toFixed(2)}`

  function setField<K extends keyof EventRegistrationData>(key: K, value: EventRegistrationData[K]) {
    setFormData(prev => ({ ...prev, [key]: value }))
  }

  function setChildField(index: number, updated: ChildData) {
    setFormData(prev => {
      const children = [...prev.children]
      children[index] = updated
      return { ...prev, children }
    })
  }

  function setAnswer(id: string, value: string | boolean) {
    setFormData(prev => ({ ...prev, answers: { ...prev.answers, [id]: value } }))
  }

  function handleNumChildrenChange(n: number) {
    setFormData(prev => {
      const children = [...prev.children]
      while (children.length < n) children.push(emptyChild())
      return { ...prev, numChildren: n, children }
    })
    onNumChildrenChange?.(n)
  }

  function handleContinue() {
    // HTML5 validation
    if (formRef.current && !formRef.current.reportValidity()) return

    // Manual checks
    if (!formData.photoConsent) {
      alert('Please select your photography permission preference.')
      return
    }
    if (!formData.waiverConsent) {
      alert('Please agree to the Participation Waiver and Release.')
      return
    }
    if (!formData.medicalAuthConsent) {
      alert('Please agree to the Emergency Medical Authorization.')
      return
    }
    if (!formData.behaviorConsent) {
      alert('Please agree to the Behavior and Safety Policy.')
      return
    }
    if (!formData.refundConsent) {
      alert('Please acknowledge the Refund and Attendance Policy.')
      return
    }

    setStep(2)
    // Scroll panel back to top
    setTimeout(() => {
      const panel = document.getElementById('reg-modal-panel')
      if (panel) panel.scrollTop = 0
    }, 50)
  }

  async function handleSubmit() {
    if (!confirmAccurate) {
      alert('Please confirm that the information provided is accurate.')
      return
    }
    setSubmitting(true)
    try {
      await onSubmit(formData)
    } catch {
      alert('Something went wrong. Please try again.')
      setSubmitting(false)
    }
  }

  const activeChildren = formData.children.slice(0, formData.numChildren)

  const modal = (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-wood-dark/60 backdrop-blur-sm" onClick={onClose} />

      {/* Panel */}
      <div
        id="reg-modal-panel"
        className="relative w-full max-w-xl bg-cream rounded-[28px] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className="wood-texture text-white px-6 py-4 flex-shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-widest text-amber-200 font-quick truncate">{eventTitle}</p>
              <p className="font-kids text-base mt-0.5">{tierLabel}</p>
            </div>
            <div className="text-right flex-shrink-0">
              <p className="text-[10px] text-stone-300 font-quick">Total</p>
              <p className="font-bold text-xl">{dollarsLabel}</p>
            </div>
          </div>
          <StepIndicator step={step} />
          <div className="flex justify-between text-[10px] font-quick text-white/70 mt-1 px-0.5">
            <span className={step === 1 ? 'text-white font-bold' : 'text-teal-300'}>
              {step === 2 ? '✓ ' : ''}Registration Info
            </span>
            <span className={step === 2 ? 'text-white font-bold' : ''}>
              Review &amp; Payment
            </span>
          </div>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 px-6 py-5">
          {step === 1 ? (
            <form ref={formRef} onSubmit={e => e.preventDefault()} noValidate>

              {/* ── Parent/Guardian ── */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                <p className={SECTION_TITLE_CLASS}>Parent / Guardian Information</p>
                <div className="space-y-3">
                  <div>
                    <label className={LABEL_CLASS}>
                      Full Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      name="parentName"
                      required
                      value={formData.parentName}
                      onChange={e => setField('parentName', e.target.value)}
                      placeholder="Parent or guardian's full name"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>
                      Phone Number <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="tel"
                      name="parentPhone"
                      required
                      value={formData.parentPhone}
                      onChange={e => setField('parentPhone', formatPhone(e.target.value))}
                      placeholder="(555) 000-0000"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>
                      Email Address <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="email"
                      name="parentEmail"
                      required
                      value={formData.parentEmail}
                      onChange={e => setField('parentEmail', e.target.value)}
                      placeholder="you@example.com"
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
              </div>

              {/* ── Number of Children ── */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                <p className={SECTION_TITLE_CLASS}>Number of Children Registering</p>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleNumChildrenChange(Math.max(1, formData.numChildren - 1))}
                    className="w-10 h-10 rounded-full border-2 border-stone-200 text-stone-500 font-bold text-lg hover:border-teal-400 hover:text-teal-600 transition flex items-center justify-center flex-shrink-0"
                  >−</button>
                  <div className="flex-1 text-center">
                    <span className="font-kids text-2xl text-stone-800">{formData.numChildren}</span>
                    <span className="text-sm text-stone-500 font-quick ml-2">{formData.numChildren === 1 ? 'Child' : 'Children'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleNumChildrenChange(Math.min(10, formData.numChildren + 1))}
                    className="w-10 h-10 rounded-full border-2 border-stone-200 text-stone-500 font-bold text-lg hover:border-teal-400 hover:text-teal-600 transition flex items-center justify-center flex-shrink-0"
                  >+</button>
                </div>
              </div>

              {/* ── Child Information ── */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                <p className={SECTION_TITLE_CLASS}>Child Information</p>
                {Array.from({ length: formData.numChildren }, (_, i) => i).map(i => (
                  <ChildBox
                    key={i}
                    index={i}
                    data={formData.children[i]}
                    onChange={updated => setChildField(i, updated)}
                  />
                ))}
              </div>

              {/* ── Emergency Contact ── */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                <p className={SECTION_TITLE_CLASS}>Emergency Contact</p>
                <div className="space-y-3">
                  <div>
                    <label className={LABEL_CLASS}>
                      Full Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      name="emergencyName"
                      required
                      value={formData.emergencyName}
                      onChange={e => setField('emergencyName', e.target.value)}
                      placeholder="Emergency contact's full name"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>
                      {formData.numChildren >= 2
                        ? 'Relationship to Child/Children'
                        : 'Relationship to Child'}{' '}
                      <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      name="emergencyRelationship"
                      required
                      value={formData.emergencyRelationship}
                      onChange={e => setField('emergencyRelationship', e.target.value)}
                      placeholder="e.g. Grandmother, Uncle"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>
                      Phone Number <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="tel"
                      name="emergencyPhone"
                      required
                      value={formData.emergencyPhone}
                      onChange={e => setField('emergencyPhone', formatPhone(e.target.value))}
                      placeholder="(555) 000-0000"
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
              </div>

              {/* ── Authorized Pickup ── */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                <p className={SECTION_TITLE_CLASS}>Authorized Pickup</p>
                <div className="space-y-3">
                  <div>
                    <label className={LABEL_CLASS}>
                      Names of All Authorized Adults <span className="text-rose-500">*</span>
                    </label>
                    <textarea
                      name="authorizedPickup"
                      required
                      value={formData.authorizedPickup}
                      onChange={e => setField('authorizedPickup', e.target.value)}
                      rows={2}
                      placeholder="List all authorized pickup adults"
                      className={INPUT_CLASS + ' resize-none'}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>
                      Names NOT Authorized for Pickup{' '}
                      <span className="text-stone-300 normal-case font-normal">(optional)</span>
                    </label>
                    <textarea
                      value={formData.unauthorizedPickup}
                      onChange={e => setField('unauthorizedPickup', e.target.value)}
                      rows={2}
                      placeholder="List any adults who are NOT authorized"
                      className={INPUT_CLASS + ' resize-none'}
                    />
                  </div>
                </div>
              </div>

              {/* ── Photography Permission ── */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                <p className={SECTION_TITLE_CLASS}>Photography Permission</p>
                <div className="space-y-2">
                  {[
                    { value: 'yes', label: 'Yes, I give permission.' },
                    { value: 'no', label: 'No, I do not give permission.' },
                  ].map(opt => (
                    <label key={opt.value} className="flex items-center gap-3 cursor-pointer text-sm font-quick text-stone-700">
                      <input
                        type="radio"
                        name="photoConsent"
                        value={opt.value}
                        checked={formData.photoConsent === opt.value}
                        onChange={() => setField('photoConsent', opt.value)}
                        className="accent-teal-600"
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>
                <p className="text-xs text-stone-400 font-quick mt-2.5">
                  Declining photography permission will not affect your child's ability to participate.
                </p>
              </div>

              {/* ── Participation Waiver ── */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                <p className={SECTION_TITLE_CLASS}>Participation Waiver and Release</p>
                <div className={WAIVER_BOX_CLASS}>
                  {WAIVER_TEXT}
                </div>
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.waiverConsent}
                    onChange={e => setField('waiverConsent', e.target.checked)}
                    className="mt-0.5 accent-teal-600 flex-shrink-0"
                  />
                  <span className="text-sm font-quick text-stone-700 leading-snug">
                    I have read, understand, and agree to the Participation Waiver and Release.
                  </span>
                </label>
              </div>

              {/* ── Emergency Medical Authorization ── */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                <p className={SECTION_TITLE_CLASS}>Emergency Medical Authorization</p>
                <div className={WAIVER_BOX_CLASS}>
                  {MEDICAL_AUTH_TEXT}
                </div>
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.medicalAuthConsent}
                    onChange={e => setField('medicalAuthConsent', e.target.checked)}
                    className="mt-0.5 accent-teal-600 flex-shrink-0"
                  />
                  <span className="text-sm font-quick text-stone-700 leading-snug">
                    I have read and agree to the Emergency Medical Authorization.
                  </span>
                </label>
              </div>

              {/* ── Behavior and Safety Policy ── */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                <p className={SECTION_TITLE_CLASS}>Behavior and Safety Policy</p>
                <div className={WAIVER_BOX_CLASS}>
                  {BEHAVIOR_TEXT}
                </div>
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.behaviorConsent}
                    onChange={e => setField('behaviorConsent', e.target.checked)}
                    className="mt-0.5 accent-teal-600 flex-shrink-0"
                  />
                  <span className="text-sm font-quick text-stone-700 leading-snug">
                    I have read and agree to the Behavior and Safety Policy.
                  </span>
                </label>
              </div>

              {/* ── Refund and Attendance Policy ── */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                <p className={SECTION_TITLE_CLASS}>Refund and Attendance Policy</p>
                <div className={WAIVER_BOX_CLASS}>
                  {REFUND_TEXT}
                </div>
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.refundConsent}
                    onChange={e => setField('refundConsent', e.target.checked)}
                    className="mt-0.5 accent-teal-600 flex-shrink-0"
                  />
                  <span className="text-sm font-quick text-stone-700 leading-snug">
                    I understand that all sales are final and that I will not receive a refund if my child does not attend.
                  </span>
                </label>
              </div>

              {/* ── Electronic Signature ── */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                <p className={SECTION_TITLE_CLASS}>Electronic Signature</p>
                <p className="text-xs text-stone-500 font-quick leading-relaxed mb-4">
                  By entering my full legal name below, I confirm that I am the parent or legal guardian of the child/children listed and that I have read and agree to all acknowledgments, authorizations, waivers, and policies above.
                </p>
                <div className="space-y-3">
                  <div>
                    <label className={LABEL_CLASS}>
                      Parent / Guardian Full Legal Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      name="signatureName"
                      required
                      value={formData.signatureName}
                      onChange={e => setField('signatureName', e.target.value)}
                      placeholder="Full legal name"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>
                      Date Signed <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={formData.signatureDate}
                      onChange={e => setField('signatureDate', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
              </div>

              {/* ── Custom Fields ── */}
              {formFields.length > 0 && (
                <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                  <p className={SECTION_TITLE_CLASS}>Additional Information</p>
                  <div className="space-y-4">
                    {formFields.map(field => (
                      <div key={field.id}>
                        {field.type === 'checkbox' ? (
                          <label className="flex items-center gap-3 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={!!(formData.answers[field.id] as boolean | undefined)}
                              onChange={e => setAnswer(field.id, e.target.checked)}
                              className="rounded border-stone-300 accent-teal-600"
                            />
                            <span className="text-sm font-quick text-stone-700">
                              {field.label}
                              {field.required && <span className="text-rose-500 ml-1">*</span>}
                            </span>
                          </label>
                        ) : (
                          <>
                            <label className={LABEL_CLASS}>
                              {field.label}
                              {field.required
                                ? <span className="text-rose-500 ml-1">*</span>
                                : <span className="text-stone-300 normal-case font-normal ml-1">(optional)</span>}
                            </label>
                            {field.type === 'textarea' ? (
                              <textarea
                                required={field.required}
                                value={(formData.answers[field.id] as string) ?? ''}
                                onChange={e => setAnswer(field.id, e.target.value)}
                                rows={3}
                                className={INPUT_CLASS + ' resize-none'}
                              />
                            ) : field.type === 'select' ? (
                              <select
                                required={field.required}
                                value={(formData.answers[field.id] as string) ?? ''}
                                onChange={e => setAnswer(field.id, e.target.value)}
                                className={INPUT_CLASS}
                              >
                                <option value="">Select an option…</option>
                                {(field.options ?? []).map(opt => (
                                  <option key={opt} value={opt}>{opt}</option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type={field.type === 'number' ? 'number' : 'text'}
                                required={field.required}
                                value={(formData.answers[field.id] as string) ?? ''}
                                onChange={e => setAnswer(field.id, e.target.value)}
                                className={INPUT_CLASS}
                              />
                            )}
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── Continue button ── */}
              <button
                type="button"
                onClick={handleContinue}
                className="w-full bg-wood text-white font-bold font-quick py-4 rounded-full shadow-md hover:brightness-95 transition"
              >
                Continue to Review →
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full border-2 border-stone-300 text-stone-600 font-semibold font-quick py-3 rounded-full hover:bg-stone-50 transition mt-3"
              >
                Cancel
              </button>
            </form>
          ) : (
            /* ── Step 2: Review & Payment ── */
            <div>
              {/* Amber notice */}
              <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 mb-5 flex gap-3 items-start">
                <span className="text-amber-500 text-lg flex-shrink-0">⚠</span>
                <p className="text-xs text-amber-800 font-quick leading-relaxed">
                  Your child's space is not reserved until payment is successfully completed.
                </p>
              </div>

              {/* Registration Summary */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                <p className={SECTION_TITLE_CLASS}>Registration Summary</p>
                <div className="space-y-1.5 text-sm font-quick text-stone-700">
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-400 flex-shrink-0">Parent / Guardian</span>
                    <span className="font-semibold text-right">{formData.parentName}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-400 flex-shrink-0">Email</span>
                    <span className="font-semibold text-right break-all">{formData.parentEmail}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-stone-400 flex-shrink-0">Phone</span>
                    <span className="font-semibold text-right">{formData.parentPhone}</span>
                  </div>
                </div>
              </div>

              {/* Children */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-4">
                <p className={SECTION_TITLE_CLASS}>Children Registered</p>
                <ul className="space-y-1">
                  {activeChildren.map((child, i) => (
                    <li key={i} className="flex items-center gap-2 text-sm font-quick text-stone-700">
                      <span className="w-5 h-5 rounded-full bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-600 text-xs font-bold flex-shrink-0">
                        {i + 1}
                      </span>
                      <span className="font-semibold">{child.name}</span>
                      <span className="text-stone-400">— Age {child.age}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Pricing */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 mb-5">
                <p className={SECTION_TITLE_CLASS}>Pricing</p>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-quick text-stone-500">{tierLabel}</span>
                  <span className="font-kids text-2xl text-wood-dark">{dollarsLabel}</span>
                </div>
              </div>

              {/* Confirm + Pay */}
              <div className="bg-white rounded-2xl border border-stone-200 p-4 space-y-4">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmAccurate}
                    onChange={e => setConfirmAccurate(e.target.checked)}
                    className="mt-0.5 accent-teal-600 flex-shrink-0 w-4 h-4"
                  />
                  <span className="text-sm font-quick text-stone-600 leading-snug">
                    I confirm that the information provided is accurate, and I understand that all sales are final and nonrefundable.
                  </span>
                </label>

                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={submitting || !confirmAccurate}
                  className="w-full bg-wood text-white font-bold font-quick py-3.5 rounded-xl shadow-sm hover:brightness-95 transition disabled:opacity-50 flex items-center justify-center gap-2 text-sm"
                >
                  {submitting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                      Processing…
                    </>
                  ) : (
                    <>Complete Registration · {dollarsLabel}</>
                  )}
                </button>
              </div>

              {/* Back button */}
              <button
                type="button"
                onClick={() => setStep(1)}
                disabled={submitting}
                className="w-full text-stone-400 font-semibold font-quick py-3 text-sm hover:text-stone-600 transition disabled:opacity-50"
              >
                ← Go Back and Edit
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )

  return createPortal(modal, document.body)
}
