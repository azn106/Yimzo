import { Link } from 'react-router-dom';
import { Construction, Download, ArrowRight } from 'lucide-react';

export default function Pipelines() {
  return (
    <div className="flex min-h-full items-center justify-center bg-[#0A0B10] px-6 py-12">
      <div className="w-full max-w-xl rounded-3xl border border-white/10 bg-[#141622] p-8 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#F472B6]/20 bg-[#F472B6]/10 text-[#F472B6]">
          <Construction className="h-7 w-7" />
        </div>
        <h1 className="mt-5 text-2xl font-black text-white">Pipelines</h1>
        <p className="mt-2 text-sm text-zinc-400">The consolidated pipeline dashboard is coming soon. Download jobs can be managed here in the meantime.</p>
        <Link to="/download" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#F472B6] px-5 py-3 text-sm font-bold text-white hover:bg-[#DB2777]">
          <Download className="h-4 w-4" /> Open Downloads <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
