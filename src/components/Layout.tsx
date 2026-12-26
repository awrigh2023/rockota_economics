// --- React libraries ---
import { useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { PackageIcon, DatabaseIcon, Menu, X } from 'lucide-react';

// --- shared components ---
import UserMenu from './UserMenu';
import RockwellDock from './rockwell/RockwellDock';
import { RockwellProvider } from '../context/RockwellContext';
import { useAuth } from '../context/AuthContext';

// --- primary component ---
const Layout = () => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const location = useLocation();
  const { user } = useAuth();
  
  const isActive = (path: string) => {
    if (path === '/' && location.pathname === '/') return true;
    if (path !== '/' && location.pathname.startsWith(path)) return true;
    return false;
  };
  return <RockwellProvider><div className="min-h-screen flex flex-col bg-gray-50">      
  {/* Header */}
      <header className="bg-[#101826] border-b border-[#223041] relative z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex justify-between items-center relative">
                    <Link to="/" className="flex items-center">
            <img src="/brand/rockota-logo-dark.svg" alt="Rockota" className="h-9 w-auto" />
          </Link>

          {/* Centered navigation */}
          {user && (
          <nav className="hidden lg:flex items-center space-x-7 absolute left-1/2 -translate-x-1/2">
            <Link to="/data" className={`text-sm ${isActive('/data') ? 'text-[#2DB9B9] font-medium' : 'text-gray-300 hover:text-white'}`}>Data</Link>
            <Link to="/utils" className={`text-sm ${isActive('/utils') ? 'text-[#2DB9B9] font-medium' : 'text-gray-300 hover:text-white'}`}>Utils</Link>
            <Link to="/rockwell" className={`text-sm ${isActive('/rockwell') ? 'text-[#2DB9B9] font-medium' : 'text-gray-300 hover:text-white'}`}>Rockwell</Link>
            <Link to="/console" className={`text-sm ${isActive('/console') ? 'text-[#2DB9B9] font-medium' : 'text-gray-300 hover:text-white'}`}>Console</Link>
          </nav>
          )}

          {/* Right side: account + mobile toggle */}
          <div className="flex items-center space-x-2 md:space-x-4">

          {/* Account (user icon / dropdown) -- always visible */}
          <UserMenu />

          {/* Mobile Menu Button */}
                   {user && (
          <button
            className="lg:hidden p-2 rounded-md text-gray-300 hover:bg-[#19232F] focus:outline-none"
            onClick={() => setIsMenuOpen(!isMenuOpen)}
          >
            {isMenuOpen ? <X size={24} /> : <Menu size={24} />}
          </button>
          )}
          </div>
        </div>

        {/* Mobile Navigation */}
        {isMenuOpen && (
          <div className="lg:hidden border-t border-gray-100 bg-white absolute w-full shadow-lg">
            <div className="px-2 pt-2 pb-3 space-y-1 sm:px-3">
              <Link
                to="/data"
                className={`flex items-center space-x-2 px-3 py-3 rounded-md text-base font-medium ${isActive('/data') ? 'bg-[#243975] text-white' : 'text-gray-700 hover:bg-gray-100'}`}
                onClick={() => setIsMenuOpen(false)}
              >
                <DatabaseIcon size={20} />
                <span>Data</span>
              </Link>
              <Link
                to="/utils"
                className={`flex items-center space-x-2 px-3 py-3 rounded-md text-base font-medium ${isActive('/utils') ? 'bg-[#243975] text-white' : 'text-gray-700 hover:bg-gray-100'}`}
                onClick={() => setIsMenuOpen(false)}
              >
                <PackageIcon size={20} />
                <span>Utils</span>
              </Link>
              <Link
                to="/rockwell"
                className={`flex items-center space-x-2 px-3 py-3 rounded-md text-base font-medium ${isActive('/rockwell') ? 'bg-[#243975] text-white' : 'text-gray-700 hover:bg-gray-100'}`}
                onClick={() => setIsMenuOpen(false)}
              >
                <img src="/brand/rockwell_R.svg" alt="" className="w-5 h-5 object-contain" />
                <span>Rockwell</span>
              </Link>
            </div>
          </div>
        )}
      </header>
      {/* Main Content */}
      <main className="flex-grow">
        <Outlet />
      </main>

      {/* Persistent Rockwell assistant — follows the user across every page */}
      <div className="nb-dock"><RockwellDock /></div>
      
      {/* Footer */}
      <footer className="bg-[#101826] border-t border-[#223041] text-[#9FB0C0] py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row justify-between items-center gap-4">
            <div className="mb-4 md:mb-0 text-center md:text-left">
              <p className="text-sm">
                © {new Date().getFullYear()} Rockota. All rights reserved.
              </p>
              <p className="text-xs text-[#6A7888] mt-1">
                Economics, in service • In active development
              </p>
            </div>
            <div className="flex flex-wrap justify-center space-x-4 md:space-x-6 gap-y-2">
              <a href="/" className="text-[#9FB0C0] hover:text-[#2DB9B9] transition-colors">
                Home
              </a>
              <a href="mailto:andrewwright2023@outlook.com" className="text-[#9FB0C0] hover:text-[#2DB9B9] transition-colors">
                Contact
              </a>
              <a href="#" className="text-[#9FB0C0] hover:text-[#2DB9B9] transition-colors">
                Terms
              </a>
              <a href="#" className="text-[#9FB0C0] hover:text-[#2DB9B9] transition-colors">
                Privacy
              </a>
            </div>
          </div>
        </div>
           </footer>
    </div></RockwellProvider>;
};
export default Layout;