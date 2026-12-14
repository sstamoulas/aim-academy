export interface AcademyClass {
  teacherUids?: string[]   // multi-teacher support
  teacherNames?: string[]  // display names for all assigned teachers
  id: string
  name: string
  description?: string
  teacherUid: string
  teacherName: string
  schedule?: string
  tuitionAmount?: number  // in cents, e.g. 15000 = $150/mo
  nextReportDeadline?: string // YYYY-MM-DD
  createdAt: string
}

export interface Student {
  id: string
  firstName: string
  lastName: string
  classIds: string[]
  tuitionAmount?: number  // in cents, per-student flat fee
  parentName?: string
  parentEmail?: string
  parentPhone?: string
  notes?: string
  createdAt: string
}

export type AttendanceStatus = 'present' | 'late' | 'excused' | 'absent'

export interface AttendanceRecord {
  studentId: string
  studentName: string
  status: AttendanceStatus
  notes?: string
}

export interface AttendanceSession {
  id: string
  classId: string
  date: string // YYYY-MM-DD
  records: AttendanceRecord[]
  createdBy: string
  createdAt: string
}

export interface RegistrationChild {
  firstName: string
  lastName: string
  dateOfBirth?: string
  grade?: string
}

export interface Registration {
  id: string // same as the parent's Firebase Auth UID
  parentName: string
  email: string
  phone: string
  children: RegistrationChild[]
  status: 'pending' | 'approved' | 'rejected'
  submittedAt: string
  reviewedAt?: string
  reviewedBy?: string
  rejectReason?: string
}

export interface ChildRequest {
  id: string
  parentUid: string
  parentEmail: string
  parentName: string
  child: {
    firstName: string
    lastName: string
    dateOfBirth?: string
    grade?: string
  }
  status: 'pending' | 'approved' | 'rejected'
  rejectReason?: string
  classIds?: string[]
  submittedAt: string
  reviewedAt?: string
  reviewedBy?: string
}

export interface Announcement {
  id: string
  title: string
  body: string
  classId: string | null // null = school-wide
  className?: string
  authorUid: string
  authorName: string
  createdAt: string
  published: boolean
}

export interface StudentProgress {
  quranPosition: string
  qaidahPosition: string
  islamicStudiesLevel: string
  notes: string
  updatedAt?: string
  updatedBy?: string
}

export type ISHomeworkStatus = 'complete' | 'partially_complete' | 'not_complete' | 'no_homework'

export type ISQuizGrade = 'excellent' | 'good' | 'developing' | 'needs_review'

export interface ISQuizEntry {
  month: string // YYYY-MM
  grade: ISQuizGrade
  score: string  // optional e.g. "8/10"
  comment: string
  recordedAt: string
  recordedBy: string
}

export interface ISQuizProgress {
  id: string // classId__studentId
  classId: string
  studentId: string
  studentName: string
  results: ISQuizEntry[]
  updatedAt: string
  updatedBy: string
}

export interface WeeklyHomework {
  completed: Record<string, ISHomeworkStatus>
  updatedAt?: string
}

export interface MonthlyQuiz {
  maxScore: number
  scores: Record<string, number>
  updatedAt?: string
}

export interface MissedWork {
  id: string
  classId: string
  className: string
  studentId: string
  studentName: string
  date: string // YYYY-MM-DD
  missedLesson?: boolean
  missedHomework?: boolean
  missedWorkNotes: string
  resolved: boolean
  resolvedAt?: string
  createdAt: string
}

export interface ISHomeworkAssignment {
  id: string
  classId?: string // legacy — no longer used
  week: string // ISO week YYYY-Wnn
  title: string
  description: string
  createdAt: string
  createdBy: string
  createdByName: string
}

export type QaidahFluency = 'needs_practice' | 'improving' | 'fluent'

export type QuranStatus = 'new' | 'practicing' | 'needs_review' | 'mastered'

export interface QuranHistoryEntry {
  surah: string
  ayah: string
  status: QuranStatus
  nextAssignment: string
  revisionSurahs: string
  notes: string
  recordedAt: string
  recordedBy: string
}

export interface QuranProgress {
  id: string // classId__studentId
  classId: string
  studentId: string
  studentName: string
  currentSurah: string
  currentAyah: string
  status: QuranStatus
  nextAssignment: string
  revisionSurahs: string
  notes: string
  history: QuranHistoryEntry[]
  updatedAt: string
  updatedBy: string
}

export interface QaidahHistoryEntry {
  lesson: string
  fluency: QaidahFluency
  notes: string
  recordedAt: string
  recordedBy: string
}

export interface QaidahProgress {
  id: string // classId__studentId
  classId: string
  studentId: string
  studentName: string
  currentLesson: string
  fluency: QaidahFluency
  notes: string
  history: QaidahHistoryEntry[]
  updatedAt: string
  updatedBy: string
}

export type ReportStatus = 'not_started' | 'in_progress' | 'submitted'

export interface QuarterlyReport {
  id: string
  classId: string
  className: string
  studentId: string
  studentName: string
  quarter: string // e.g. "2025-Q4"
  status: ReportStatus
  // Auto-pulled snapshot at creation time
  attendanceRate: number | null
  attendanceSessions: number
  hwSummary: { week: string; status: string }[]
  qaidahLesson: string
  qaidahFluency: string
  quranSurah: string
  quranAyah: string
  quranStatus: string
  quranNextAssignment: string
  quranRevisionSurahs: string
  quizSummary: { month: string; grade: string; score: string; comment: string }[]
  // Teacher-entered fields
  strengths: string
  areasToImprove: string
  generalComment: string
  // Meta
  createdAt: string
  updatedAt: string
  updatedBy: string
  submittedAt?: string
}

export type TeacherProfileVisibility = 'internal' | 'parents' | 'public'

export interface TeacherProfile {
  id: string           // Firestore doc ID — same as uid
  uid: string
  displayName: string  // denormalized from user record
  role?: string        // e.g. "Boys' Quran & Islamic Studies Teacher"
  bio: string
  schoolEmail: string  // school-facing contact email
  visibility: TeacherProfileVisibility
  createdAt: string
  updatedAt: string
}

export interface ProgressReport {
  id: string
  classId: string
  className: string
  studentId: string
  studentName: string
  generatedAt: string
  generatedBy: string
  // Qur'an snapshot
  quranSurah: string
  quranAyah: string
  quranStatus: string
  quranNextAssignment: string
  quranRevisionSurahs: string
  // Qa'idah snapshot
  qaidahLesson: string
  qaidahFluency: string
  // Islamic Studies snapshot
  islamicStudiesLevel: string
  latestQuizGrade: string
  latestQuizMonth: string
  // Attendance snapshot
  attendanceRate: number | null
  attendanceSessions: number
  // Notes
  notes: string
}
