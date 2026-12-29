// --- React libraries ---
import { BrowserRouter, Routes, Route } from "react-router-dom";

// --- shared contexts ---
import { AuthProvider } from "./context/AuthContext";

// --- shared components ---
import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";
import HomeIndex from "./pages/HomeIndex";
import LibraryPage from "./pages/LibraryPage";
import ResearchPage from "./pages/ResearchPage";
import LoginPage from "./pages/LoginPage";
import DataPage from "./pages/DataPage";
import DatasetPage from "./pages/DatasetPage";
import UtilsPage from "./pages/UtilsPage";
import UtilDetailPage from "./pages/UtilDetailPage";
import RockwellPage from "./pages/RockwellPage";
import DeckPage from "./pages/DeckPage";
import ConsolePage from "./pages/ConsolePage";
import MobilePage from "./pages/MobilePage";

// --- main component ---
export function AppRouter() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Full-screen mobile PWA surface — no desktop chrome */}
          <Route element={<ProtectedRoute />}>
            <Route path="/m" element={<MobilePage />} />
          </Route>
          <Route path="/" element={<Layout />}>
            <Route index element={<HomeIndex />} />
            <Route path="research" element={<ResearchPage />} />

            <Route path="library" element={<LibraryPage />} />
            <Route path="library/:deckId" element={<DeckPage />} />
            <Route path="login" element={<LoginPage />} />
            {/* Rockwell workspace — public graph + read-only; full chat requires auth */}
            <Route path="rockwell" element={<RockwellPage />} />
            {/* Authenticated-only routes */}
            <Route element={<ProtectedRoute />}>
              <Route path="console" element={<ConsolePage />} />
              <Route path="utils" element={<UtilsPage />} />
              <Route path="data" element={<DataPage />} />
              <Route path="data/:utilId/:code" element={<DatasetPage />} />
              <Route path="utils/:id" element={<UtilDetailPage />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
