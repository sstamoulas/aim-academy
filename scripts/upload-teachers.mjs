/**
 * Uploads teacher profiles to production Firestore.
 * Run with: node scripts/upload-teachers.mjs
 */
import { initializeApp, getApps } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

if (!getApps().length) {
  initializeApp({ projectId: 'aim-academy-7fdae' })
}
const db = getFirestore()

const now = new Date().toISOString()

const teachers = [
  {
    id: 'teacher-tameem',
    uid: 'teacher-tameem',
    displayName: 'Ustadh Tameem',
    role: "Boys' Quran & Islamic Studies Teacher",
    bio: "Ustadh Tameem brings a strong foundation in traditional Islamic education and various Islamic Sciences to our boys' Quran and Islamic Studies program. In addition to his role with our students, he serves as a local Arabic teacher for Al-Waraqaat Institute.\n\nUstadh Tameem is deeply dedicated to his students' growth and understanding. He prioritizes each student's individual learning journey, ensuring they not only grasp the material but build a lasting, meaningful connection to their studies.",
    schoolEmail: '',
    visibility: 'public',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'teacher-sarah',
    uid: 'teacher-sarah',
    displayName: 'Ustadha Sarah',
    role: 'Early Childhood Quran & Islamic Studies Teacher',
    bio: "Ustadha Sarah brings a unique and deep passion for teaching to our youngest learners in our Quran and Islamic Studies program. Her approach centers on tarbiyah-focused education, nurturing both character and faith alongside foundational Islamic knowledge.\n\nBy blending creative, hands-on crafts with every interactive lesson, Ustadha Sarah transforms the classroom into a vibrant and memorable space. She ensures every child feels engaged, supported, and inspired to develop an early love for learning their deen.",
    schoolEmail: '',
    visibility: 'public',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'teacher-arwa',
    uid: 'teacher-arwa',
    displayName: 'Ustadha Arwa',
    role: "Girls' Quran & Islamic Studies Teacher",
    bio: "Ustadha Arwa brings dedication and strong subject-matter knowledge to our girls' Quran and Islamic Studies program. She focuses on helping students build confidence in their Quran recitation and develop a clear, practical understanding of their faith.\n\nBy fostering a supportive and engaging classroom environment, Ustadha Arwa encourages every student to ask questions, grow in character, and carry Islamic values into their daily lives.",
    schoolEmail: '',
    visibility: 'public',
    createdAt: now,
    updatedAt: now,
  },
]

for (const { id, ...data } of teachers) {
  await db.collection('teacherProfiles').doc(id).set(data, { merge: true })
  console.log(`✓ Uploaded ${data.displayName}`)
}

console.log('\nDone! All 3 teacher profiles uploaded to production.')
