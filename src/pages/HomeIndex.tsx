import { useAuth } from '../context/AuthContext';
import AboutPage from './AboutPage';
import HomeGraph from '../components/HomeGraph';

// Logged out: the marketing overview. Logged in: the full-screen vault graph.
export default function HomeIndex() {
  const { user, token } = useAuth();
  return user ? <HomeGraph token={token} /> : <AboutPage />;
}
