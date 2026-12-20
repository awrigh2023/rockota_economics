import { useAuth } from '../context/AuthContext';
import { CalendarIcon, CheckSquareIcon, Clock3Icon } from 'lucide-react';

// Phone-first surface the PWA opens to (start_url = /m). This is a scaffold —
// the Tasks / Day / Schedule screens get built out next.
const MobilePage = () => {
  const { user } = useAuth();
  const today = new Date().toLocaleDateString(undefined, {
    weekday: 'long', month: 'long', day: 'numeric',
  });

  const tiles = [
    { icon: <CheckSquareIcon size={22} />, label: 'Tasks' },
    { icon: <CalendarIcon size={22} />, label: 'Day' },
    { icon: <Clock3Icon size={22} />, label: 'Schedule' },
  ];

  return (
    <div className="min-h-screen bg-gray-50" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <header className="bg-[#008080] text-white px-5 pt-5 pb-6">
        <div className="text-sm text-white/80">{today}</div>
        <h1 className="text-2xl font-semibold mt-0.5">Rockota</h1>
        {user?.email && <div className="text-xs text-white/70 mt-1">{user.email}</div>}
      </header>

      <main className="px-5 -mt-3">
        <div className="grid grid-cols-3 gap-3">
          {tiles.map((t) => (
            <div key={t.label}
              className="bg-white rounded-xl border border-gray-100 shadow-sm py-4 flex flex-col items-center gap-2 text-[#243975]">
              {t.icon}
              <span className="text-xs font-medium text-gray-600">{t.label}</span>
            </div>
          ))}
        </div>

        <div className="mt-6 bg-white rounded-xl border border-gray-100 shadow-sm p-5 text-center">
          <p className="text-sm text-gray-600">
            Your phone command center is installed. Tasks, your day, and schedule land here next.
          </p>
        </div>
      </main>
    </div>
  );
};

export default MobilePage;
