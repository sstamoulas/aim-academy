import ForestCanopy from './pages/ForestCanopy'
import ContactUs from './pages/ContactUs'
import Admin from './pages/Admin'
import EventPage from './pages/EventPage'
import TeacherPortal from './pages/TeacherPortal'
import ParentPortal from './pages/ParentPortal'
import Register from './pages/Register'
import Login from './pages/Login'
import ForgotPassword from './pages/ForgotPassword'
import Staff from './pages/Staff'
import Donate from './pages/Donate'

export default function App() {
  const path = window.location.pathname
  if (path === '/contact') return <ContactUs />
  if (path === '/login') return <Login />
  if (path === '/forgot-password') return <ForgotPassword />
  if (path === '/admin') return <Admin />
  if (path === '/staff') return <Staff />
  if (path === '/donate') return <Donate />
  if (path === '/portal/teacher') return <TeacherPortal />
  if (path === '/portal/parent') return <ParentPortal />
  if (path === '/portal/register') return <Register />
  if (path.startsWith('/events/')) {
    const slug = path.replace('/events/', '')
    return <EventPage slug={slug} />
  }
  return <ForestCanopy />
}
