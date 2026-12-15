import { initializeApp, getApps } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

if (!getApps().length) initializeApp({ projectId: 'aim-academy-prod' })
const db = getFirestore()

function uid() { return Math.random().toString(36).slice(2, 10) }

const now = new Date().toISOString()

const event = {
  slug: 'fuse-bead-workshop-prophet-ayyub-2026',
  title: 'Fuse Bead Workshop | Patience with Prophet Ayyūb (عليه السلام)',
  description: 'Join us at Anas ibn Malik Academy for an evening of storytime, crafts, and games! Children will hear the story of Prophet Ayyūb (عليه السلام), talk about what patience (ṣabr) looks like when things are hard, and practice patience as they create a colorful fuse bead design to take home. Pizza and juice are included.',
  status: 'upcoming',
  flyerImageUrl: '',
  registrationUrl: '',
  eventDate: '2026-12-19',
  eventEndDate: '2026-12-19',
  published: true,
  registrationClosed: false,
  details: [
    { id: uid(), icon: '📅', label: 'Date',     value: 'Saturday, December 19, 2026' },
    { id: uid(), icon: '🕐', label: 'Time',     value: '4:30 – 7:30 PM' },
    { id: uid(), icon: '📍', label: 'Location', value: '14325 Willard Rd., Unit D, Chantilly, VA 20151' },
    { id: uid(), icon: '👦', label: 'Who',      value: 'Children ages 4 and up' },
    { id: uid(), icon: '💰', label: 'Cost',     value: '$24.99 per child' },
    { id: uid(), icon: '🍕', label: 'Includes', value: 'Pizza and juice' },
    { id: uid(), icon: '🚪', label: 'Format',   value: 'Drop-off event' },
  ],
  pricing: [
    { id: uid(), label: '1 Child',    sublabel: 'Per child rate', model: 'per-child', amount: 2499 },
    { id: uid(), label: '2 Children', sublabel: 'Per child rate', model: 'per-child', amount: 4998 },
    { id: uid(), label: '3 Children', sublabel: 'Per child rate', model: 'per-child', amount: 7497 },
  ],
  // Event-specific custom registration questions
  formFields: [
    {
      id: uid(),
      type: 'select',
      label: 'Will someone other than a parent or legal guardian pick up your child?',
      required: true,
      options: ['No', 'Yes'],
    },
    {
      id: uid(),
      type: 'textarea',
      label: "If yes — enter each authorized adult's full legal name as it appears on their photo ID, their relationship to the child, and their phone number.",
      required: false,
    },
    {
      id: uid(),
      type: 'checkbox',
      label: 'I am the parent or legal guardian of the child or children named on this registration. I understand that Anas ibn Malik Academy will release my child only to a parent or legal guardian or to an adult I have authorized on this form. Each designated adult must present a valid photo ID that matches the name on this form. Anyone who is not authorized or whose identity cannot be verified will be unable to pick up my child.',
      required: true,
    },
  ],
  sections: [],
  createdAt: now,
  updatedAt: now,
}

await db.collection('events').doc(event.slug).set(event)
console.log(`✓ Created event: "${event.title}"`)
console.log(`  Slug: ${event.slug}`)
console.log(`  URL:  https://aimava.org/events/${event.slug}`)
