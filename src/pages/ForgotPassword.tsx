import { useState } from 'react'
import { sendPasswordResetEmail } from 'firebase/auth'
import { auth } from '../firebase'
import SiteHeader from '../components/SiteHeader'
import SiteFooter from '../components/SiteFooter'

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      await sendPasswordResetEmail(auth, email.trim())
      setSent(true)
    } catch (err: unknown) {
      // Don't reveal whether the email exists — always show success
      setSent(true)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="bg-cream min-h-screen flex flex-col font-body">
      <SiteHeader hideAuth />

      <div className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="text-center mb-8">
            <img src="/logo.png" alt="AIM Academy" className="w-14 h-14 rounded-2xl shadow-md object-contain bg-white p-1 mx-auto mb-4" />
            <h1 className="font-kids text-3xl text-wood-dark">Reset Password</h1>
            <p className="text-stone-500 text-sm mt-1 font-quick">Anas Ibn Malik Academy</p>
          </div>

          <div className="bg-white rounded-[28px] shadow-sm border border-stone-200/70 p-8">
            {sent ? (
              <div className="text-center space-y-4">
                <div className="w-14 h-14 rounded-full bg-sage-100 flex items-center justify-center mx-auto">
                  <svg className="w-7 h-7 text-sage-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                </div>
                <div>
                  <p className="font-semibold font-quick text-stone-800">Check your email</p>
                  <p className="text-sm font-quick text-stone-500 mt-1">
                    If an account exists for <span className="font-semibold text-stone-700">{email}</span>, you'll receive a password reset link shortly.
                  </p>
                </div>
                <a href="/login" className="block w-full text-center bg-wood text-white font-bold font-quick py-3 rounded-full shadow-md hover:brightness-95 transition mt-2">
                  Back to Sign In
                </a>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                <p className="text-sm font-quick text-stone-500">
                  Enter your email address and we'll send you a link to reset your password.
                </p>
                <div>
                  <label htmlFor="reset-email" className="block text-sm font-semibold text-stone-700 font-quick mb-2">Email</label>
                  <input
                    id="reset-email"
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    required
                    autoFocus
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-800 focus:outline-none focus:ring-2 focus:ring-sage-400 transition"
                  />
                </div>
                {error && <p className="text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">{error}</p>}
                <button type="submit" disabled={loading}
                  className="w-full bg-wood text-white font-bold font-quick py-3.5 rounded-full shadow-md hover:brightness-95 transition disabled:opacity-60">
                  {loading ? 'Sending…' : 'Send Reset Link'}
                </button>
                <p className="text-center text-sm font-quick text-stone-500">
                  Remember your password? <a href="/login" className="font-semibold text-sage-700 hover:underline">Sign in</a>
                </p>
              </form>
            )}
          </div>
        </div>
      </div>

      <SiteFooter />
    </div>
  )
}
