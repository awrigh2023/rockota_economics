import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import AboutPage from './pages/AboutPage';
import LibraryPage from './pages/LibraryPage';
import ResearchPage from './pages/ResearchPage';
import LoginPage from './pages/LoginPage';
import DataPage from './pages/DataPage';
import UtilsPage from './pages/UtilsPage';
import UtilDetailPage from './pages/UtilDetailPage';
import RockwellPage from './pages/RockwellPage';
import DeckPage from './pages/DeckPage';
import ConsolePage from './pages/ConsolePage';
export function AppRouter() {
  return <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route index element={<AboutPage />} />
            <Route path="research" element={<ResearchPage />} />

            <Route path="utils" element={<UtilsPage />} />
            <Route path="library" element={<LibraryPage />} />
            <Route path="library/:deckId" element={<DeckPage />} />
            <Route path="login" element={<LoginPage />} />
            {/* Rockwell workspace — public graph + read-only; full chat requires auth */}
            <Route path="rockwell" element={<RockwellPage />} />
            {/* Authenticated-only routes */}
            <Route element={<ProtectedRoute />}>
              <Route path="console" element={<ConsolePage />} />
              <Route path="data" element={<DataPage />} />
              <Route path="utils/:id" element={<UtilDetailPage />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>;
}
