import { Link } from 'react-router-dom';

const AboutPage = () => {
  return (
    <div className="w-full bg-[#0C1118] text-[#E8EEF4]">
      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <section className="border-b border-[#223041]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-20 md:py-28 text-center">
          <img src="/brand/rockota-logo-dark.svg" alt="Rockota" className="h-28 md:h-36 w-auto mx-auto mb-12" />
          <h1 className="text-4xl md:text-6xl font-bold tracking-tight mb-6">
            Elite economic analysis<br />
            <span className="text-[#2DB9B9]">for everyone.</span>
          </h1>
          <p className="text-lg md:text-xl text-[#9FB0C0] max-w-2xl mx-auto leading-relaxed mb-10">
            Rockota helps you level up your economic analysis through a curated catalog of
            economic data, all in one spot. Whether you&rsquo;re an economic developer, a
            research economist, or just trying to understand how our world works, Rockota can help.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link to="/utils" className="px-6 py-3 rounded-lg font-medium text-sm bg-[#008080] text-white hover:bg-[#006666] transition-colors">
              Explore the data
            </Link>
            <Link to="/login" className="px-6 py-3 rounded-lg font-medium text-sm border border-[#243975] text-[#B9C7F0] hover:bg-[#19232F] transition-colors">
              Sign in
            </Link>
          </div>
        </div>
      </section>

      {/* ── Data catalog band ────────────────────────────────────────────── */}
      <section className="border-b border-[#223041] bg-[#101826]">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-14 text-center">
          <h2 className="text-2xl md:text-3xl font-semibold mb-3">One catalog. Every dataset.</h2>
          <p className="text-[#9FB0C0] leading-relaxed">
            Current, cleaned, and sourced economic data in a single place, so you can stop hunting
            for files and keys and start with the numbers already in hand.
          </p>
        </div>
      </section>

      {/* ── Pillar 1: Utils ──────────────────────────────────────────────── */}
      <section className="border-b border-[#223041]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
          <p className="text-sm font-medium text-[#2DB9B9] uppercase tracking-wider mb-3">Pillar one</p>
          <h2 className="text-3xl md:text-4xl font-bold mb-4">Utils</h2>
          <p className="text-lg text-[#9FB0C0] max-w-3xl leading-relaxed mb-10">
            A computationally-elevated notebook. Beyond simply serving data, Utils let you perform
            real economic analysis on the Rockota library, then hand the result to the people who
            need it. From econometric models to input-output analysis for economic impact, Utils
            elevate your modeling and decision-making.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              { title: 'Full Python power', desc: 'Run econometric models, input-output impact analysis, and anything else, right on top of the Rockota data library.' },
              { title: 'Shareable to anyone', desc: 'Publish a readable view so non-technical colleagues can follow exactly how you reached the answer.' },
              { title: 'Live, governed data', desc: 'Load current datasets by name, with their source and vintage traveling alongside every number.' },
            ].map((c) => (
              <div key={c.title} className="bg-[#101826] border border-[#223041] rounded-xl p-6">
                <div className="w-8 h-1 rounded bg-[#008080] mb-4" />
                <h3 className="font-semibold mb-2">{c.title}</h3>
                <p className="text-sm text-[#9FB0C0] leading-relaxed">{c.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Pillar 2: Rockwell ───────────────────────────────────────────── */}
      <section className="bg-[#101826]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
          <div className="flex flex-col lg:flex-row gap-12 items-center">
            {/* Copy */}
            <div className="lg:w-1/2">
              <p className="text-sm font-medium text-[#2DB9B9] uppercase tracking-wider mb-3">Pillar two</p>
              <div className="flex items-center gap-3 mb-4">
                <img src="/brand/rockwell_R_dark.svg" alt="Rockwell" className="w-16 h-16 object-contain" />
                <h2 className="text-3xl md:text-4xl font-bold">Rockwell</h2>
              </div>
              <p className="text-lg text-[#9FB0C0] leading-relaxed mb-4">
                Your AI trained economist, tailored to you. Not just an AI help-agent, Rockwell is
                tailored to you and your knowledge specifically, sitting on top of a vault of your
                own data.
              </p>
              <p className="text-[#9FB0C0] leading-relaxed mb-6">
                Ask Rockwell to store information, help you build a util, or answer any economic
                question, with the full context of everything you&rsquo;ve told it.
              </p>
              <Link to="/rockwell" className="px-6 py-3 rounded-lg font-medium text-sm bg-[#008080] text-white hover:bg-[#006666] transition-colors">
                Meet Rockwell
              </Link>
            </div>
            {/* Graph visual */}
            <div className="lg:w-1/2 w-full">
              <div className="rounded-2xl overflow-hidden border border-[#223041]">
                <video
                  src="/brand/rockwell-graph.mp4"
                  autoPlay loop muted playsInline
                  className="w-full h-auto block"
                />
              </div>
              <p className="text-sm text-[#9FB0C0] leading-relaxed mt-4 text-center">
                Rockwell is built on individual nodes of information, each one representing you and
                your ideas. It&rsquo;s a living collection of your insights, not a blank assistant.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
export default AboutPage;
